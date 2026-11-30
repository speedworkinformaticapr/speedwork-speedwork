// Guias de seções do contrato nas telas de visualização e no editor do
// formulário: divide o conteúdo integral (contratos.content, que embute os
// anexos) com splitContractSections e mostra a primeira aba como corpo do
// contrato e uma aba por anexo — o mesmo padrão da tela Editar Modelo.
// Visual de página integral (papel branco, margens 2 cm, logo no cabeçalho e
// rodapé de copyright) via ContractPagePreview; a rolagem continua interna.
import { useState, useEffect } from 'react'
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
    setSecoes(splitContractSections(contractConteudoParaHtml(conteudo || '')))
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
        <TabsContent key={secao.key} value={secao.key} className="mt-4">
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
