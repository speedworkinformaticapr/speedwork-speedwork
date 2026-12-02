// Termo aditivo standalone do módulo de contratos: o ADITIVO é apenas o seu
// TERMO — nada do corpo/anexos do contrato principal entra no documento
// gravado nem na tela. Formato herdado do modelo V6 (Segoe UI 11pt,
// justificado, títulos de cláusula em negrito) via .contract-doc-editor /
// impressão / .docx. Mesmo padrão dos termos de cancelamento
// (src/lib/contract-cancelamento.ts).
import { DATA_BR, type ContractDocData } from './contract-docx'
import { CONTRATADA } from './contract-speedwork'
import { rotuloTestemunha, testemunhasDoDocumento, type Testemunha } from './contract-testemunhas'

/** Título do termo aditivo conforme o tipo, com o número sequencial por
 * contrato quando informado (ex.: "TERMO ADITIVO Nº 1"). */
export function tituloTermoAditivo(tipo: string, numero?: number | string | null): string {
  const base =
    tipo === 'renovacao'
      ? 'TERMO ADITIVO DE RENOVAÇÃO'
      : tipo === 'reajuste'
        ? 'TERMO ADITIVO DE REAJUSTE'
        : tipo === 'plano'
          ? 'TERMO ADITIVO DE MUDANÇA DE PLANO'
          : 'TERMO ADITIVO'
  const n = numero != null && String(numero).trim() !== '' ? String(numero) : ''
  return n ? `${base} Nº ${n}` : base
}

/**
 * Conteúdo HTML do termo aditivo: identificação das partes (como no preâmbulo
 * do modelo V6), dispositivo conforme o tipo e bloco de assinaturas. A
 * vigência vem dos campos do formulário (inicial = criação do termo, final =
 * fim do contrato).
 */
export function gerarTermoAditivoHtml(data: ContractDocData, tipo: string, adicao: string): string {
  const contratante = data.cliente_razao || data.cliente_nome || '[CONTRATANTE]'
  return `
<h2>${tituloTermoAditivo(tipo, data.numero_aditivo)}</h2>
<p><strong>Contrato nº:</strong> ${data.numero_contrato || '—'}</p>
<p><strong>Contratante:</strong> ${contratante}${data.cliente_cnpj ? ` — CNPJ nº ${data.cliente_cnpj}` : ''}</p>
<p><strong>Contratada:</strong> ${CONTRATADA.razao} — CNPJ nº ${CONTRATADA.cnpj}</p>
<p><strong>Vigência do aditivo:</strong> de ${DATA_BR(data.data_inicio)} a ${DATA_BR(data.data_fim)}</p>
<p>${adicao.trim()}</p>
<p>${data.local_data || 'Campo Largo'}, ${DATA_BR(data.data_inicio)}.</p>
<p>______________________________________<br/>${data.cliente_representante || '[representante da CONTRATANTE]'}${data.cliente_representante_cpf ? ` — CPF: ${data.cliente_representante_cpf}` : ''}</p>
<p>______________________________________<br/>${CONTRATADA.representante} — CPF: ${CONTRATADA.cpf}</p>
${blocoTestemunhasHtml(data)}
`.trim()
}

/** Bloco de TESTEMUNHAS do termo aditivo: as duas testemunhas do contrato (pelo
 * e-mail da assinatura, ou nome) ou, sem escolha, as padrão da Speedwork. */
function blocoTestemunhasHtml(data: ContractDocData): string {
  const testemunhas = testemunhasDoDocumento(
    {
      nome: data.testemunha_contratante_nome,
      cpf: data.testemunha_contratante_cpf,
      email: data.testemunha_contratante_email,
    },
    {
      nome: data.testemunha_contratada_nome,
      cpf: data.testemunha_contratada_cpf,
      email: data.testemunha_contratada_email,
    },
  )
    .map(
      (t: Testemunha) =>
        `<p>______________________________________<br/>${rotuloTestemunha(t)}${t.cpf ? ` — CPF: ${t.cpf}` : ''}</p>`,
    )
    .join('\n')
  return `<p><strong>TESTEMUNHAS:</strong></p>\n${testemunhas}`
}

/** Texto corrido do termo (sem HTML) — para descrição/preview. */
export function termoAditivoTextoPlano(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export { DATA_BR } from './contract-docx'
