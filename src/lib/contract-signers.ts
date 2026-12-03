// Gerenciamento de signatários do contrato — a tabela REAL é contract_signers
// (contract_id, profile_id, role, order_index, status). Nunca usar
// contract_signatories: ela não existe no banco.
import { supabase } from '@/lib/supabase/client'

/** Papéis disponíveis no seletor de signatário (pedido do Iverson). */
export const SIGNER_ROLES = [
  'Contratante',
  'Contratado',
  'Testemunha',
  'Testemunha Contratante',
  'Testemunha Contratada',
] as const

export interface SignerRow {
  id: string
  profile_id: string
  role: string
  order_index: number | null
  status: string | null
  viewed_at?: string | null
  signed_at?: string | null
  profiles?: { name: string; email?: string | null } | null
}

export async function fetchSigners(contractId: string): Promise<SignerRow[]> {
  const [signersRes, contratoRes] = await Promise.all([
    supabase
      .from('contract_signers')
      .select(
        'id, profile_id, role, order_index, status, viewed_at, signed_at, profiles(name, email)',
      )
      .eq('contract_id', contractId)
      .is('contract_additive_id', null)
      .order('order_index', { ascending: true }),
    // Nomes reais das testemunhas: as linhas delas em contract_signers têm
    // profile_id nulo — o nome mora nos campos testemunha_* do contrato.
    supabase
      .from('contratos')
      .select(
        'testemunha_contratante_nome, testemunha_contratada_nome, testemunha_contratante_email, testemunha_contratada_email',
      )
      .eq('id', contractId)
      .maybeSingle(),
  ])

  const contrato = (contratoRes.data || {}) as {
    testemunha_contratante_nome?: string | null
    testemunha_contratada_nome?: string | null
    testemunha_contratante_email?: string | null
    testemunha_contratada_email?: string | null
  }
  // O create-document grava as testemunhas com role 'Testemunha' e order_index
  // 100 (contratante) / 101 (contratada) — o nome real fica nos campos
  // testemunha_*_nome do contrato.
  const testemunhaPorOrdem: Record<number, string> = {}
  if (contrato.testemunha_contratante_nome)
    testemunhaPorOrdem[100] = contrato.testemunha_contratante_nome
  if (contrato.testemunha_contratada_nome)
    testemunhaPorOrdem[101] = contrato.testemunha_contratada_nome

  const rows = (signersRes.data as SignerRow[]) || []
  return rows.map((s) => {
    const ehTestemunha =
      (s.role || '').toLowerCase().startsWith('testemunha') &&
      (s.profiles?.name ? s.profiles.name.trim() === '' : true)
    const nomeTestemunha = ehTestemunha
      ? ((s.order_index != null ? testemunhaPorOrdem[s.order_index] : undefined) ??
        (s.order_index === 100
          ? contrato.testemunha_contratante_nome || undefined
          : s.order_index === 101
            ? contrato.testemunha_contratada_nome || undefined
            : undefined))
      : undefined
    if (!nomeTestemunha) return s
    return { ...s, profiles: { ...s.profiles, name: nomeTestemunha } }
  })
}

/** Salva a lista de signatários do formulário: apaga e reinsere em ordem. */
export async function saveSigners(
  contractId: string,
  signers: { profile_id: string; role: string }[],
): Promise<void> {
  await supabase.from('contract_signers').delete().eq('contract_id', contractId)
  if (signers.length === 0) return
  await supabase.from('contract_signers').insert(
    signers.map((s, i) => ({
      contract_id: contractId,
      profile_id: s.profile_id,
      role: s.role,
      order_index: i,
      status: 'Pendente',
    })),
  )
}
