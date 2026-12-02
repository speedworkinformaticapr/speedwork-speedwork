// Montagem do CONTRATO COMPLETO para visualização e impressão: corpo V6
// (contratos.content) + anexos do modelo (contract_annexes do template
// 'SGC4WEB - V6') + aditivos do contrato (contract_additives, em ordem de
// additive_number). Cada anexo/aditivo vira uma seção que começa em PÁGINA
// NOVA na impressão — mesmo comportamento que os anexos embutidos já tinham.
import { supabase } from '@/lib/supabase/client'
import { contractConteudoParaHtml } from './contract-print'
import { fillPlaceholders, type ContractDocData } from './contract-docx'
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
 */
async function dadosTestemunhasContrato(contratoId: string): Promise<ContractDocData> {
  const { data } = await supabase
    .from('contratos')
    .select(
      'testemunha_contratante_nome, testemunha_contratante_cpf, testemunha_contratante_email, testemunha_contratada_nome, testemunha_contratada_cpf, testemunha_contratada_email',
    )
    .eq('id', contratoId)
    .maybeSingle()
  return (data || {}) as Partial<ContractDocData> as ContractDocData
}

/** Anexos do modelo V6 (contract_annexes), na ordem de version. Com `dados`
 * (do contrato impresso), as {{variáveis}} do anexo são substituídas pelos
 * valores reais — inclusive as 6 de testemunha; sem dados (prévia do modelo),
 * o conteúdo segue cru, com os placeholders visíveis. */
export async function carregarAnexosModelo(dados?: ContractDocData): Promise<SecaoDocumento[]> {
  const { data } = await supabase
    .from('contract_annexes')
    .select('annex_type, version, content')
    .eq('contract_id', TEMPLATE_V6_ID)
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
