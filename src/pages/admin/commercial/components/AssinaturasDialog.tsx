import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { fetchSigners, type SignerRow } from '@/lib/contract-signers'
import { Skeleton } from '@/components/ui/skeleton'

interface AssinaturasDialogProps {
  contractId: string | null
  numeroContrato?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Rótulo amigável do status do signatário (valores reais do fluxo Autentique). */
const rotuloStatus = (status: string | null, signedAt?: string | null): string => {
  if (signedAt || (status || '').toLowerCase() === 'assinado') return 'Assinado'
  if ((status || '').toLowerCase() === 'visualizado') return 'Visualizado'
  if ((status || '').toLowerCase() === 'cancelado') return 'Cancelado'
  return 'Pendente'
}

const badgeClass = (status: string | null, signedAt?: string | null): string => {
  const r = rotuloStatus(status, signedAt)
  if (r === 'Assinado') return 'bg-green-100 text-green-800 border-green-200'
  if (r === 'Visualizado') return 'bg-blue-100 text-blue-800 border-blue-200'
  if (r === 'Cancelado') return 'bg-red-100 text-red-800 border-red-200'
  return 'bg-amber-100 text-amber-800 border-amber-200'
}

const dataHora = (iso?: string | null): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

/**
 * Diálogo "Assinaturas" da grid de Gestão de Contratos: lista os signatários
 * do contrato (nome, papel, status, viewed_at, signed_at) com progresso x/y.
 * Somente consulta — quem JÁ assinou e quem FALTA assinar.
 */
export function AssinaturasDialog({
  contractId,
  numeroContrato,
  open,
  onOpenChange,
}: AssinaturasDialogProps) {
  const [signers, setSigners] = useState<SignerRow[]>([])
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !contractId) return
    let ativo = true
    setLoading(true)
    setErro(null)
    fetchSigners(contractId)
      .then((rows) => {
        if (ativo) setSigners(rows)
      })
      .catch(() => {
        if (ativo) setErro('Não foi possível carregar os signatários.')
      })
      .finally(() => {
        if (ativo) setLoading(false)
      })
    return () => {
      ativo = false
    }
  }, [open, contractId])

  const assinados = signers.filter(
    (s) => s.signed_at || (s.status || '').toLowerCase() === 'assinado',
  ).length
  const total = signers.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Assinaturas {numeroContrato ? `— ${numeroContrato}` : ''}</DialogTitle>
          <DialogDescription>
            Quem já assinou e quem falta assinar este contrato (Autentique).
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2 py-2">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : erro ? (
          <p className="text-sm text-destructive py-2">{erro}</p>
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground py-2">
            Nenhum signatário cadastrado para este contrato.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Progresso</span>
                <span className="font-medium">
                  {assinados}/{total} assinado{assinados === 1 ? '' : 's'}
                </span>
              </div>
              <Progress value={(assinados / total) * 100} aria-label="Progresso de assinaturas" />
            </div>
            <ul className="divide-y rounded-md border">
              {signers.map((s) => {
                const r = rotuloStatus(s.status, s.signed_at)
                return (
                  <li key={s.id} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {s.profiles?.name || 'Sem nome'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.role || '—'} · Visualizou: {dataHora(s.viewed_at)} · Assinou:{' '}
                        {dataHora(s.signed_at)}
                      </p>
                    </div>
                    <Badge variant="outline" className={badgeClass(s.status, s.signed_at)}>
                      {r}
                    </Badge>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
