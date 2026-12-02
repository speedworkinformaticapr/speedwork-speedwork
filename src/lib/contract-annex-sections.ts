// Anexos editáveis do contrato: seções (Contrato, Anexo 1, Anexo 2, ...) com
// persistência própria em contract_annexes (contract_id, annex_type, content).
// O documento integral (corpo + anexos) continua salvo em contratos.content —
// as seções são a forma editável; o campo integral segue como fonte do .docx
// e da impressão. Cada seção usa o formato de seção do contrato-seções:
//   <p data-contract-section="contrato">…</p>
//   <p data-contract-section="anexo:1|ANEXO 1 – TÍTULO">…</p>
import { supabase } from '@/lib/supabase/client'
import { contractTextoParaHtml } from './contract-docx'

export interface ContractSection {
  key: string
  title: string
  html: string
}

// Tolerante a outros atributos no wrapper (ex.: class="contrato-titulo" que
// marcarTitulo adiciona ao primeiro <p> do conteúdo).
const RE = /<p[^>]*\bdata-contract-section="([^"]*)"[^>]*>/g

// Início de um anexo no HTML: div data-page-break opcional + <h2>ANEXO …
const RE_INICIO_ANEXO = /(?:<div[^>]*data-page-break[^>]*>\s*<\/div>\s*)?<h2[^>]*>\s*ANEXO\s/gi
const RE_TITULO_ANEXO = /<h2[^>]*>\s*ANEXO\s+([IVXLC]+|\d+)\s*(?:[–\-—:]\s*([^<]*))?/i

/**
 * Divide o conteúdo integral do contrato em seções: a primeira é o próprio
 * contrato e as demais são os anexos, detectados por títulos "ANEXO <n|romano>"
 * — nos blocos marcados com data-contract-section, nos títulos <h2>ANEXO …</h2>
 * do HTML do editor ou nos títulos que viram <h2> na conversão do texto V6
 * (contractTextoParaHtml), inclusive quando estão no MEIO de um bloco de texto
 * corrido (contratos gerados na lógica antiga, sem marcações).
 *
 * GARANTIA DE ORDEM E INTEGRIDADE: nos ramos HTML/texto cada seção é uma
 * FATIA CONTÍGUA do conteúdo original (cortes nos títulos de anexo) — a ordem
 * do documento é preservada por construção e nada é perdido, duplicado ou
 * reordenado. O ramo de blocos marcados preserva a ordem em que as marcas
 * aparecem; se sair corrompido (fora de ordem/duplicado/com texto perdido),
 * as telas caem no fallback via secoesContratoValidas.
 */
export function splitContractSections(content: string): ContractSection[] {
  if (!content) return [{ key: 'contrato', title: 'Contrato', html: '' }]

  // 1) Conteúdo já salvo pelo editor de seções: os blocos marcados são CORTES
  //    no HTML integral — cada seção é a FATIA CONTÍGUA do conteúdo original
  //    que vai do início do bloco até o início do próximo (o texto solto entre
  //    blocos é anexado à seção anterior; nada é perdido, duplicado ou
  //    reordenado). As fatias não param no primeiro </p> do wrapper — os blocos
  //    contêm <p> aninhados e um corte ali fragmentaria o documento no meio da
  //    frase (bug exibido no contrato CTR-1795238044243). A ordem do documento
  //    é preservada por construção (ordem crescente de posição); qualquer
  //    corrupção residual cai no fallback das telas via secoesContratoValidas.
  const marcadas = [...content.matchAll(RE)].filter((m) => m.index !== undefined)
  if (marcadas.length > 0) {
    const secoes: ContractSection[] = []
    for (let i = 0; i < marcadas.length; i += 1) {
      const m = marcadas[i]
      const inicio = m.index as number
      const fim = i + 1 < marcadas.length ? (marcadas[i + 1].index as number) : content.length
      let pedaco = content.slice(inicio, fim)
      const [key, titulo = ''] = m[1].split('|')
      if (secoes.length === 0 && inicio > 0) {
        // Texto ANTES do primeiro bloco marcado nunca é descartado: sem seção
        // "contrato" explícita, ele vira a primeira seção do corpo; com ela
        // (key "contrato"), entra no COMEÇO da própria seção.
        const prefixo = content.slice(0, inicio)
        if (key !== 'contrato') {
          secoes.push({ key: 'contrato', title: 'Contrato', html: prefixo })
        } else {
          pedaco = prefixo + pedaco
        }
      }
      // CADA bloco marcado vira a PRÓPRIA seção (guia), na ordem em que aparece
      // — a fatia vai do início do bloco até o início do seguinte. Anexar a
      // fatia na seção ANTERIOR colapsaria corpo + anexos + aditivos numa
      // única guia (bug exibido na geração V6).
      secoes.push({
        key,
        title: titulo || (key === 'contrato' ? 'Contrato' : `Anexo ${key.replace('anexo:', '')}`),
        html: pedaco,
      })
    }
    return secoes
  }

  // 2) HTML (do editor ou da conversão do texto V6): cortes contíguos nos
  //    títulos de anexo — a seção 0 é tudo antes do 1º "ANEXO …".
  const cortes: number[] = []
  RE_INICIO_ANEXO.lastIndex = 0
  let corte: RegExpExecArray | null
  while ((corte = RE_INICIO_ANEXO.exec(content)) !== null) cortes.push(corte.index)
  if (cortes.length === 0 || cortes[0] === 0) {
    // Sem anexo detectável (ou documento que já começa em anexo): documento
    // inteiro como corpo — nada fica oculto.
    return [{ key: 'contrato', title: 'Contrato', html: content }]
  }

  const secoes: ContractSection[] = [
    { key: 'contrato', title: 'Contrato', html: content.slice(0, cortes[0]) },
  ]
  let n = 0
  for (let i = 0; i < cortes.length; i += 1) {
    const fim = i + 1 < cortes.length ? cortes[i + 1] : content.length
    const pedaco = content.slice(cortes[i], fim)
    const tituloMatch = pedaco.match(RE_TITULO_ANEXO)
    if (!tituloMatch) {
      // Não deve ocorrer (o corte só existe onde o regex casou), mas por
      // segurança o pedaço segue anexado à seção ANTERIOR — nada é descartado.
      secoes[secoes.length - 1].html += pedaco
      continue
    }
    n += 1
    const rotulo = /^<h2[^>]*>\s*ANEXO\s+\d+/i.test(tituloMatch[0])
      ? tituloMatch[1]
      : String(romanToInt(tituloMatch[1].toUpperCase()))
    const descricao = (tituloMatch[2] || '').trim()
    secoes.push({
      key: `anexo:${n}`,
      title: descricao ? `ANEXO ${rotulo} – ${descricao}` : `ANEXO ${rotulo}`,
      html: pedaco,
    })
  }
  return secoes
}

function romanToInt(roman: string): number {
  const mapa: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  let total = 0
  for (let i = 0; i < roman.length; i += 1) {
    const atual = mapa[roman[i]] || 0
    const prox = mapa[roman[i + 1]] || 0
    total += atual < prox ? -atual : atual
  }
  return total
}

/** Texto visível normalizado de um trecho HTML (sem tags, espaços colapsados). */
export function textoVisivelNormalizado(html: string): string {
  return (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Confere se o split de seções é CONFIÁVEL para exibição: exatamente uma
 * seção "contrato" e ela é a primeira, sem chaves duplicadas, com corpo não
 * vazio e com o texto integral preservado NA ORDEM (o texto concatenado das
 * seções tem de ser igual ao do documento inteiro). Qualquer falha — split
 * desordenado, duplicado ou com texto perdido/cortado — devolve false e as
 * telas mostram o DOCUMENTO INTEIRO na guia "Corpo do Contrato".
 */
export function secoesContratoValidas(secoes: ContractSection[], htmlIntegral: string): boolean {
  if (secoes.length === 0) return false
  if (secoes[0].key !== 'contrato') return false
  if (secoes.slice(1).some((s) => s.key === 'contrato')) return false
  if (new Set(secoes.map((s) => s.key)).size !== secoes.length) return false
  if (!textoVisivelNormalizado(secoes[0].html)) return false
  const textoSecoes = textoVisivelNormalizado(secoes.map((s) => s.html).join(' '))
  const textoIntegral = textoVisivelNormalizado(htmlIntegral)
  if (!textoSecoes || !textoIntegral) return false
  return textoSecoes === textoIntegral
}

/** Junta as seções de volta no documento integral (contrato + anexos), com a
 * marcação por atributo preservada para o .docx e a impressão. */
export function joinContractSections(secoes: ContractSection[]): string {
  return secoes
    .map((s) => `<p data-contract-section="${s.key}|${escAttr(s.title)}">${s.html}</p>`)
    .join('\n')
}

/** Constrói o HTML de uma seção marcada (uma aba do editor de modelo). */
export function secaoMarcada(key: string, title: string, html: string): string {
  return `<p data-contract-section="${key}|${escAttr(title)}">${html}</p>`
}

function escAttr(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

/** Título da aba de um anexo: "Anexo 1", "Anexo 2", ... */
export function tituloAbaAnexo(indice1: number): string {
  return `Anexo ${indice1}`
}

export interface AnnexRow {
  id: string
  annex_type: string
  content: string | null
}

/** Carrega os anexos salvos do contrato (contract_annexes). */
export async function fetchContractAnnexes(contractId: string): Promise<AnnexRow[]> {
  const { data } = await supabase
    .from('contract_annexes')
    .select('id, annex_type, content')
    .eq('contract_id', contractId)
    .order('created_at', { ascending: true })
  return (data as AnnexRow[]) || []
}

/** Persiste os anexos editados no contrato: apaga e reinsere, um por anexo. */
export async function saveContractAnnexes(
  contractId: string,
  anexos: { title: string; html: string }[],
): Promise<void> {
  await supabase.from('contract_annexes').delete().eq('contract_id', contractId)
  if (anexos.length === 0) return
  await supabase.from('contract_annexes').insert(
    anexos.map((a, i) => ({
      contract_id: contractId,
      annex_type: a.title || tituloAbaAnexo(i + 1),
      version: `v${i + 1}`,
      content: a.html,
    })),
  )
}
