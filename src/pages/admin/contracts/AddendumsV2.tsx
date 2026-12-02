// Tela de Aditivos do módulo de contratos: lista por contrato, criação e
// edição de aditivo (renovação, reajuste, mudança de plano) gerado pelo mesmo
// motor V6 do Wizard v2 (src/lib/contract-docx.ts + download validado).
// A tela NÃO mostra o contrato principal: só o TERMO do aditivo, em um único
// editor rico (TermoAditivoEditor — mesma barra de formatação do modelo, sem
// guias de anexos). O gravado é o conteúdo INTEGRAL do termo; edição de
// aditivo existente faz UPDATE (nunca duplica linha).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, FileText, PenLine, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/hooks/use-toast'
import { useAuth } from '@/hooks/use-auth'
import { Pencil } from 'lucide-react'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { TermoAditivoEditor } from '@/components/contracts/TermoAditivoEditor'
import {
  BRL,
  DATA_BR,
  buildContractDocxBlob,
  fillPlaceholders,
  formatLimites,
  type ContractDocData,
} from '@/lib/contract-docx'
import { gerarTermoAditivoHtml } from '@/lib/contract-aditivo-termo'
import { criarDocumentoAutentique } from '@/services/autentique'

import { fetchPlanCatalog, planMonthlyValue, type PlanCatalogRow } from '@/services/plan-catalog'

interface ContratoRow {
  id: string
  numero_contrato?: string | null
  cliente_id?: string | null
  plan_id?: string | null
  valor_ciclo?: number | null
  data_inicio?: string | null
  data_fim?: string | null
  reajuste_date?: string | null
  reajuste_index?: string | null
  renewal_date?: string | null
  status?: string | null
  cliente_representante_nome?: string | null
  cliente_representante_cpf?: string | null
  cliente_email_notificacao?: string | null
  testemunha_contratante_nome?: string | null
  testemunha_contratante_cpf?: string | null
  testemunha_contratante_email?: string | null
  testemunha_contratada_nome?: string | null
  testemunha_contratada_cpf?: string | null
  testemunha_contratada_email?: string | null
  profiles?: { name?: string | null } | null
}

interface AditivoRow {
  id: string
  contract_id: string
  title?: string | null
  additive_type?: string | null
  status?: string | null
  content?: string | null
  start_date?: string | null
  end_date?: string | null
  created_at?: string | null
  /** Número sequencial do Termo Aditivo POR CONTRATO (1, 2, 3…). */
  additive_number?: number | null
  contratos?: { numero_contrato?: string | null } | null
}

interface ClienteRow {
  id: string
  name?: string | null
  cpf_cnpj?: string | null
  address?: string | null
}

type PlanoRow = PlanCatalogRow

const TIPOS: Record<string, string> = {
  renovacao: 'Renovação',
  reajuste: 'Reajuste',
  plano: 'Mudança de Plano',
  outros: 'Outros',
}

function hojeIso() {
  return new Date().toISOString().split('T')[0]
}

function addMeses(iso: string, meses: number) {
  const d = new Date(`${iso}T12:00:00`)
  d.setMonth(d.getMonth() + meses)
  return d.toISOString().split('T')[0]
}

/**
 * Status que BLOQUEIAM nova solicitação de assinatura — comparação
 * case-insensitive (trim + upper) para não depender da caixa gravada no banco:
 * 'ASSINATURAS' é o valor gravado pela edge function autentique-create-document
 * (documento enviado para a Autentique) e 'Assinado' é o gravado pelo webhook
 * (autentique-webhook) quando todos assinam.
 */
export function bloqueadoPorStatus(status: string | null | undefined): boolean {
  const s = (status || '').trim().toUpperCase()
  return s === 'ASSINATURAS' || s === 'ASSINADO'
}

export default function AddendumsV2() {
  const { roles } = useAuth()
  const podeEditar = roles.includes('master') || roles.includes('admin')

  const [aditivos, setAditivos] = useState<AditivoRow[]>([])
  const [contratos, setContratos] = useState<ContratoRow[]>([])
  const [clientes, setClientes] = useState<ClienteRow[]>([])
  const [planos, setPlanos] = useState<PlanoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [filtroContrato, setFiltroContrato] = useState('all')

  // Conteúdo INTEGRAL editável do TERMO do aditivo: null = usar o termo gerado
  // (sem edição manual ainda); string = edição do usuário (ou aditivo existente
  // carregado do banco), que vale até que os campos de geração mudem.
  const [aditivoEditando, setAditivoEditando] = useState<AditivoRow | null>(null)
  const [conteudoEditado, setConteudoEditado] = useState<string | null>(null)
  const [confirmDescartar, setConfirmDescartar] = useState(false)
  /** Id do aditivo com assinatura em andamento (desabilita o botão dele). */
  const [assinandoId, setAssinandoId] = useState<string | null>(null)

  // formulário
  const [contratoId, setContratoId] = useState('')
  const [tipo, setTipo] = useState('renovacao')
  const [novoPlanoId, setNovoPlanoId] = useState('')
  const [novaVigenciaMeses, setNovaVigenciaMeses] = useState('12')
  // Vigência do aditivo: inicial = data de criação do termo (hoje),
  // final = data de vigência (fim) do contrato vinculado — editável.
  const [dataVigenciaInicial, setDataVigenciaInicial] = useState(hojeIso())
  const [dataVigenciaFinal, setDataVigenciaFinal] = useState('')

  const carregar = useCallback(async () => {
    setLoading(true)
    const [aditivosRes, contratosRes, clientesRes, planosRes] = await Promise.all([
      supabase
        .from('contract_additives')
        .select('*, contratos(numero_contrato)')
        .order('created_at', { ascending: false }),
      supabase
        .from('contratos')
        .select('*, profiles(name)')
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, name, cpf_cnpj, address').eq('is_client', true),
      fetchPlanCatalog(false),
    ])
    setAditivos(aditivosRes.data || [])
    setContratos(contratosRes.data || [])
    setClientes(clientesRes.data || [])
    setPlanos(planosRes || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  const contrato = contratos.find((c) => c.id === contratoId) || null
  const planoAtual = planos.find((p) => p.id === contrato?.plan_id) || null
  const cliente = clientes.find((c) => c.id === contrato?.cliente_id) || null
  const planoNovo = planos.find((p) => p.id === novoPlanoId) || null
  const planoDoc = tipo === 'plano' ? planoNovo || planoAtual : planoAtual

  // Número do Termo Aditivo: sequencial POR CONTRATO (1, 2, 3…) = max(número)
  // entre os aditivos do mesmo contrato + 1; em edição, mantém o número atual.
  // Fora do diálogo (sem contrato selecionado) exibe o próximo do contrato em
  // edição ou do filtro ativo, para a variável {{numero_aditivo}}.
  const proximoNumeroAditivo = useMemo(() => {
    const escopoId = contratoId || (filtroContrato !== 'all' ? filtroContrato : '')
    if (!escopoId) return null
    const max = aditivos
      .filter((a) => a.contract_id === escopoId && a.id !== aditivoEditando?.id)
      .reduce((acc, a) => Math.max(acc, a.additive_number || 0), 0)
    return max + 1
  }, [aditivos, contratoId, filtroContrato, aditivoEditando])
  const numeroAditivoAtual = aditivoEditando?.additive_number ?? proximoNumeroAditivo

  // Vigência automática: ao criar (sem aditivo em edição) e sempre que o
  // contrato/tipo mudam, inicial = hoje (criação do termo) e final =
  // data de vigência (fim) do contrato vinculado — permanece editável.
  useEffect(() => {
    if (aditivoEditando) return
    setDataVigenciaInicial(hojeIso())
    if (contrato?.data_fim) setDataVigenciaFinal(contrato.data_fim)
    else setDataVigenciaFinal('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contratoId, tipo, aditivoEditando])

  // Dados do contrato/cliente disponíveis como variáveis do termo (mesmo mapa
  // do motor V6) — usados na geração e na substituição ao salvar/baixar.
  const dadosDoc = useMemo<ContractDocData>(
    () => ({
      numero_contrato: contrato?.numero_contrato || null,
      numero_aditivo: numeroAditivoAtual,
      cliente_nome: cliente?.name || null,
      cliente_cnpj: cliente?.cpf_cnpj || null,
      cliente_endereco: cliente?.address || null,
      cliente_representante: contrato?.cliente_representante_nome || null,
      cliente_representante_cpf: contrato?.cliente_representante_cpf || null,
      cliente_email_notificacao: contrato?.cliente_email_notificacao || null,
      valor_mensal:
        tipo === 'plano'
          ? (planMonthlyValue(planoNovo) ?? contrato?.valor_ciclo)
          : contrato?.valor_ciclo,
      data_inicio: dataVigenciaInicial,
      data_fim: dataVigenciaFinal || contrato?.data_fim,
      reajuste_date: contrato?.reajuste_date,
      plano: planoDoc,
      // Testemunhas do contrato (fallback no gerador: padrões da Speedwork)
      testemunha_contratante_nome: contrato?.testemunha_contratante_nome || null,
      testemunha_contratante_cpf: contrato?.testemunha_contratante_cpf || null,
      testemunha_contratante_email: contrato?.testemunha_contratante_email || null,
      testemunha_contratada_nome: contrato?.testemunha_contratada_nome || null,
      testemunha_contratada_cpf: contrato?.testemunha_contratada_cpf || null,
      testemunha_contratada_email: contrato?.testemunha_contratada_email || null,
    }),
    [
      contrato,
      tipo,
      cliente,
      planoNovo,
      planoDoc,
      dataVigenciaInicial,
      dataVigenciaFinal,
      numeroAditivoAtual,
    ],
  )

  const conteudo = useMemo(() => {
    if (!contrato) return ''
    const data: ContractDocData = dadosDoc
    // Termo aditivo standalone: só o TERMO — nada do contrato principal entra
    // na tela nem no documento gravado.
    let adicao = ''
    if (tipo === 'renovacao') {
      const fimNovo = addMeses(dataVigenciaInicial, parseInt(novaVigenciaMeses, 10) || 12)
      adicao = `As partes renovam, por ${novaVigenciaMeses} meses, o Contrato nº ${contrato.numero_contrato}, com vigência de ${DATA_BR(dataVigenciaInicial)} a ${DATA_BR(fimNovo)}, mantidas as demais cláusulas.`
    } else if (tipo === 'reajuste') {
      adicao = `Ficam reajustados em ${contrato.reajuste_index || planoDoc?.reajuste_index || 'IPCA'} os valores do Contrato nº ${contrato.numero_contrato} a partir de ${DATA_BR(dataVigenciaInicial)}, que passa a ser ${BRL(contrato.valor_ciclo)}.`
    } else if (tipo === 'outros') {
      adicao = `As partes alteram o Contrato nº ${contrato.numero_contrato} nas condições estabelecidas neste termo, permanecendo as demais cláusulas inalteradas.`
    } else {
      adicao = `A partir de ${DATA_BR(dataVigenciaInicial)}, o Contrato nº ${contrato.numero_contrato} passa a vigorar no ${planoNovo?.name || '[PLANO]'}, com limites de ${formatLimites(planoNovo)} e valor mensal de ${BRL(planMonthlyValue(planoNovo))}, permanecendo as demais cláusulas inalteradas.`
    }
    return gerarTermoAditivoHtml(data, tipo, adicao)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dadosDoc, contrato, tipo, novaVigenciaMeses])

  const handleSalvar = async () => {
    if (!contratoId) return toast({ title: 'Selecione o contrato', variant: 'destructive' })
    setSalvando(true)
    try {
      // Documento gravado: conteúdo INTEGRAL do TERMO — o editado pelo usuário
      // quando houver, senão o gerado pelo motor V6 — com as variáveis
      // substituídas pelos valores reais (inclusive {{numero_aditivo}}).
      const contentFinal = fillPlaceholders(conteudoEditado || conteudo, {
        ...dadosDoc,
        numero_aditivo: numeroAditivoAtual,
      })
      const payload = {
        contract_id: contratoId,
        title: `${TIPOS[tipo]} — ${contrato?.numero_contrato || 'contrato'}`,
        description: contentFinal.replace(/<[^>]*>/g, ' ').slice(0, 180),
        additive_type: tipo,
        content: contentFinal,
        start_date: dataVigenciaInicial,
        end_date: dataVigenciaFinal || null,
      }
      // Editar um aditivo existente ATUALIZA a linha (o conteúdo integral do
      // termo editado sobrescreve o gravado); sem edição, insere novo.
      const { error } = aditivoEditando
        ? await supabase
            .from('contract_additives')
            .update({ ...payload, status: aditivoEditando.status || 'Rascunho' })
            .eq('id', aditivoEditando.id)
        : await supabase.from('contract_additives').insert({ ...payload, status: 'Rascunho' })

      // Efeitos no contrato: só na CRIAÇÃO — ao editar um aditivo existente as
      // datas/plano do contrato já foram aplicados quando ele foi gerado.
      if (!aditivoEditando && tipo === 'renovacao' && dataVigenciaFinal) {
        await supabase
          .from('contratos')
          .update({ renewal_date: dataVigenciaFinal, data_fim: dataVigenciaFinal })
          .eq('id', contratoId)
      } else if (!aditivoEditando && tipo === 'reajuste') {
        await supabase
          .from('contratos')
          .update({ reajuste_date: addMeses(dataVigenciaInicial, 12) })
          .eq('id', contratoId)
      } else if (!aditivoEditando && tipo === 'plano' && novoPlanoId) {
        await supabase
          .from('contratos')
          .update({
            plan_id: novoPlanoId,
            valor_ciclo: planMonthlyValue(planoNovo) ?? null,
            reajuste_index: planoNovo?.reajuste_index || 'IPCA',
          })
          .eq('id', contratoId)
      }

      toast({ title: 'Aditivo salvo com sucesso!' })
      setDialogOpen(false)
      setContratoId('')
      setTipo('renovacao')
      setConteudoEditado(null)
      setAditivoEditando(null)
      await carregar()
    } catch (e) {
      console.error('Erro ao salvar aditivo:', e)
      toast({ title: 'Erro ao salvar o aditivo', variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  /** Abre o diálogo para editar um aditivo existente: conteúdo integral do
   * termo do banco voltando completo para o editor. */
  const abrirEdicao = (a: AditivoRow) => {
    setAditivoEditando(a)
    setConteudoEditado(a.content || '')
    setContratoId(a.contract_id || '')
    if (a.additive_type && TIPOS[a.additive_type]) setTipo(a.additive_type)
    setDataVigenciaInicial(a.start_date || hojeIso())
    setDataVigenciaFinal(
      a.end_date || contratos.find((c) => c.id === a.contract_id)?.data_fim || '',
    )
    setDialogOpen(true)
  }

  /** Fluxo "Solicitar assinatura" (mesmo padrão dos contratos): cria o
   *  documento na Autentique via edge function autenticada com JWT
   *  (só admin/master — a tela já bloqueia os demais papéis) e registra os
   *  signatários com status Pendente. */
  const solicitarAssinatura = async (a: AditivoRow) => {
    setAssinandoId(a.id)
    try {
      await criarDocumentoAutentique(a.contract_id, 'aditivo', a.content || '', a.id)
      toast({
        title: 'Assinatura solicitada!',
        description: 'Os signatários receberam o link da Autentique por e-mail.',
      })
      await carregar()
    } catch (e: any) {
      console.error('Erro ao solicitar assinatura do aditivo:', e)
      toast({
        title: 'Erro ao solicitar assinatura',
        description: e?.message || 'Tente novamente em instantes.',
        variant: 'destructive',
      })
    } finally {
      setAssinandoId(null)
    }
  }

  const downloadAditivo = async (titulo: string, content: string, nomeArquivo: string) => {
    try {
      const blob = await buildContractDocxBlob(titulo, content, false)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nomeArquivo
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('Erro ao gerar o .docx do aditivo:', e)
      toast({ title: 'Erro ao gerar o .docx', variant: 'destructive' })
    }
  }

  const listaFiltrada =
    filtroContrato === 'all' ? aditivos : aditivos.filter((a) => a.contract_id === filtroContrato)

  if (!podeEditar) {
    return (
      <div className="p-6 text-center text-muted-foreground">
        Acesso negado. Apenas Admin e Master podem gerenciar aditivos.
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Aditivos de Contrato</h1>
          <p className="text-muted-foreground">
            Renovação, reajuste e mudança de plano, gerados pelo mesmo motor de documentos V6.
          </p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-2" /> Novo Aditivo
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Aditivos Cadastrados</CardTitle>
          <Select value={filtroContrato} onValueChange={setFiltroContrato}>
            <SelectTrigger className="w-[280px]">
              <SelectValue placeholder="Filtrar por contrato" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os contratos</SelectItem>
              {contratos.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.numero_contrato} — {c.profiles?.name || 'sem cliente'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center p-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">Nº</TableHead>
                  <TableHead>Contrato</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Título</TableHead>
                  <TableHead>Vigência</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Documento</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listaFiltrada.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                      Nenhum aditivo encontrado.
                    </TableCell>
                  </TableRow>
                ) : (
                  listaFiltrada.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="text-center font-semibold">
                        {a.additive_number ?? '—'}
                      </TableCell>
                      <TableCell className="font-medium">
                        {a.contratos?.numero_contrato || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{TIPOS[a.additive_type || ''] || 'Outro'}</Badge>
                      </TableCell>
                      <TableCell className="max-w-xs truncate">{a.title || '—'}</TableCell>
                      <TableCell>
                        {a.start_date || a.end_date
                          ? `${DATA_BR(a.start_date)} – ${DATA_BR(a.end_date)}`
                          : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{a.status || 'Rascunho'}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {a.content && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                downloadAditivo(
                                  a.title || 'Aditivo',
                                  a.content as string,
                                  `aditivo-${(a.contratos?.numero_contrato || 'contrato').toLowerCase()}.docx`,
                                )
                              }
                            >
                              <Download className="w-4 h-4 mr-1" /> .docx
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={assinandoId === a.id || bloqueadoPorStatus(a.status)}
                              aria-label={`Solicitar assinatura do aditivo ${a.title || ''}`}
                              title="Solicitar assinatura (Autentique)"
                              onClick={() => solicitarAssinatura(a)}
                            >
                              {assinandoId === a.id ? (
                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current" />
                              ) : (
                                <PenLine className="w-4 h-4 mr-1" />
                              )}
                              Solicitar assinatura
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Editar aditivo ${a.title || ''}`}
                              onClick={() => abrirEdicao(a)}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && conteudoEditado) {
            setConfirmDescartar(true)
            return
          }
          if (!open) setAditivoEditando(null)
          setDialogOpen(open)
        }}
      >
        <DialogContent className="max-w-5xl max-h-[92vh] overflow-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              {aditivoEditando ? 'Editar Aditivo' : 'Novo Aditivo'}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Contrato *</Label>
              <Select value={contratoId} onValueChange={setContratoId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o contrato..." />
                </SelectTrigger>
                <SelectContent>
                  {contratos.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.numero_contrato} — {c.profiles?.name || 'sem cliente'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Tipo de aditivo *</Label>
              <Select value={tipo} onValueChange={setTipo}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TIPOS).map(([valor, rotulo]) => (
                    <SelectItem key={valor} value={valor}>
                      {rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="aditivo-vigencia-inicial">
                Vigência — inicial (criação do termo)
              </Label>
              <Input
                id="aditivo-vigencia-inicial"
                type="date"
                value={dataVigenciaInicial}
                onChange={(e) => setDataVigenciaInicial(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="aditivo-vigencia-final">Vigência — final (fim do contrato)</Label>
              <Input
                id="aditivo-vigencia-final"
                type="date"
                value={dataVigenciaFinal}
                onChange={(e) => setDataVigenciaFinal(e.target.value)}
              />
            </div>
            {tipo === 'renovacao' && (
              <div className="space-y-2">
                <Label>Nova vigência (meses)</Label>
                <Select value={novaVigenciaMeses} onValueChange={setNovaVigenciaMeses}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['6', '12', '24', '36'].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m} meses
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {tipo === 'plano' && (
              <div className="space-y-2 md:col-span-2">
                <Label>Novo plano *</Label>
                <Select value={novoPlanoId} onValueChange={setNovoPlanoId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o novo plano..." />
                  </SelectTrigger>
                  <SelectContent>
                    {planos
                      .filter((p) => p.id !== contrato?.plan_id)
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} — {BRL(planMonthlyValue(p))}/mês
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Documento: apenas o TERMO do aditivo — sem guias de anexos e sem
              o contrato principal. Barra de formatação e formato do modelo. */}
          {contrato && (
            <div className="grid gap-1">
              <Label>Termo do aditivo</Label>
              <TermoAditivoEditor
                value={conteudoEditado ?? conteudo}
                onChange={setConteudoEditado}
                aiContext={`Termo ${TIPOS[tipo]} do contrato ${contrato.numero_contrato || ''} da ${cliente?.name || 'cliente'}`}
              />
              <div className="mt-2 flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadAditivo(
                      numeroAditivoAtual ? `Termo Aditivo Nº ${numeroAditivoAtual}` : 'Aditivo',
                      conteudoEditado || conteudo,
                      `aditivo-${numeroAditivoAtual || ''}-${(contrato.numero_contrato || 'contrato').toLowerCase()}.docx`,
                    )
                  }
                >
                  <Download className="w-4 h-4 mr-1" /> Baixar .docx
                </Button>
                <span className="text-xs text-muted-foreground">
                  Apenas o termo do aditivo é gravado — o contrato principal não é alterado neste
                  documento.
                </span>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                if (conteudoEditado) setConfirmDescartar(true)
                else setDialogOpen(false)
              }}
            >
              Cancelar
            </Button>
            <Button disabled={salvando || !contratoId} onClick={handleSalvar}>
              Salvar Aditivo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancelar com edição pendente pede confirmação (perderia a formatação
          do termo digitada). */}
      <ConfirmDialog
        open={confirmDescartar}
        onOpenChange={setConfirmDescartar}
        title="Descartar alterações?"
        description="Há alterações não salvas no termo do aditivo. Ao cancelar, elas serão perdidas."
        confirmLabel="Descartar"
        destructive
        onConfirm={() => {
          setConfirmDescartar(false)
          setConteudoEditado(null)
          setAditivoEditando(null)
          setDialogOpen(false)
        }}
      />
    </div>
  )
}
