// Editor do TERMO do aditivo — tela de Aditivo não mostra o contrato principal:
// um único RichTextEditor (mesma barra de formatação sticky, rolagem interna e
// formato do modelo: Segoe UI 11pt, justificado, títulos em negrito, sem papel
// branco em tela — .contract-doc-editor + pagePreview seguem o tema do app).
// Sem guias de anexos: o aditivo é só o termo.
import { RichTextEditor } from '@/components/ui/rich-text-editor'

export interface TermoAditivoEditorProps {
  value: string
  onChange: (html: string) => void
  aiContext?: string
}

export function TermoAditivoEditor({ value, onChange, aiContext }: TermoAditivoEditorProps) {
  return (
    <RichTextEditor
      value={value}
      onChange={onChange}
      minHeight="360px"
      maxHeight="calc(100dvh - 480px)"
      contentClassName="contract-doc-editor"
      pagePreview
      aiContext={aiContext}
      aria-label="Conteúdo do Termo do aditivo"
    />
  )
}
