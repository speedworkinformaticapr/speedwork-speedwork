// Guias de seções do contrato nas telas de visualização: divide o conteúdo
// integral (contratos.content, que embute os anexos) com splitContractSections
// e mostra a primeira aba como corpo do contrato e uma aba por anexo — o mesmo
// padrão da tela Editar Modelo. O contêiner segue o TEMA do app (sem papel
// branco em tela); a rolagem continua interna. REGRA DE OURO: o corpo NUNCA
// fica vazio — se o split de seções falhar, o documento inteiro aparece na
// guia "Corpo do Contrato".
import { useState, useEffect, useMemo } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Loader2 } from 'lucide-react'
import { splitContractSections, type ContractSection } from '@/lib/contract-annex-sections'
import { contractConteudoParaHtml } from '@/lib/contract-print'
import { ContractPagePreview } from './ContractPagePreview'

const ABA_CORPO = 'corpo'

export interface ContractSectionsTabsProps {
  /** Conteúdo integral do contrato (texto V6 ou HTML do editor). */
  conteudo: string
  minHeight?: string
  maxHeight?: string
}

/** Texto visível de um trecho HTML (sem tags/nbsp) — usado para detectar corpo vazio. */
function textoVisivel(html: string): string {
  return (html || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim()
}

/**
 * Visualizador em guias do contrato integral: 1ª aba o corpo, depois uma aba
 * por anexo detectado (h2 "ANEXO …" ou marcação data-contract-section).
 */
export function ContractSectionsTabs({
  conteudo,
  minHeight,
  maxHeight,
}: ContractSectionsTabsProps) {
  const [secoes, setSecoes] = useState<ContractSection[] | null>(null)
  const [abaAtiva, setAbaAtiva] = useState(ABA_CORPO)

  useEffect(() => {
    // contractTextoParaHtml (dentro do split) é síncrono; o estado serve para
    // não reprocessar a divisão a cada render do pai.
    const html = contractConteudoParaHtml(conteudo || '')
    const divididas = splitContractSections(html)
    const corpo = divididas.find((s) => s.key === 'contrato')
    // FALLBACK (nunca esconder o documento): split falhou, não encontrou o
    // corpo ou o corpo veio vazio com conteúdo existente → o documento INTEIRO
    // vai para a guia "Corpo do Contrato".
    if (!corpo || (textoVisivel(corpo.html).length === 0 && textoVisivel(html).length > 0)) {
      setSecoes([{ key: 'contrato', title: 'Contrato', html }])
    } else {
      setSecoes(divididas)
    }
    setAbaAtiva(ABA_CORPO)
  }, [conteudo])

  if (secoes === null) {
    return (
      <div
        className="flex items-center justify-center p-12"
        style={{ minHeight: minHeight || 320 }}
      >
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    )
  }

  return (
    <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="w-full">
      <TabsList
        className="flex h-auto min-w-0 w-full flex-wrap justify-start gap-1"
        aria-label="Seções do contrato"
      >
        <TabsTrigger value={ABA_CORPO}>Corpo do Contrato</TabsTrigger>
        {secoes
          .filter((s) => s.key !== 'contrato')
          .map((secao, i) => (
            <TabsTrigger key={secao.key} value={secao.key}>
              {resumirTituloAba(secao.title, i)}
            </TabsTrigger>
          ))}
      </TabsList>

      {secoes.map((secao) => (
        <TabsContent
          key={secao.key}
          // O corpo tem key 'contrato' no split, mas a guia ativa é 'corpo' —
          // mapear, senão o Radix nunca exibe o conteúdo do corpo.
          value={secao.key === 'contrato' ? ABA_CORPO : secao.key}
          className="mt-4"
        >
          <ContractPagePreview minHeight={minHeight} maxHeight={maxHeight}>
            {/* O corpo mantém o título centralizado do contrato; cada anexo já
                traz o próprio h2 "ANEXO …" no início do seu trecho (a
                data-page-break que o precede não tem efeito nas telas). */}
            <div dangerouslySetInnerHTML={{ __html: secao.html || '<p></p>' }} />
          </ContractPagePreview>
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** Rótulo curto da guia: "Anexo 1", "Anexo 2", ... a partir de "ANEXO 1 – …". */
function resumirTituloAba(titulo: string, indice: number): string {
  const m = titulo.match(/^ANEXO\s+([IVXLC]+|\d+)/i)
  return m ? `Anexo ${m[1]}` : `Anexo ${indice + 1}`
}
