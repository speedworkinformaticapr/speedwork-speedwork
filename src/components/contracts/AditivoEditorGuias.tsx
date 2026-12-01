// Editor do ADITIVO em GUIAS (mesmo padrão do formulário de contrato —
// ContratoEditorGuias — e da tela Editar Modelo): 1ª guia o TERMO (corpo do
// aditivo gerado pelo motor V6), depois uma guia por anexo. Cada guia tem o
// RichTextEditor (barra de formatação sticky, rolagem interna, formato do
// modelo: Segoe UI 11pt, justificado, títulos em negrito, SEM papel branco em
// tela — .contract-doc-editor + pagePreview seguem o tema do app).
// Adicionar Anexo fica na linha das guias; Remover anexo, no cabeçalho da
// própria guia, com confirmação (ConfirmDialog). O pai recebe o conteúdo
// INTEGRAL (termo + anexos concatenados, com h2 "ANEXO …" de cada anexo) —
// o documento gravado continua sendo um conteúdo único, como nos contratos.
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RichTextEditor } from '@/components/ui/rich-text-editor'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { useToast } from '@/hooks/use-toast'
import {
  splitContractSections,
  secoesContratoValidas,
  tituloAbaAnexo,
  type ContractSection,
} from '@/lib/contract-annex-sections'
import { contractConteudoParaHtml } from '@/lib/contract-print'

const ANEXOS_MAX = 20
const ABA_CORPO = 'corpo'

export interface AditivoEditorGuiasProps {
  /** Conteúdo integral (HTML do editor ou texto V6 já convertido). */
  content: string
  /** Chamado a cada edição com o conteúdo INTEGRAL (termo + anexos). */
  onChange: (htmlIntegral: string) => void
  /** Rótulo da guia do termo (ex.: "Termo de Renovação"). */
  labelTermo?: string
  aiContext?: string
}

/** Anexo com dados: tem algum texto ou elemento de conteúdo. */
function anexoTemDados(html: string): boolean {
  if (/<(img|table|hr)\b/i.test(html)) return true
  return (
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim().length > 0
  )
}

/** Rótulo curto da guia: "Anexo 1", "Anexo 2", ... a partir de "ANEXO 1 – …". */
function rotuloAba(titulo: string, indice: number): string {
  const m = titulo.match(/^ANEXO\s+([IVXLC]+|\d+)/i)
  return m ? `Anexo ${m[1]}` : `Anexo ${indice + 1}`
}

export function AditivoEditorGuias({
  content,
  onChange,
  labelTermo = 'Termo do Aditivo',
  aiContext,
}: AditivoEditorGuiasProps) {
  const { toast } = useToast()
  const [abaAtiva, setAbaAtiva] = useState(ABA_CORPO)
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null)

  // Divisão em seções a partir do conteúdo integral; recalculada quando o
  // content muda por fora (geração V6, recarga do banco).
  const htmlIntegral = useMemo(() => contractConteudoParaHtml(content || ''), [content])
  const secoesBrutas = useMemo<ContractSection[]>(
    () => splitContractSections(htmlIntegral),
    [htmlIntegral],
  )

  // FALLBACK (nunca esconder nem picar o documento): split inválido — seções
  // fora de ordem, duplicadas, corpo vazio ou texto perdido — faz o DOCUMENTO
  // INTEIRO aparecer na guia do termo (mesma regra dos contratos).
  const secoes = useMemo<ContractSection[]>(() => {
    if (secoesContratoValidas(secoesBrutas, htmlIntegral)) return secoesBrutas
    return [{ key: 'contrato', title: 'Termo', html: htmlIntegral }]
  }, [secoesBrutas, htmlIntegral])

  const anexos = secoes.filter((s) => s.key !== 'contrato')

  // Guarda: se a guia ativa deixou de existir (anexo removido fora do editor),
  // volta para o termo.
  useEffect(() => {
    if (abaAtiva !== ABA_CORPO && !anexos.some((s) => s.key === abaAtiva)) {
      setAbaAtiva(ABA_CORPO)
    }
  }, [abaAtiva, anexos])

  /** Regrava o content integral: termo + anexos na ordem das guias. */
  const gravarSecao = (key: string, html: string) => {
    const novas = secoes.map((s) => (s.key === key ? { ...s, html } : s))
    onChange(novas.map((s) => s.html).join('\n'))
  }

  // Sufixo de unicidade da chave do anexo novo (reuso do rótulo "Anexo n" não
  // colide com guias de anexos carregados do banco).
  const proximoIndice = anexos.length

  const adicionarAnexo = () => {
    if (anexos.length >= ANEXOS_MAX) {
      toast({ title: `Limite de ${ANEXOS_MAX} anexos atingido`, variant: 'destructive' })
      return
    }
    // Anexo novo: página nova no .docx/impressão (h2 "ANEXO n" como nos
    // contratos) e guia imediatamente ativada.
    const n = proximoIndice + 1
    const rotulo = tituloAbaAnexo(n)
    const nova: ContractSection = {
      key: `anexo:${n}`,
      title: rotulo.toUpperCase(),
      html: `<h2>${rotulo.toUpperCase()}</h2><p><br></p>`,
    }
    onChange([...secoes, nova].map((s) => s.html).join('\n'))
    setAbaAtiva(nova.key)
  }

  const removerAnexo = (indice: number) => {
    const restantes = secoes.filter((_, i) => i !== indice + 1)
    onChange(restantes.map((s) => s.html).join('\n'))
    setAbaAtiva(ABA_CORPO)
  }

  const termoLabel = labelTermo

  return (
    <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="w-full">
      {/* Linha das guias com o botão "Adicionar Anexo" ao lado das abas. */}
      <div className="flex flex-wrap items-center gap-2">
        <TabsList className="flex h-auto min-w-0 flex-1 flex-wrap justify-start gap-1">
          <TabsTrigger value={ABA_CORPO}>{termoLabel}</TabsTrigger>
          {anexos.map((secao, i) => (
            <TabsTrigger key={secao.key} value={secao.key}>
              {rotuloAba(secao.title, i)}
            </TabsTrigger>
          ))}
        </TabsList>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={adicionarAnexo}
        >
          <Plus className="h-4 w-4 mr-1" />
          Adicionar Anexo
        </Button>
      </div>

      {secoes.map((secao, i) => (
        <TabsContent
          key={secao.key}
          value={secao.key === 'contrato' ? ABA_CORPO : secao.key}
          className="mt-4"
        >
          {secao.key !== 'contrato' && (
            <div className="mb-4 flex items-center justify-between gap-4">
              <div>
                <h3 id={`aditivo-anexo-titulo-${i}`} className="text-base font-semibold">
                  Conteúdo do {rotuloAba(secao.title, i - 1)}
                </h3>
                <p className="text-sm text-muted-foreground">
                  Este anexo é gravado no documento do aditivo e gerado como página separada no
                  .docx.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => setConfirmRemove(i - 1)}
              >
                <Trash2 className="h-4 w-4 mr-1" />
                Remover anexo
              </Button>
            </div>
          )}
          <RichTextEditor
            key={secao.key}
            value={secao.html}
            onChange={(v) => gravarSecao(secao.key, v)}
            minHeight="360px"
            maxHeight="calc(100dvh - 480px)"
            contentClassName="contract-doc-editor"
            pagePreview
            aiContext={aiContext}
            aria-label={
              secao.key === 'contrato'
                ? `Conteúdo do ${termoLabel}`
                : `Conteúdo do ${rotuloAba(secao.title, i - 1)}`
            }
          />
        </TabsContent>
      ))}

      <ConfirmDialog
        open={confirmRemove !== null}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
        title="Remover anexo"
        description={`Remover o ${
          confirmRemove != null ? rotuloAba(anexos[confirmRemove]?.title || '', confirmRemove) : ''
        } deste aditivo? A remoção é efetivada ao salvar o aditivo.`}
        confirmLabel="Remover"
        destructive
        onConfirm={() => {
          if (confirmRemove != null) removerAnexo(confirmRemove)
          setConfirmRemove(null)
        }}
      />
    </Tabs>
  )
}
