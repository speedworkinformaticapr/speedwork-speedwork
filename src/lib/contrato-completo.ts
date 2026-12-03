// Montagem do CONTRATO COMPLETO para visualização e impressão: corpo V6
// (contratos.content) + anexos do modelo (contract_annexes do template
// 'SGC4WEB - V6', rótulo REAL de annex_type, {{variáveis}} preenchidas com os
// dados do contrato) + aditivos do contrato (contract_additives, em ordem de
// additive_number, rótulo "Termo Aditivo N"). Cada anexo/aditivo vira uma
// seção que começa em PÁGINA NOVA na impressão — mesmo comportamento que os
// anexos embutidos já tinham. Também expõe carregarDadosDoContrato(), que
// junta cliente/SLA/plano/testemunhas para o seletor de modelo preencher as
// guias da tela Editar Contrato.
import { supabase } from '@/lib/supabase/client'
import { contractConteudoParaHtml } from './contract-print'
import { fillPlaceholders, type ContractDocData, type PlanLimits } from './contract-docx'
import { secaoMarcada } from './contract-annex-sections'
import { CONTRATADA } from './contract-speedwork'
import { rotuloTestemunha, testemunhasDoDocumento, type Testemunha } from './contract-testemunhas'

/** Template V6 da Speedwork: os anexos do modelo moram em contract_annexes. */
export const TEMPLATE_V6_ID = 'b0c000b7-6650-43ac-b8ed-6c314af2629c'

export interface SecaoDocumento {
  titulo: string
  html: string
}

/**
 * Dados do contrato para a substituição de variáveis nos anexos do modelo:
 * os 6 campos testemunha_* (com fallback Speedwork no gerador) — anexo é do
 * MODELO (compartilhado), a substituição usa os valores do contrato impresso.
 * Fontes: contrato (contratos), cliente (profiles), SLA (sla_types) e plano
 * (plans via contract_services do contrato).
 */
async function dadosTestemunhasContrato(contratoId: string): Promise<ContractDocData> {
  const { data } = await supabase
    .from('contratos')
    .select(
      `numero_contrato,
       cliente_id,
       cliente_representante_nome,
       cliente_representante_cpf,
       cliente_email_notificacao,
       valor_ciclo,
       duracao_ciclo,
       data_inicio,
       data_fim,
       reajuste_date,
       sla_id,
       testemunha_contratante_nome,
       testemunha_contratante_cpf,
       testemunha_contratante_email,
       testemunha_contratada_nome,
       testemunha_contratada_cpf,
       testemunha_contratada_email`,
    )
    .eq('id', contratoId)
    .maybeSingle()
  if (!data) return {}

  // Cliente (profiles), SLA (sla_types) e serviços do contrato em paralelo —
  // os {{placeholders}} dos anexos do modelo saem com os VALORES reais.
  const [clienteRes, slaRes, planRes] = await Promise.all([
    data.cliente_id
      ? supabase
          .from('profiles')
          .select('name, cpf_cnpj, address, email')
          .eq('id', data.cliente_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    data.sla_id
      ? supabase
          .from('sla_types')
          .select('response_time, resolution_time')
          .eq('id', data.sla_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('contract_services').select('service_id').eq('contract_id', contratoId),
  ])
  const cliente = (clienteRes.data || null) as {
    name: string | null
    cpf_cnpj: string | null
    address: string | null
    email: string | null
  } | null
  const sla = (slaRes.data || null) as {
    response_time: string | null
    resolution_time: string | null
  } | null
  const serviceIds = ((planRes.data || []) as { service_id: string }[]).map((s) => s.service_id)
  const plano = serviceIds.length
    ? (
        (await supabase
          .from('plans')
          .select(
            'name, max_users, max_storage_gb, max_traffic_gb, max_pages, max_emails, max_domains, support_hours, sla_description, reajuste_index',
          )
          .in('service_id', serviceIds)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle()) as { data: PlanLimits | null }
      ).data
    : null
  return {
    numero_contrato: data.numero_contrato,
    cliente_nome: cliente?.name || null,
    cliente_razao: cliente?.name || null,
    cliente_cnpj: cliente?.cpf_cnpj || null,
    cliente_endereco: cliente?.address || null,
    cliente_representante: data.cliente_representante_nome,
    cliente_representante_cpf: data.cliente_representante_cpf,
    cliente_email_notificacao: data.cliente_email_notificacao,
    cliente_email: cliente?.email || null,
    valor_mensal: data.valor_ciclo,
    data_inicio: data.data_inicio,
    data_fim: data.data_fim,
    reajuste_date: data.reajuste_date,
    // SLA: só prazos numéricos entram (numOuNull no fillPlaceholders filtra
    // texto livre como "Variável por prioridade", caindo no padrão do modelo).
    sla_resposta_horas: sla?.response_time ?? null,
    sla_resolucao_horas: sla?.resolution_time ?? null,
    testemunha_contratante_nome: data.testemunha_contratante_nome,
    testemunha_contratante_cpf: data.testemunha_contratante_cpf,
    testemunha_contratante_email: data.testemunha_contratante_email,
    testemunha_contratada_nome: data.testemunha_contratada_nome,
    testemunha_contratada_cpf: data.testemunha_contratada_cpf,
    testemunha_contratada_email: data.testemunha_contratada_email,
    plano,
  }
}

/** Anexos do modelo V6 (contract_annexes), na ordem de version. Com `dados`
 * (do contrato impresso), as {{variáveis}} do anexo são substituídas pelos
 * valores reais — inclusive as 6 de testemunha; sem dados (prévia do modelo),
 * o conteúdo segue cru, com os placeholders visíveis. */
export async function carregarAnexosModelo(
  dados?: ContractDocData,
  templateId: string = TEMPLATE_V6_ID,
): Promise<SecaoDocumento[]> {
  const { data } = await supabase
    .from('contract_annexes')
    .select('annex_type, version, content')
    .eq('contract_id', templateId)
    .order('version')
  return (data || []).map((a: { annex_type: string | null; content: string | null }) => {
    const cru = a.content || ''
    const preenchido = dados ? fillPlaceholders(cru, dados) : cru
    return {
      titulo: a.annex_type || 'Anexo',
      html: contractConteudoParaHtml(preenchido),
    }
  })
}

/**
 * Dados do contrato em edição, para substituição de variáveis nas telas:
 * contrato + cliente + SLA + plano + as 6 testemunhas — usado pelo seletor de
 * modelo ao carregar anexos do modelo com os VALORES do contrato. Sem
 * contrato (null), devolve undefined: as guias mostram os {{placeholders}}.
 */
export async function carregarDadosDoContrato(
  contratoId: string | null,
): Promise<ContractDocData | undefined> {
  if (!contratoId) return undefined
  return dadosTestemunhasContrato(contratoId)
}

/** Aditivos do contrato (contract_additives), ordenados por additive_number. */
export async function carregarAditivosDoContrato(contratoId: string): Promise<SecaoDocumento[]> {
  const { data } = await supabase
    .from('contract_additives')
    .select('title, additive_number, content')
    .eq('contract_id', contratoId)
    .order('additive_number')
  return (data || []).map(
    (a: { title: string | null; additive_number: number | null; content: string | null }) => ({
      titulo:
        a.title || `Termo Aditivo${a.additive_number != null ? ` Nº ${a.additive_number}` : ''}`,
      html: contractConteudoParaHtml(a.content || ''),
    }),
  )
}

/** Status que contam como aditivo VIGENTE para montar o documento: RASCUNHO
 * (em elaboração), ASSINATURAS (em coleta) e ASSINADO (fechado, vale). Só
 * CANCELADO fica de fora — comparação case-insensitive como no AddendumsV2. */
export function aditivoVigente(status: string | null | undefined): boolean {
  const s = (status || '').trim().toUpperCase()
  return s === 'ASSINADO' || s === 'ASSINATURAS' || s === 'RASCUNHO'
}

/** Aditivos VIGENTES do contrato (contract_additives), com id e número —
 * usados como guias/seções próprias na edição e na impressão completa. */
export async function carregarAditivosVigentes(
  contratoId: string,
): Promise<(SecaoDocumento & { id: string; numero: number | null })[]> {
  const { data } = await supabase
    .from('contract_additives')
    .select('id, title, additive_number, content, status')
    .eq('contract_id', contratoId)
    .order('additive_number')
  return (
    (data || []) as {
      id: string
      title: string | null
      additive_number: number | null
      content: string | null
      status: string | null
    }[]
  )
    .filter((a) => aditivoVigente(a.status))
    .map((a) => ({
      id: a.id,
      numero: a.additive_number ?? null,
      titulo: a.title || `Termo Aditivo Nº ${a.additive_number ?? ''}`.trim(),
      html: contractConteudoParaHtml(a.content || ''),
    }))
}

/**
 * Monta o conteúdo do documento EM SEÇÕES MARCADAS (contract-annex-sections),
 * na ordem do documento: corpo → anexos do modelo (contract_annexes, com o
 * rótulo REAL de annex_type e as {{variáveis}} substituídas por `dados`) →
 * aditivos vigentes do contrato (contract_additives, rotulados
 * "Termo Aditivo N" pelo additive_number). É o formato que o editor por guias
 * (ContratoEditorGuias) abre como: Corpo do Contrato, Anexo 1..5,
 * Termo Aditivo 1..N — cada guia com os valores reais preenchidos.
 */
export async function montarConteudoEmSecoes(
  corpoHtml: string,
  dados: ContractDocData | undefined,
  contratoId: string | null,
  templateId?: string,
): Promise<string> {
  const [anexos, aditivos] = await Promise.all([
    carregarAnexosModelo(dados, templateId),
    contratoId ? carregarAditivosVigentes(contratoId) : Promise.resolve([]),
  ])
  const secoes: { key: string; title: string; html: string }[] = [
    { key: 'contrato', title: 'Contrato', html: corpoHtml },
  ]
  anexos.forEach((a, i) => {
    if (!a.html.trim()) return
    secoes.push({ key: `anexo:${i + 1}`, title: a.titulo, html: a.html })
  })
  aditivos.forEach((a) => {
    if (!a.html.trim()) return
    secoes.push({
      key: `aditivo:${a.id}`,
      // Rótulo da guia = "Termo Aditivo N" pelo additive_number (igual ao
      // seletor de modelo) e {{variáveis}} preenchidas com os valores do
      // contrato — o mesmo tratamento dos anexos.
      title: `Termo Aditivo ${a.numero ?? ''}`.trim(),
      html: dados ? fillPlaceholders(a.html, dados) : a.html,
    })
  })
  return secoes.map((s) => secaoMarcada(s.key, s.title, s.html)).join('\n')
}

/** Título de seção embutido no HTML quando o conteúdo não traz o seu próprio
 * heading (anexos do modelo trazem h2 "ANEXO …"; termo aditivo traz h2 próprio). */
function comTitulo(secao: SecaoDocumento): string {
  if (/<h[1-3][\s>]/i.test(secao.html)) return secao.html
  return `<h2>${secao.titulo}</h2>\n${secao.html}`
}

/**
 * Documento completo em HTML na ordem do documento: corpo + anexos do modelo +
 * aditivos. Na tela, as seções ficam num fluxo único (rolagem contínua — sem
 * caixas empilhadas); na impressão cada seção recebe page-break via
 * .secao-pagina (contract-print.ts).
 */
export function montarDocumentoCompletoHtml(corpo: string, secoes: SecaoDocumento[]): string {
  const partes: string[] = [corpo]
  for (const secao of secoes) {
    if (!secao.html.trim()) continue
    partes.push(`<section class="secao-pagina">\n${comTitulo(secao)}\n</section>`)
  }
  return partes.filter(Boolean).join('\n')
}

/** Carrega anexos do modelo + aditivos do contrato e junta tudo com o corpo,
 * na ORDEM DO DOCUMENTO — atalho usado pela visualização e pela impressão. */
export async function carregarDocumentoCompletoHtml(corpo: string, contratoId: string) {
  const dados = await dadosTestemunhasContrato(contratoId)
  const [anexos, aditivos] = await Promise.all([
    carregarAnexosModelo(dados),
    carregarAditivosDoContrato(contratoId),
  ])
  return { html: montarDocumentoCompletoHtml(corpo, [...anexos, ...aditivos]), anexos, aditivos }
}

/** Linha de assinatura ("____ / Nome — CPF") do bloco impresso. */
function linhaAssinatura(nome: string, cpf?: string | null): string {
  return `<p class="assinatura-linha">______________________________________<br/>${nome}${cpf ? ` — CPF: ${cpf}` : ''}</p>`
}

/**
 * Bloco de ASSINATURAS da versão impressa, conforme o modelo: representante da
 * CONTRATANTE, representante da CONTRATADA e as duas testemunhas padrão.
 */
export function blocoAssinaturasHtml(opts: {
  contratante?: string | null
  contratanteCpf?: string | null
  testemunhaContratante?: Testemunha | null
  testemunhaContratada?: Testemunha | null
}): string {
  const linhas: string[] = []
  if (opts.contratante) {
    linhas.push(linhaAssinatura(opts.contratante, opts.contratanteCpf))
  }
  linhas.push(linhaAssinatura(CONTRATADA.representante, CONTRATADA.cpf))
  for (const t of testemunhasDoDocumento(opts.testemunhaContratante, opts.testemunhaContratada)) {
    linhas.push(linhaAssinatura(rotuloTestemunha(t), t.cpf))
  }
  return linhas.join('\n')
}
