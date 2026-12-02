// Editor do contrato em GUIAS (padrão da tela Editar Modelo): divide o
// conteúdo integral (contratos.content, com anexos embutidos) via
// splitContractSections — 1ª aba o corpo do contrato, uma aba por anexo —
// cada uma com o RichTextEditor (barra sticky e rolagem interna preservadas).
// Ao editar qualquer aba, TODAS as seções são regravadas no content na mesma
// ordem (corpo + anexos), mantendo o h2 "ANEXO …" de cada anexo para o .docx
// e a impressão seguirem quebrando página antes de cada anexo.
// GARANTIA DE EXIBIÇÃO: se o split não produzir a seção "contrato" (falha do
// parse), o documento INTEGRAL cai na guia "Corpo do Contrato" — o corpo
// nunca fica vazio.
import { useState, useEffect, useMemo } from 'react'
import { RichTextEditor } from '@/components/ui/rich-text-editor'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  splitContractSections,
  secoesContratoValidas,
  type ContractSection,
} from '@/lib/contract-annex-sections'
import { contractConteudoParaHtml } from '@/lib/contract-print'

const ABA_CORPO = 'corpo'

export interface ContratoEditorGuiasProps {
  /** Conteúdo integral (HTML do editor ou texto V6 já convertido). */
  content: string
  setContent: (html: string) => void
  aiContext?: string
}

export function ContratoEditorGuias({ content, setContent, aiContext }: ContratoEditorGuiasProps) {
  const [abaAtiva, setAbaAtiva] = useState(ABA_CORPO)

  // Divisão das seções a partir do conteúdo integral; recalculada quando o
  // content muda por fora (geração V6, carregamento do banco). Durante a
  // digitação o onChange de cada aba grava o content integral — o useMemo
  // redivide, mas a aba ativa e o cursor seguem no editor da própria guia.
  const secoesBrutas = useMemo<ContractSection[]>(
    () => splitContractSections(contractConteudoParaHtml(content || '')),
    [content],
  )

  // FALLBACK (nunca esconder nem picar o documento): split inválido — seções
  // fora de ordem, duplicadas, corpo vazio ou texto perdido/cortado — faz o
  // DOCUMENTO INTEIRO aparecer na guia "Corpo do Contrato", como um bloco
  // único e contínuo (mesma regra da visualização).
  const htmlIntegral = useMemo(() => contractConteudoParaHtml(content || ''), [content])
  const secoes = useMemo<ContractSection[]>(() => {
    if (secoesContratoValidas(secoesBrutas, htmlIntegral)) return secoesBrutas
    return [{ key: 'contrato', title: 'Contrato', html: htmlIntegral }]
  }, [secoesBrutas, htmlIntegral])

  const anexos = secoes.filter((s) => s.key !== 'contrato')

  // Guarda: se a aba ativa deixou de existir (anexo removido fora do editor),
  // volta para o corpo — render é checado, nunca quebra.
  useEffect(() => {
    if (abaAtiva !== ABA_CORPO && !anexos.some((s) => s.key === abaAtiva)) {
      setAbaAtiva(ABA_CORPO)
    }
  }, [abaAtiva, anexos])

  /** Regrava o content integral: corpo + anexos na ordem das guias. */
  const gravarSecao = (key: string, html: string) => {
    const novas = secoes.map((s) => (s.key === key ? { ...s, html } : s))
    setContent(novas.map((s) => s.html).join('\n'))
  }

  return (
    <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="w-full">
      <TabsList
        className="flex h-auto min-w-0 w-full flex-wrap justify-start gap-1"
        aria-label="Seções editáveis do contrato"
      >
        <TabsTrigger value={ABA_CORPO}>Corpo do Contrato</TabsTrigger>
        {anexos.map((secao, i) => (
          <TabsTrigger key={secao.key} value={secao.key}>
            {rotuloSecao(secao, i)}
          </TabsTrigger>
        ))}
      </TabsList>

      {secoes.map((secao) => (
        <TabsContent
          key={secao.key}
          value={secao.key === 'contrato' ? ABA_CORPO : secao.key}
          className="mt-4"
        >
          <RichTextEditor
            key={secao.key}
            value={secao.html}
            onChange={(v) => gravarSecao(secao.key, v)}
            minHeight="480px"
            maxHeight="calc(100dvh - 320px)"
            contentClassName="contract-doc-editor"
            pagePreview
            aiContext={aiContext}
            aria-label={
              secao.key === 'contrato'
                ? 'Conteúdo do corpo do contrato'
                : `Conteúdo do ${rotuloSecao(secao, anexos.indexOf(secao))}`
            }
          />
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** Rótulo curto da guia, conforme a seção: "Anexo 1".."Anexo 5" nos anexos
 * (a partir de "ANEXO 1 – …") e "Termo Aditivo 1".."Termo Aditivo N" nos
 * aditivos (key "aditivo:…", título "Aditivo N – …" do ModeloContratoSeletor
 * ou "Termo Aditivo N" de montarConteudoEmSecoes) — sem rótulo duplicado. */
function rotuloSecao(secao: ContractSection, indice: number): string {
  if (secao.key.startsWith('aditivo:')) {
    const numero =
      secao.title.match(/^(?:Aditivo|Termo Aditivo)\s*(?:N[ºo°]?\s*)?(\d+)/i)?.[1] ?? ''
    return numero ? `Termo Aditivo ${numero}` : `Termo Aditivo ${indice + 1}`
  }
  const m = secao.title.match(/^ANEXO\s+([IVXLC]+|\d+)/i)
  return m ? `Anexo ${m[1]}` : `Anexo ${indice + 1}`
}
