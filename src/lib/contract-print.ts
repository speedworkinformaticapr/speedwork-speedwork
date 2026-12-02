// Impressão/PDF do contrato, anexos e aditivos: página A4 com margens de 2 cm
// em todos os lados, logomarca de branding no cabeçalho e linha de copyright
// no rodapé de CADA página (vindos de system_data via carregarContractBranding).
// O conteúdo de um contrato pode vir como texto puro (gerador V6, parágrafos
// separados por linha em branco, valores em **negrito**) ou como HTML do
// RichTextEditor. Em ambos os casos a exibição/impressão usa SEMPRE HTML —
// nunca injetar o texto cru em innerHTML.
import { contractTextoParaHtml } from './contract-docx'
import { carregarContractBranding } from './contract-branding'

export function contractConteudoParaHtml(conteudo: string): string {
  if (!conteudo) return ''
  const temTag = /<[a-z][\s\S]*>/i.test(conteudo)
  return temTag ? marcarTitulo(marcarAnexos(conteudo)) : contractTextoParaHtml(conteudo)
}

/**
 * Marca cada título de anexo embutido (h2 "ANEXO …") com .anexo-titulo — a
 * impressão/PDF aplica page-break-before: always nele, garantindo que cada
 * anexo comece em PÁGINA NOVA mesmo quando a marcação data-page-break que o
 * gerador V6 insere se perdeu na edição.
 */
export function marcarAnexos(html: string): string {
  return html.replace(/<h2([^>]*)>(\s*ANEXO\s)/gi, '<h2$1 class="anexo-titulo">$2')
}

/**
 * Marca o primeiro bloco do documento (título do contrato) com .contrato-titulo
 * — centralizado nas visualizações pelo CSS (.contract-page-preview), como o
 * h1 do .docx e da impressão. Já marcado (ou vazio) não é tocado.
 */
function marcarTitulo(html: string): string {
  if (html.includes('contrato-titulo')) return html
  const m = html.match(/^\s*<(p|div|h[1-6])\b/i)
  if (!m) return html
  return html.replace(new RegExp(`^(\\s*<${m[1]}\\b)`, 'i'), `$1 class="contrato-titulo"`)
}

/** CSS compartilhado das duas janelas de impressão (contrato simples e completo). */
const PRINT_CSS = `
  /* MARGENS DE 2 CM: @page em todos os lados; html/body SEM margem própria
     para não somar nem subtrair espaço — a primeira página começa a 2 cm da
     borda (o cabeçalho com a logo ocupa o topo DENTRO dessa margem). */
  @page { size: A4; margin: 2cm; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1F2937; font-size: 11pt; line-height: 1.5; }
  h1 { font-size: 14pt; text-align: center; margin: 0 0 16px; }
  p { margin: 0 0 10px; text-align: justify; }
  ul, ol { margin: 0 0 10px; padding-left: 28px; }
  li { margin-bottom: 4px; text-align: justify; }
  /* Padrão visual do .docx (contract-format): títulos com respiro e anexos em página nova. */
  .titulo-clausula, .titulo-secao { font-weight: bold; margin-top: 18px; }
  h2 { font-size: 12.5pt; font-weight: bold; margin: 20px 0 10px; }
  h2:first-of-type { page-break-before: avoid; }
  p[data-contract-section^="anexo:"]:not(:first-child) { page-break-before: always; }
  [data-page-break] { page-break-before: always; }
  /* Anexos embutidos no content (h2 "ANEXO …") começam em página nova —
     garantido aqui mesmo quando a marcação data-page-break se perdeu. */
  h2.anexo-titulo { page-break-before: always; }
  /* Seções do documento completo (anexos do modelo e termos de aditivo):
     cada uma começa em PÁGINA NOVA. */
  .secao-pagina { page-break-before: always; }
  .secao-pagina:first-of-type { page-break-before: avoid; }
  /* Bloco de assinaturas: segue o corpo do documento; na impressão completa
     ele é repetido em TODAS as páginas via tfoot (ver abaixo). */
  .bloco-assinaturas { margin-top: 28px; }
  .assinatura-linha { margin-top: 16px; }
  /* Cabeçalho/rodapé repetidos em cada página: tabela com thead/tfoot, que o
     Chrome repete em cada página impressa (margin-boxes de @page não são
     suportados fora do Paged.js). O tfoot leva o bloco de assinaturas quando
     a impressão é do CONTRATO COMPLETO. */
  .doc-header-footer { width: 100%; display: table; border-collapse: collapse; }
  td { padding: 0; }
  /* Nada de margem colapsada no topo do conteúdo: a página começa exatamente
     a 2 cm da borda, com o h1 do título dentro da área útil. */
  tbody > tr > td > :first-child { margin-top: 0; }
  /* Cabeçalho à ESQUERDA: logomarca da Speedwork no canto esquerdo do topo de
     todas as páginas — igual à visualização em tela (.contract-page-header)
     e ao .docx (headerParagrafos com AlignmentType.LEFT). */
  .doc-header-cell { text-align: left; padding-bottom: 8px; }
  .doc-footer-cell { text-align: center; font-size: 8pt; color: #6B7280; padding-top: 8px; }
  /* Bloco de assinaturas no rodapé de cada página (tfoot): à esquerda, como
     no .docx, com respiro acima para separar do copyright. */
  .doc-signatures-cell { text-align: left; padding-top: 16px; font-size: 10pt; }
  .doc-signatures-cell p { margin-bottom: 6px; text-align: left; }
  .doc-signatures-cell .assinatura-linha { margin-top: 10px; }
`

/**
 * Abre a janela de impressão do navegador com o conteúdo do contrato formatado
 * ("Salvar como PDF" é a saída do próprio diálogo de impressão). A fidelidade
 * do PDF pode variar levemente em relação ao .docx — comunicado na UI.
 */
export async function imprimirContrato(titulo: string, conteudo: string): Promise<void> {
  const branding = await carregarContractBranding()
  const janela = window.open('', '_blank', 'width=900,height=1000')
  if (!janela) {
    alert('Permita as janelas de pop-up do navegador para imprimir o contrato.')
    return
  }
  const corpo = contractConteudoParaHtml(conteudo)
  janela.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${esc(titulo)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<table class="doc-header-footer">
  <thead><tr><td class="doc-header-cell">${branding.logoUrl ? `<img src="${esc(branding.logoUrl)}" alt="Logomarca ${esc(branding.plataforma)}" style="height:48px;max-width:100%;object-fit:contain;" />` : ''}</td></tr></thead>
  <tbody><tr><td>
<h1>${esc(titulo)}</h1>
${corpo}
</td></tr></tbody>
  <tfoot><tr><td class="doc-footer-cell">${esc(branding.copyright)}</td></tr></tfoot>
</table>
</body>
</html>`)
  abrirImpressao(janela)
}

/**
 * IMPRESSÃO DO CONTRATO COMPLETO (corpo + anexos do modelo + termos dos
 * aditivos): usa o helper contrato-completo.ts para montar o HTML na ordem do
 * documento — cada seção em PÁGINA PRÓPRIA (.secao-pagina) — e REPETE o bloco
 * de assinaturas em TODAS as páginas: ele vai no <tfoot> da tabela de
 * cabeçalho/rodapé (mesmo mecanismo thead/tfoot já usado para logo e
 * copyright), seguido do copyright da plataforma.
 */
export async function imprimirContratoCompleto(
  titulo: string,
  htmlCompleto: string,
  blocoAssinaturas: string,
): Promise<void> {
  const branding = await carregarContractBranding()
  const janela = window.open('', '_blank', 'width=900,height=1000')
  if (!janela) {
    alert('Permita as janelas de pop-up do navegador para imprimir o contrato.')
    return
  }
  janela.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${esc(titulo)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<table class="doc-header-footer">
  <thead><tr><td class="doc-header-cell">${branding.logoUrl ? `<img src="${esc(branding.logoUrl)}" alt="Logomarca ${esc(branding.plataforma)}" style="height:48px;max-width:100%;object-fit:contain;" />` : ''}</td></tr></thead>
  <tbody><tr><td>
<h1>${esc(titulo)}</h1>
${htmlCompleto}
</td></tr></tbody>
  <tfoot>
    <tr><td class="doc-signatures-cell">${blocoAssinaturas}</td></tr>
    <tr><td class="doc-footer-cell">${esc(branding.copyright)}</td></tr>
  </tfoot>
</table>
</body>
</html>`)
  abrirImpressao(janela)
}

function abrirImpressao(janela: Window): void {
  janela.document.close()
  janela.focus()
  janela.onload = () => {
    janela.print()
  }
  // Impressão imediata: quando o onload não dispara (doc.write), imprime direto.
  setTimeout(() => {
    try {
      janela.print()
    } catch {
      /* janela fechada pelo usuário */
    }
  }, 250)
}

function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
