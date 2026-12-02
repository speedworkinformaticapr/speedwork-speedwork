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
    buildContractDocxBlob(titulo, htmlCompleto, true, testemunhas),
  )
}
