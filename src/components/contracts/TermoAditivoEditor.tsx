// Editor do TERMO do aditivo — tela de Aditivo não mostra o contrato principal:
// um único RichTextEditor (mesma barra de formatação sticky, rolagem interna e
// formato do modelo: Segoe UI 11pt, justificado, títulos em negrito, sem papel
// branco em tela — .contract-doc-editor + pagePreview seguem o tema do app).
// Sem guias de anexos: o aditivo é só o termo. Ao lado, painel de variáveis
// (TermoAditivoVariaveis) que insere o placeholder na posição do cursor —
// mesmo caminho de inserção do ContractSectionEditor (execCommand insertHTML).
import * as React from 'react'
import { RichTextEditor } from '@/components/ui/rich-text-editor'
import { TermoAditivoVariaveis } from '@/components/contracts/TermoAditivoVariaveis'

export interface TermoAditivoEditorProps {
  value: string
  onChange: (html: string) => void
  aiContext?: string
}

export function TermoAditivoEditor({ value, onChange, aiContext }: TermoAditivoEditorProps) {
  const editorRef = React.useRef<HTMLDivElement | null>(null)

  const inserirNoCursor = React.useCallback(
    (html: string) => {
      const el = editorRef.current
      if (!el) return
      el.focus()
      document.execCommand('insertHTML', false, html)
      onChange(el.innerHTML)
    },
    [onChange],
  )

  return (
    <div className="flex flex-col xl:flex-row gap-4 items-start">
      <div className="flex-1 min-w-0 w-full">
        <RichTextEditor
          ref={editorRef}
          value={value}
          onChange={onChange}
          minHeight="360px"
          maxHeight="calc(100dvh - 480px)"
          contentClassName="contract-doc-editor"
          pagePreview
          aiContext={aiContext}
          aria-label="Conteúdo do Termo do aditivo"
        />
      </div>
      <TermoAditivoVariaveis
        className="xl:w-80 w-full shrink-0"
        texto={value || ''}
        onInserir={inserirNoCursor}
      />
    </div>
  )
}
