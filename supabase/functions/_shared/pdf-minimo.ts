// PDF mínimo server-side (sem dependência externa): 1 arquivo de objeto por
// página, fonte Helvetica (WinAnsi) — cabe no corpo dos textos gerados pela
// plataforma (não há glifos fora do WinAnsi). Cada seção (anexo/aditivo) é uma
// página própria, como na impressão em tela (contract-print.ts).

const MARGEM = 50
const LARGURA = 595 // A4 em pontos
const ALTURA = 842
const FONTE_TAM = 10
const LINHA = 14
const LARG_UTIL = LARGURA - MARGEM * 2

// Mapeamento de caracteres tipográficos comuns para ASCII (fora do WinAnsi).
const MAPA_ASCII: Record<string, string> = {
  '–': '-',
  '—': '-',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '…': '...',
  '•': '-',
  '\u00a0': ' ',
}

// Converte texto para WinAnsi (escapa \, ( e ), byte a byte).
function escaparTexto(t: string): string {
  let out = ''
  for (const ch of t) {
    const code = ch.codePointAt(0) || 0
    if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`
    else if (MAPA_ASCII[ch]) out += MAPA_ASCII[ch]
    else if (code < 256) out += ch
    // Glifo fora do WinAnsi: descarta (mantém o restante legível).
  }
  return out
}

/** Quebra em linhas que caibam na largura útil (aproximação por caracteres). */
function quebrarLinhas(texto: string, maxChars: number): string[] {
  const linhas: string[] = []
  for (const paragrafo of texto.split('\n')) {
    if (!paragrafo.trim()) {
      linhas.push('')
      continue
    }
    let atual = ''
    for (const palavra of paragrafo.split(/\s+/)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra
      if (tentativa.length > maxChars && atual) {
        linhas.push(atual)
        atual = palavra
      } else {
        atual = tentativa
      }
    }
    if (atual) linhas.push(atual)
  }
  return linhas
}

/** Constrói o PDF de um texto puro (saída de htmlToPlainText) — multi-página. */
export function construirPdfTexto(titulo: string, texto: string): Uint8Array {
  const tituloLinhas = quebrarLinhas(titulo, Math.floor(LARG_UTIL / (FONTE_TAM * 0.6)))
  const corpoLinhas = quebrarLinhas(texto, Math.floor(LARG_UTIL / (FONTE_TAM * 0.55)))
  const linhasPorPagina = Math.floor((ALTURA - MARGEM * 2 - tituloLinhas.length * LINHA) / LINHA)

  const paginas: string[][] = []
  for (let i = 0; i < corpoLinhas.length; i += linhasPorPagina) {
    paginas.push(corpoLinhas.slice(i, i + linhasPorPagina))
  }
  if (paginas.length === 0) paginas.push([''])

  const streams = paginas.map((linhas, idx) => {
    let y = ALTURA - MARGEM
    let conteudo = ''
    // Título na primeira página de cada documento (negrito, centralizado).
    if (idx === 0) {
      for (const tl of tituloLinhas) {
        conteudo += `BT /F2 ${FONTE_TAM + 2} Tf ${Math.round((LARGURA - tl.length * (FONTE_TAM * 0.6)) / 2)} ${y} Td (${escaparTexto(tl)}) Tj ET\n`
        y -= LINHA
      }
      y -= 8
    }
    for (const linha of linhas) {
      if (linha)
        conteudo += `BT /F1 ${FONTE_TAM} Tf ${MARGEM} ${y} Td (${escaparTexto(linha)}) Tj ET\n`
      y -= LINHA
    }
    return conteudo
  })

  // ===== Estrutura mínima de um PDF válido =====
  const objetos: string[] = []
  const total = streams.length
  const firstPageObj = 5 // reservado: catálogo(1), páginas(2), F1(3), F2(4) → páginas em 5..(4+total)
  objetos.push('<< /Type /Catalog /Pages 2 0 R >>') // 1
  const kids = paginas.map((_, i) => `${firstPageObj + i} 0 R`).join(' ')
  objetos.push(`<< /Type /Pages /Kids [${kids}] /Count ${total} >>`) // 2
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>') // 3 (F1)
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>') // 4 (F2)

  paginas.forEach((_, i) => {
    objetos.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LARGURA} ${ALTURA}] /Contents ${firstPageObj + total + i} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
    )
  })
  streams.forEach((conteudo) => {
    // /Length em BYTES (o conteúdo pode ter acentos WinAnsi — 1 char ≠ 1 byte
    // só quando >U+00FF, já descartado, então aqui char==byte, mas o &0xff na
    // serialização garante).
    const corpoBytes = new Uint8Array(conteudo.length)
    for (let i = 0; i < conteudo.length; i++) corpoBytes[i] = conteudo.charCodeAt(i) & 0xff
    objetos.push(`<< /Length ${corpoBytes.length} >>\nstream\n${conteudo}endstream`)
  })

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objetos.forEach((corpo, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${corpo}\nendobj\n`
  })
  const xrefPos = pdf.length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`

  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff
  return bytes
}
