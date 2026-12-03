// Editor do contrato em GUIAS (padrão da tela Editar Modelo): divide o
// conteúdo integral (contratos.content, com anexos e aditivos embutidos) via
// splitContractSections — 1ª aba o corpo do contrato, uma aba por anexo
// (RÓTULO REAL de cada annex_type/section title) e uma por termo aditivo —
// cada uma com o RichTextEditor (barra sticky e rolagem interna preservadas).
// Ao editar qualquer aba, TODAS as seções são regravadas no content na mesma
// ordem (corpo + anexos + aditivos), mantendo o h2 "ANEXO …" de cada anexo
// para o .docx e a impressão seguirem quebrando página antes de cada anexo.
// VALORES DAS VARIÁVEIS: com contractId informado, os dados do contrato
// (carregarDadosDoContrato: contrato + cliente + SLA + plano + as 6
// testemunha_*) preenchem os {{placeholders}} ainda presentes em cada guia
// (fillPlaceholders, com fallback para as testemunhas padrão da Speedwork) —
// só na EXIBIÇÃO, para não regravar o content por conta própria. Sem contrato
// selecionado, os {{placeholders}} seguem visíveis.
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
import { fillPlaceholders, type ContractDocData } from '@/lib/contract-docx'
import { carregarDadosDoContrato } from '@/lib/contrato-completo'
import { contractConteudoParaHtml } from '@/lib/contract-print'

const ABA_CORPO = 'corpo'

export interface ContratoEditorGuiasProps {
  /** Conteúdo integral (HTML do editor ou texto V6 já convertido). */
  content: string
  setContent: (html: string) => void
  aiContext?: string
  /** Contrato em edição: preenche as {{variáveis}} das guias com os valores
   * reais (null/undefined = sem contrato — placeholders visíveis). */
  contractId?: string | null
}

export function ContratoEditorGuias({
  content,
  setContent,
  aiContext,
  contractId,
}: ContratoEditorGuiasProps) {
  const [abaAtiva, setAbaAtiva] = useState(ABA_CORPO)
  const [dados, setDados] = useState<ContractDocData | undefined>(undefined)

  // Dados do contrato em edição (incluindo as 6 testemunha_*): sem contrato
  // selecionado, dados fica undefined e as guias mostram os {{placeholders}}.
  useEffect(() => {
    let ativo = true
    if (!contractId) {
      setDados(undefined)
      return
    }
    carregarDadosDoContrato(contractId).then((d) => {
      if (ativo) setDados(d)
    })
    return () => {
      ativo = false
    }
  }, [contractId])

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

  // Rótulos das guias (um por seção, SEM duplicados): "Corpo do Contrato" +
  // rótulo real de cada anexo/aditivo. Se dois rótulos coincidirem, o segundo
  // em diante recebe um sufixo posicional — nunca "Anexo 1" duas vezes.
  const rotulos = useMemo(() => rotulosUnicos(anexos), [anexos])

  // Guarda: se a aba ativa deixou de existir (anexo removido fora do editor),
  // volta para o corpo — render é checado, nunca quebra.
  useEffect(() => {
    if (abaAtiva !== ABA_CORPO && !anexos.some((s) => s.key === abaAtiva)) {
      setAbaAtiva(ABA_CORPO)
    }
  }, [abaAtiva, anexos])

  /** HTML EXIBIDO na guia: com dados do contrato, os {{placeholders}} ainda
   * presentes saem com os VALORES (testemunhas com fallback Speedwork); sem
   * contrato, o HTML segue cru. Só exibição — o content não é regravado aqui. */
  const htmlExibido = (html: string) => (dados ? fillPlaceholders(html, dados) : html)

  /** Regrava o content integral: corpo + anexos + aditivos na ordem das guias.
   * Durante a digitação o useMemo redivide o content a cada tecla — sem o
   * travamento, o editor trocaria de guia sozinho quando o rótulo mudasse
   * ("Anexo 1" → "ANEXO 1 – TÍTULO"). Por 800ms após a última tecla, o split
   * segue no estado secoesEdicao, com o reparse suspenso. */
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
        {anexos.map((secao) => (
          <TabsTrigger key={secao.key} value={secao.key}>
            {rotulos.get(secao.key) || secao.title}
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
            value={htmlExibido(secao.html)}
            onChange={(v) => gravarSecao(secao.key, v)}
            minHeight="480px"
            maxHeight="calc(100dvh - 320px)"
            contentClassName="contract-doc-editor"
            pagePreview
            aiContext={aiContext}
            aria-label={`Conteúdo do ${secao.key === 'contrato' ? 'corpo do contrato' : rotulos.get(secao.key) || secao.title}`}
          />
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** Rótulo curto de uma guia, conforme a seção: anexos usam o RÓTULO REAL do
 * documento ("Anexo 1".."Anexo 5", do annex_type/seção "ANEXO N – …"); os
 * aditivos (key "aditivo:…") usam "Termo Aditivo N" pelo número do título
 * (additive_number do banco). Título sem padrão reconhecível vira o próprio
 * título — nunca um rótulo inventado por posição. */
function rotuloSecao(secao: ContractSection): string {
  const titulo = (secao.title || '').trim()
  if (secao.key.startsWith('aditivo:')) {
    const numero = titulo.match(/^(?:Aditivo|Termo Aditivo)\s*(?:N[ºo°]?\s*)?(\d+)/i)?.[1]
    if (numero) return `Termo Aditivo ${numero}`
    return titulo || 'Termo Aditivo'
  }
  const m = titulo.match(/^ANEXO\s+([IVXLC]+|\d+)/i)
  if (m) return `Anexo ${m[1]}`
  return titulo || 'Anexo'
}

/** Rótulo por seção, garantindo UNICIDADE: repetido ganha sufixo "(2)", "(3)"… */
function rotulosUnicos(anexos: ContractSection[]): Map<string, string> {
  const usados = new Map<string, number>()
  const resultado = new Map<string, string>()
  for (const secao of anexos) {
    const base = rotuloSecao(secao)
    const n = (usados.get(base) ?? 0) + 1
    usados.set(base, n)
    resultado.set(secao.key, n === 1 ? base : `${base} (${n})`)
  }
  return resultado
}
