// Visual de página do documento do contrato nas TELAS (visualizações):
// margens de 2 cm, logomarca de branding no cabeçalho e linha de copyright
// no rodapé — o mesmo padrão do .docx (contract-docx.ts) e da impressão/PDF
// (contract-print.ts). A logo vem de system_data (storage/media, nunca base64).
// Não altera a rolagem interna (maxHeight) nem a barra de formatação sticky
// do editor — quem consome continua controlando alturas externas.
import { useEffect, useState } from 'react'
import { carregarContractBranding, type ContractBranding } from '@/lib/contract-branding'

export function ContractPagePreview({
  children,
  minHeight,
  maxHeight,
  className = '',
}: {
  children: React.ReactNode
  minHeight?: string
  maxHeight?: string
  className?: string
}) {
  const [branding, setBranding] = useState<ContractBranding | null>(null)

  useEffect(() => {
    let ativo = true
    carregarContractBranding().then((b) => {
      if (ativo) setBranding(b)
    })
    return () => {
      ativo = false
    }
  }, [])

  return (
    <div
      className={`contract-page-preview contract-doc-editor prose prose-sm max-w-none break-words overflow-y-auto ${className}`}
      style={{ minHeight, maxHeight }}
    >
      {/* Cabeçalho de página: logomarca de branding (system_data/storage). */}
      <div className="contract-page-header mb-6">
        {branding?.logoUrl && (
          <img
            src={branding.logoUrl}
            alt={`Logomarca ${branding.plataforma}`}
            width={160}
            height={48}
          />
        )}
      </div>
      {children}
      {/* Rodapé de página: mesma linha de copyright da barra do site. */}
      <div className="contract-page-footer">{branding?.copyright}</div>
    </div>
  )
}
