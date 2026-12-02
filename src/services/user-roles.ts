import { supabase } from '@/lib/supabase/client'

/**
 * Papéis de acesso que têm área própria e são controlados pelos checkboxes
 * de classificação da tela "Editar Registro".
 *  - Cliente  → marca profiles.is_client + profiles.role = 'client'
 *    (o acesso à área do cliente vem do role do perfil; NÃO existe papel
 *    'client'/'cliente' em user_roles)
 *  - Autor    → papel 'autor'  (painel de posts /admin/settings/blog)
 *
 * Atleta/Clube/Fornecedor são classificações sem área própria: alteram
 * apenas os flags booleanos, nunca o papel de acesso.
 */
export const ROLE_CHECKBOX_MAP: Record<string, string> = {
  is_client: 'client',
  is_author: 'autor',
}

/**
 * Papéis que existem de fato na tabela user_roles. Nenhum outro valor é
 * gravado lá — a marcação de cliente vive em profiles.is_client.
 */
const USER_ROLES_VALIDOS = ['admin', 'autor', 'athlete', 'master']

const ADMIN_ROLES = ['admin', 'master']

export interface RoleSyncInput {
  /** Estado dos checkboxes ANTES de salvar (carregado do banco). */
  before: Record<string, boolean>
  /** Estado dos checkboxes DEPOIS de salvar (formulário). */
  after: Record<string, boolean>
  /** Papel atual do perfil editado. */
  profileRole: string | null
  /** Novo papel vindo do select "Função" do formulário. */
  formRole: string
  /** id do perfil sendo editado. */
  userId: string
  /** Papel de quem está editando (admin/master), para a proteção. */
  editorRole: string | null
}

export interface RoleSyncResult {
  /** Papel final a gravar em profiles.role (null = não alterar). */
  finalRole: string | null
  /** Aviso para exibir ao admin (papel protegido, revogação etc.). */
  warning?: string
  changed: boolean
}

/**
 * Calcula o papel de acesso final a partir da variação dos checkboxes e do
 * select "Função", respeitando a proteção de admin/master.
 */
export function computeRoleChange(input: RoleSyncInput): RoleSyncResult {
  const { before, after, profileRole, formRole, editorRole } = input

  // Proteção: a tela nunca rebaixa/altera o papel de um admin ou master.
  const currentRole = (profileRole || 'user').toLowerCase()
  if (ADMIN_ROLES.includes(currentRole)) {
    if (formRole.toLowerCase() !== currentRole) {
      return {
        finalRole: currentRole,
        changed: false,
        warning: `Este usuário é ${currentRole === 'master' ? 'master' : 'administrador'}: o papel de acesso não pode ser alterado por esta tela.`,
      }
    }
    return { finalRole: currentRole, changed: false }
  }

  // Papéis mapeados que continuam marcados (não podem ser revogados).
  const stillChecked = Object.entries(ROLE_CHECKBOX_MAP)
    .filter(([key]) => after[key])
    .map(([, role]) => role)

  const selected = formRole.toLowerCase()

  // 1. Concessão: checkbox marcado agora → papel concedido (a marcação do
  //    checkbox ajusta o papel por si só, sem depender do select Função).
  //    Exceção: se o select define deliberadamente admin/master, ele prevalece.
  const granted = Object.entries(ROLE_CHECKBOX_MAP).find(
    ([key, role]) => after[key] && !before[key],
  )
  if (granted && !ADMIN_ROLES.includes(selected)) {
    return { finalRole: granted[1], changed: granted[1] !== currentRole }
  }

  // 2. Revogação: checkbox desmarcado e o papel atual corresponde exatamente
  //    a ele. Se outro checkbox que mapeia papel continua marcado, o papel
  //    é transferido para ele (não há revogação do acesso de área).
  const revoked = Object.entries(ROLE_CHECKBOX_MAP).find(
    ([key, role]) => !after[key] && before[key] && role === currentRole,
  )
  if (revoked) {
    const remaining = stillChecked.filter((role) => role !== revoked[1])
    if (remaining.length > 0) {
      return { finalRole: remaining[0], changed: true }
    }
    return {
      finalRole: 'user',
      changed: true,
      warning: `Papel de acesso '${revoked[1]}' revogado: o usuário voltou ao acesso básico.`,
    }
  }

  // 3. Sem variação relevante nos checkboxes → mantém o papel do select.
  return { finalRole: formRole, changed: selected !== currentRole }
}

/** Garante a linha ativa em user_roles para o papel informado. */
export async function grantUserRole(userId: string, role: string): Promise<void> {
  if (!USER_ROLES_VALIDOS.includes(role)) {
    console.warn(
      `[user-roles] Papel '${role}' não é um papel de acesso válido em user_roles; gravação ignorada.`,
    )
    return
  }

  // Upsert idempotente: a unique (user_id, role) evita 409 por duplicidade.
  const { error } = await supabase
    .from('user_roles')
    .upsert({ user_id: userId, role }, { onConflict: 'user_id,role', ignoreDuplicates: true })

  if (!error) return

  // 23503 = FK user_roles_user_id_fkey: o usuário não existe mais em
  // auth.users (perfil órfão, deletado do auth). A checagem de existência
  // em auth.users não é possível pelo browser (schema auth não exposto),
  // então a própria FK é a verificação: não inserir, avisar no console e
  // deixar o save do perfil seguir normalmente.
  if (error.code === '23503') {
    console.warn(
      `[user-roles] Usuário ${userId} não existe em auth.users; papel '${role}' não gravado em user_roles.`,
    )
    return
  }

  throw error
}

/**
 * Revoga o papel de acesso: remove a linha de user_roles e, se não restar
 * nenhum papel de área, o papel de profiles volta a 'user' (feito pelo
 * chamador via finalRole).
 */
export async function revokeUserRole(userId: string, role: string): Promise<void> {
  const { error } = await supabase
    .from('user_roles')
    .delete()
    .eq('user_id', userId)
    .eq('role', role)
  if (error) throw error
}

/**
 * Fluxo completo pós-save: concede/revoga em user_roles conforme o papel
 * final calculado. Chamado DEPOIS do update de profiles.
 */
export async function syncUserRolesAfterSave(
  userId: string,
  finalRole: string,
  previousRole: string | null,
): Promise<void> {
  const final = finalRole.toLowerCase()

  // Cliente NÃO vira linha em user_roles: o acesso vem de profiles.is_client
  // e profiles.role (use-auth mescla o role do perfil nos papéis ativos).
  if (final === 'autor') await grantUserRole(userId, 'autor')

  const previous = (previousRole || 'user').toLowerCase()
  if (
    (previous === 'client' || previous === 'autor') &&
    previous !== final &&
    !ADMIN_ROLES.includes(final)
  ) {
    await revokeUserRole(userId, previous)
  }
}

/** Busca o papel de quem está editando (para a proteção admin/master). */
export async function fetchEditorRole(userId: string): Promise<string | null> {
  const { data } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle()
  return data?.role ?? null
}
