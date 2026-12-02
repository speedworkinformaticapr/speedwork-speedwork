// Pendências de assinatura (Autentique): contratos e TERMOS ADITIVOS com
// status ASSINATURAS (valor gravado pela edge function autentique-create-
// document), com progresso dos signatários, visualização e cobrança
// (reenvio do link de assinatura por e-mail) na tela Configurações > Assinaturas.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase/client'
import { useToast } from '@/hooks/use-toast'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { BellRing, Eye, Loader2 } from 'lucide-react'

/** Status "em assinatura" — comparação case-insensitive (banco grava 'ASSINATURAS'). */
function emAssinatura(status: string | null | undefined): boolean {
  return (status || '').trim().toUpperCase() === 'ASSINATURAS'
}

/** Signatário que já assinou — o webhook grava 'Assinado'. */
function jaAssinou(status: string | null | undefined): boolean {
  return (status || '').trim().toUpperCase() === 'ASSINADO'
}

/** Texto simples a partir do HTML do termo (recorte igual ao da edge function). */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

interface AditivoPendente {
  id: string
  title: string | null
  additive_number: number | null
  status: string | null
  content: string | null
  contract_id: string
  contratos?: { numero_contrato?: string | null; profiles?: { name?: string | null } | null } | null
}

interface SignerRow {
  id: string
  contract_id: string
  contract_additive_id: string | null
  status: string | null
  signature_url: string | null
  profiles?: { name?: string | null; email?: string | null } | null
}

interface ContratoRow {
  id: string
  numero_contrato: string | null
  status: string | null
  profiles?: { name?: string | null } | null
}

interface ItemLista {
  tipo: 'contrato' | 'aditivo'
  refId: string
  contractId: string
  titulo: string
  cliente: string
}

export function PendenciasAssinatura({ refreshKey = 0 }: { refreshKey?: number }) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [itens, setItens] = useState<ItemLista[]>([])
  const [signers, setSigners] = useState<SignerRow[]>([])
  const [termos, setTermos] = useState<Record<string, string>>({})
  const [cobrandoId, setCobrandoId] = useState<string | null>(null)
  const [termoAberto, setTermoAberto] = useState<{ titulo: string; texto: string } | null>(null)

  useEffect(() => {
    let vivo = true
    const carregar = async () => {
      setLoading(true)
      try {
        const [ctRes, adRes] = await Promise.all([
          supabase
            .from('contratos')
            .select('id, numero_contrato, status, profiles:cliente_id(name)')
            // ilike: não depende de caixa no valor gravado
            .ilike('status', 'assinaturas')
            .order('created_at', { ascending: false }),
          supabase
            .from('contract_additives')
            .select(
              'id, title, additive_number, status, content, contract_id, contratos(numero_contrato, profiles:cliente_id(name))',
            )
            .order('created_at', { ascending: false })
            .limit(200),
        ])
        if (ctRes.error) throw ctRes.error
        if (adRes.error) throw adRes.error

        const contratos = ((ctRes.data || []) as ContratoRow[]).filter((c) =>
          emAssinatura(c.status),
        )
        const aditivos = ((adRes.data || []) as AditivoPendente[]).filter((a) =>
          emAssinatura(a.status),
        )

        const lista: ItemLista[] = [
          ...contratos.map((c) => ({
            tipo: 'contrato' as const,
            refId: c.id,
            contractId: c.id,
            titulo: c.numero_contrato || 'Contrato',
            cliente: c.profiles?.name || '—',
          })),
          ...aditivos.map((a) => ({
            tipo: 'aditivo' as const,
            refId: a.id,
            contractId: a.contract_id,
            titulo: `Termo Aditivo Nº ${a.additive_number ?? '—'} — ${
              a.contratos?.numero_contrato || 'contrato'
            }`,
            cliente: a.contratos?.profiles?.name || '—',
          })),
        ]

        // Signatários dos documentos pendentes (para progresso e cobrança).
        const contractIds = [...new Set(lista.map((i) => i.contractId))]
        const additiveIds = aditivos.map((a) => a.id)
        let rows: SignerRow[] = []
        if (contractIds.length > 0) {
          const { data } = await supabase
            .from('contract_signers')
            .select(
              'id, contract_id, contract_additive_id, status, signature_url, profiles(name, email)',
            )
            .in('contract_id', contractIds)
          rows = (data || []) as SignerRow[]
        }
        if (!vivo) return
        setItens(lista)
        setSigners(rows.filter((s) => additiveIds.includes(s.contract_additive_id || '')))
        const mapa: Record<string, string> = {}
        for (const a of aditivos) if (a.content) mapa[a.id] = a.content
        setTermos(mapa)
      } catch (e: any) {
        console.error('PendenciasAssinatura:', e)
        if (vivo) {
          setItens([])
          setSigners([])
          setTermos({})
        }
      } finally {
        if (vivo) setLoading(false)
      }
    }
    carregar()
    return () => {
      vivo = false
    }
  }, [refreshKey, toast])

  const signersDoItem = (item: ItemLista) =>
    item.tipo === 'contrato'
      ? signers.filter((s) => s.contract_id === item.contractId && !s.contract_additive_id)
      : signers.filter((s) => s.contract_additive_id === item.refId)

  /** Cobrança: reenvia o link de assinatura (Autentique) por e-mail aos
   *  signatários que ainda não assinaram e têm link gravado. */
  const cobrar = async (item: ItemLista) => {
    const pendentes = signersDoItem(item).filter((s) => !jaAssinou(s.status) && s.signature_url)
    if (pendentes.length === 0) {
      toast({
        title: 'Nada a cobrar',
        description: 'Nenhum signatário pendente com link de assinatura para este documento.',
        variant: 'destructive',
      })
      return
    }
    setCobrandoId(item.refId)
    let falhas = 0
    for (const s of pendentes) {
      const email = s.profiles?.email
      if (!email) {
        falhas++
        continue
      }
      const { error } = await supabase.functions.invoke('send-email', {
        body: {
          type: 'custom',
          email,
          subject: `Lembrete de assinatura — ${item.titulo}`,
          html: `<p>Olá <strong>${s.profiles?.name || ''}</strong>,</p><p>Este é um lembrete: o documento <strong>${item.titulo}</strong> aguarda sua assinatura eletrônica.</p><p style="text-align:center;margin:24px 0;"><a href="${s.signature_url}" style="background-color:#4f46e5;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">Assinar documento</a></p><p>Se o botão não funcionar, copie e cole este endereço no navegador:<br>${s.signature_url}</p>`,
        },
      })
      if (error) falhas++
    }
    setCobrandoId(null)
    if (falhas === 0) {
      toast({
        title: 'Cobrança enviada',
        description: `Lembrete enviado para ${pendentes.length} signatário(s).`,
      })
    } else {
      toast({
        title: 'Cobrança parcial',
        description: `${pendentes.length - falhas} enviado(s), ${falhas} com falha (sem e-mail ou erro no envio).`,
        variant: 'destructive',
      })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="w-5 h-5 text-amber-500" /> Pendências de Assinatura
        </CardTitle>
        <CardDescription>
          Contratos e termos aditivos aguardando assinatura na Autentique (status Assinaturas).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 mr-2 animate-spin" /> Carregando pendências...
          </div>
        ) : itens.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            Nenhum documento pendente de assinatura.
          </p>
        ) : (
          <div className="border rounded-md">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Documento</TableHead>
                  <TableHead>Progresso</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itens.map((item) => {
                  const sigs = signersDoItem(item)
                  const feitas = sigs.filter((s) => jaAssinou(s.status)).length
                  return (
                    <TableRow key={`${item.tipo}-${item.refId}`}>
                      <TableCell>
                        <Badge variant="outline">
                          {item.tipo === 'contrato' ? 'Contrato' : 'Termo Aditivo'}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium">
                        {item.titulo}
                        <div className="text-xs text-muted-foreground">Cliente: {item.cliente}</div>
                      </TableCell>
                      <TableCell>
                        {sigs.length > 0 ? (
                          <span className="text-sm">
                            {feitas}/{sigs.length} assinado(s)
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">Assinaturas</Badge>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {item.tipo === 'contrato' ? (
                          <Button variant="ghost" size="sm" asChild title="Visualizar contrato">
                            <Link to={`/admin/commercial/contracts/${item.contractId}`}>
                              <Eye className="w-4 h-4 mr-1" /> Visualizar
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Visualizar termo do aditivo"
                            onClick={() =>
                              setTermoAberto({
                                titulo: item.titulo,
                                texto: termos[item.refId]
                                  ? htmlToPlainText(termos[item.refId])
                                  : 'Conteúdo não disponível.',
                              })
                            }
                          >
                            <Eye className="w-4 h-4 mr-1" /> Visualizar
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={cobrandoId === item.refId}
                          title="Reenviar link de assinatura por e-mail"
                          onClick={() => cobrar(item)}
                        >
                          {cobrandoId === item.refId ? (
                            <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                          ) : (
                            <BellRing className="w-4 h-4 mr-1" />
                          )}
                          Cobrar
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {/* Termo do aditivo em texto simples (o PDF enviado à Autentique é esse
          mesmo texto — conteúdo integral do termo gravado). */}
      <Dialog open={!!termoAberto} onOpenChange={(o) => !o && setTermoAberto(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{termoAberto?.titulo}</DialogTitle>
            <DialogDescription>Conteúdo do termo enviado para assinatura.</DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap text-sm font-sans">{termoAberto?.texto}</pre>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
