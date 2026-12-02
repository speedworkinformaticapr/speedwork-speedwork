// Download validado do .docx de contratos/aditivos (mesmo padrão dos demais
// documentos do app): o documento é gerado em runtime pela biblioteca `docx`
// e o download passa sempre por isValidDocxBlob — nunca salvar HTML da SPA.
import { downloadValidatedDocx } from './docx-download'
import { buildContractDocxBlob, type TestemunhaDoc } from './contract-docx'

export async function downloadContractDocx(
  titulo: string,
  conteudo: string,
  filename: string,
  rodapeAssinaturas = true,
): Promise<void> {
  await downloadValidatedDocx(`/documentos/${filename}`, filename, () =>
    buildContractDocxBlob(titulo, conteudo, rodapeAssinaturas),
  )
}

/**
 * Download do CONTRATO COMPLETO em .docx: recebe o HTML já montado por
 * montarHtmlCompleto() na tela (corpo V6 com variáveis preenchidas + anexos do
 * modelo contract_annexes + aditivos vigentes de contract_additives, cada parte
 * em página própria — seções data-contract-section "anexo:N" e marcadores
 * data-page-break viram PageBreak em htmlToParagraphs) e as testemunhas do
 * formulário para o rodapé de assinaturas. Mesmo mecanismo validado do
 * downloadContractDocx (isValidDocxBlob em docx-download.ts).
 */
export async function downloadContractCompletoDocx(
  titulo: string,
  htmlCompleto: string,
  filename: string,
  testemunhas?: TestemunhaDoc[],
): Promise<void> {
  await downloadValidatedDocx(`/documentos/${filename}`, filename, () =>
    buildContractDocxBlob(titulo, marcarPaginaNovaPorParte(htmlCompleto), true, testemunhas),
  )
}

/** Garante CADA PARTE em página própria no .docx: as seções do documento
 * completo chegam como <section class="secao-pagina"> (contrato-completo.ts),
 * mas htmlToParagraphs só quebra página para data-page-break, seções
 * "anexo:N" e h2 "ANEXO …" — injeta o marcador antes de cada seção, cobrindo
 * também os termos aditivos ("Termo Aditivo N"). */
function marcarPaginaNovaPorParte(html: string): string {
  return html.replace(/<section class="secao-pagina">/g, '<div data-page-break="1"></div>$&')
}
