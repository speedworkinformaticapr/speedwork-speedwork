import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { ArrowLeft, FileDown, FileText, PenLine } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  CONTRACT_STATUS,
  CONTRACT_STATUS_LABEL,
  contractStatusBadgeClass,
} from '@/lib/contract-status'
import { contractTextoParaHtml, fillPlaceholders } from '@/lib/contract-docx'
import { CONTRATO_V6_CORPO } from '@/lib/contract-v6-corpo'
import { downloadContractCompletoDocx } from '@/lib/contract-docx-download'
import { montarConteudoEmSecoes } from '@/lib/contrato-completo'
import { contractConteudoParaHtml, imprimirContratoCompleto } from '@/lib/contract-print'
import {
  blocoAssinaturasHtml,
  carregarDadosDoContrato,
  carregarDocumentoCompletoHtml,
} from '@/lib/contrato-completo'
import { testemunhasDoDocumento } from '@/lib/contract-testemunhas'
import {
  ClienteSectionFields,
  FaturamentoSectionFields,
  ServicosSectionFields,
} from './components/ContratoGuiasFields'
import { SignatariosSectionFields } from './components/SignatariosSectionFields'
import type { SignatarioNovo } from './components/contrato-form-types'
import {
  fetchClienteDocInfo,
  fetchPlanLimits,
  montarContractDocData,
  type ClienteDocInfo,
} from '@/lib/contract-form-doc'
import { fetchSigners, saveSigners, type SignerRow } from '@/lib/contract-signers'
import { ContratoEditorGuias } from '@/components/contracts/ContratoEditorGuias'
import { ModeloContratoSeletor } from './components/ModeloContratoSeletor'
import { criarDocumentoAutentique, resumirErroIntegracao } from '@/services/autentique'
import { ETAPAS_INTEGRACAO, registrarLogIntegracao } from '@/lib/integration-logs'

export default function AdminContratoForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [clientes, setClientes] = useState<any[]>([])
  const [planoContas, setPlanoContas] = useState<any[]>([])
  const [slas, setSlas] = useState<any[]>([])

  const [form, setForm] = useState({
    cliente_id: '',
    conta_id: '',
    sla_id: '',
    tipo_contrato: 'assinatura',
    data_inicio: new Date().toISOString().split('T')[0],
    data_fim: '',
    duracao_ciclo: 'mensal',
    valor_ciclo: 0,
    desconto_adicional: 0,
    renovacao_automatica: true,
    cliente_representante_nome: '',
    cliente_representante_cpf: '',
    cliente_email_notificacao: '',
    observacoes: '',
    testemunha_contratante_nome: '',
    testemunha_contratante_cpf: '',
    testemunha_contratante_email: '',
    testemunha_contratada_nome: '',
    testemunha_contratada_cpf: '',
    testemunha_contratada_email: '',
  })
  // Conteúdo integral (corpo V6 + anexos) persistido em contratos.content.
  const [content, setContent] = useState('')
  const [contentEditada, setContentEditada] = useState(false)

  // Quick Add States
  const [newClientOpen, setNewClientOpen] = useState(false)
  const [newClientName, setNewClientName] = useState('')

  const [newContaOpen, setNewContaOpen] = useState(false)
  const [newConta, setNewConta] = useState({ nome: '', codigo_estrutural: '', natureza: 'receita' })

  const [newSlaOpen, setNewSlaOpen] = useState(false)
  const [newSlaName, setNewSlaName] = useState('')

  const [services, setServices] = useState<any[]>([])
  const [selectedServices, setSelectedServices] = useState<string[]>([])
  const [signatarios, setSignatarios] = useState<SignerRow[]>([])
  const [novoSig, setNovoSig] = useState<SignatarioNovo>({
    profile_id: '',
    role: 'Contratante',
    cpf: '',
  })
  // % Desconto Adicional: substitui o campo de valor na guia Faturamento.
  const [descontoPercentual, setDescontoPercentual] = useState(0)
  // id do contrato em edição — passa a valer também quando um contrato novo é
  // salvo na hora (guia Signatários), sem depender do parâmetro da rota.
  const [contractId, setContractId] = useState<string | null>(
    id && /^[0-9a-f-]{36}$/i.test(id) ? id : null,
  )
  // Valor do ciclo: soma automática dos serviços; vira manual quando o usuário digita.
  const [valorManual, setValorManual] = useState(false)
  const [coletando, setColetando] = useState(false)

  const [gerando, setGerando] = useState(false)
  // Estado do botão Salvar: 'salvando' durante a gravação; após sucesso o
  // botão fica desabilitado (e some da tela) até uma nova alteração.
  const [salvando, setSalvando] = useState(false)
  const [salvoNestaSessao, setSalvoNestaSessao] = useState(false)
  const [salvandoComSucesso, setSalvandoComSucesso] = useState(false)
  // Algo mudou no formulário/conteúdo desde o último salvamento com sucesso —
  // reabilita "Salvar Contrato" quando o contrato já foi salvo nesta sessão.
  const [alteradoPosSalvamento, setAlteradoPosSalvamento] = useState(false)
  // Estado do botão Coletar Assinaturas: fica desabilitado depois que o
  // contrato foi enviado à Autentique nesta sessão.
  const [assinaturasEnviadas, setAssinaturasEnviadas] = useState(false)
  // Modelo selecionado no seletor: habilita o botão "Gerar contrato V6" —
  // desabilitado até escolher um modelo, como a usuária pediu. Após gerar, o
  // botão fica desabilitado de novo (contratoGeradoNestaSessao) — e só
  // reabilita quando o usuário trocar de modelo no seletor.
  const [modeloSelecionadoId, setModeloSelecionadoId] = useState('')
  const [contratoGeradoNestaSessao, setContratoGeradoNestaSessao] = useState(false)
  const [clienteInfo, setClienteInfo] = useState<ClienteDocInfo | null>(null)

  useEffect(() => {
    supabase
      .from('plano_contas')
      .select('id, codigo_estrutural, nome')
      .order('codigo_estrutural')
      .then(({ data }) => setPlanoContas(data || []))
    supabase
      .from('profiles')
      .select('id, name, cpf_cnpj, address, email')
      .eq('is_client', true)
      .then(({ data }) => {
        const mapped = (data || []).map((p) => ({
          id: p.id,
          nome: p.name ?? '',
          cnpj: p.cpf_cnpj,
          endereco: p.address,
          email: p.email,
        }))
        setClientes(mapped)
      })
    supabase
      .from('sla_types')
      .select('id, name')
      .then(({ data }) => setSlas(data || []))
    supabase
      .from('services')
      .select('id, title, monthly_value, semiannual_value, annual_value, avulso_value')
      .order('title')
      .then(({ data }) => setServices(data || []))

    if (id) {
      const isUuidValid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
      if (isUuidValid) {
        supabase
          .from('contratos')
          .select('*')
          .eq('id', id)
          .single()
          .then(({ data }) => {
            if (!data) return
            const { desconto_adicional: _desconto, ...resto } = data
            setForm((prev) => ({ ...prev, ...resto }))
            setDescontoPercentual(Number(_desconto ?? 0))
            // Texto cru (gerador V6 com **negrito**) vira HTML formatado; HTML
            // já salvo pelo editor passa intacto.
            setContent(contractConteudoParaHtml(data.content || ''))
            // Valor salvo no banco prevalece sobre a soma automática dos serviços.
            if (data.valor_ciclo) setValorManual(true)
          })
        supabase
          .from('contract_services')
          .select('service_id')
          .eq('contract_id', id)
          .then(({ data }) => {
            if (data) setSelectedServices(data.map((d: any) => d.service_id))
          })
        fetchSigners(id).then(setSignatarios)
      }
    }
  }, [id])

  /** Busca os dados do cliente quando ele é selecionado (para o documento). */
  useEffect(() => {
    if (!form.cliente_id) {
      setClienteInfo(null)
      return
    }
    fetchClienteDocInfo(form.cliente_id).then(setClienteInfo)
  }, [form.cliente_id])

  /** Campo de preço do serviço conforme o ciclo escolhido. */
  const valorCampoPorCiclo = (svc: any, ciclo: string): number => {
    switch (ciclo) {
      case 'semestral':
        return Number(svc.semiannual_value ?? 0)
      case 'anual':
        return Number(svc.annual_value ?? 0)
      case 'avulso':
        return Number(svc.avulso_value ?? 0)
      default:
        return Number(svc.monthly_value ?? 0)
    }
  }
  // valorCampoPorCiclo também vive em ContratoGuiasFields.tsx (ServicosSectionFields)

  /** Total dos serviços selecionados para o ciclo escolhido (mostrado na tela). */
  const totalServicos = services
    .filter((s) => selectedServices.includes(s.id))
    .reduce((acc, s) => acc + valorCampoPorCiclo(s, form.duracao_ciclo), 0)

  // Valor do ciclo = soma dos serviços do ciclo − % de desconto adicional.
  // Gravado em valor_ciclo: as parcelas do financeiro já nascem com desconto.
  useEffect(() => {
    if (valorManual) return
    const valor = totalServicos * (1 - Math.min(Math.max(descontoPercentual, 0), 100) / 100)
    setForm((prev) => ({ ...prev, valor_ciclo: Math.round(valor * 100) / 100 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedServices, form.duracao_ciclo, services, descontoPercentual, valorManual])

  // Ao abrir um contrato salvo sem conteúdo persistido, gera o V6 na carga:
  // o editor já abre com o contrato formatado, sem precisar clicar em "Gerar".
  useEffect(() => {
    if (!id || content || gerando || !form.cliente_id) return
    let ativo = true
    gerarConteudoV6().then((texto) => {
      if (ativo && texto) {
        setContent(contractConteudoParaHtml(texto))
        setContentEditada(false)
      }
    })
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, content, form.cliente_id])

  /**
   * Gera o conteúdo V6 (18 cláusulas) com os valores do formulário em
   * **negrito**. Os ANEXOS e TERMOS ADITIVOS NÃO vêm daqui: chegam do BANCO
   * (contract_annexes do modelo + contract_additives vigentes) via
   * montarConteudoEmSecoes — o mesmo caminho do seletor de modelo, que é o que
   * exibe as guias corretas (Anexo 1..5, Termo Aditivo 1..N).
   */
  const gerarConteudoV6 = async (): Promise<string> => {
    if (!form.cliente_id) {
      toast({
        title: 'Erro',
        description: 'Selecione o cliente antes de gerar',
        variant: 'destructive',
      })
      return ''
    }
    setGerando(true)
    try {
      const cliente = clienteInfo || (await fetchClienteDocInfo(form.cliente_id))
      const plano = await fetchPlanLimits(selectedServices)
      const data = montarContractDocData({
        cliente,
        numeroContrato: (form as any).numero_contrato,
        representanteNome: form.cliente_representante_nome,
        representanteCpf: form.cliente_representante_cpf,
        emailNotificacao: form.cliente_email_notificacao,
        valorCiclo: form.valor_ciclo,
        duracaoCiclo: form.duracao_ciclo,
        dataInicio: form.data_inicio,
        dataFim: form.data_fim,
        testemunhaContratanteNome: form.testemunha_contratante_nome,
        testemunhaContratanteCpf: form.testemunha_contratante_cpf,
        testemunhaContratanteEmail: form.testemunha_contratante_email,
        testemunhaContratadaNome: form.testemunha_contratada_nome,
        testemunhaContratadaCpf: form.testemunha_contratada_cpf,
        testemunhaContratadaEmail: form.testemunha_contratada_email,
        plano,
      })
      // CORPO: SOMENTE as 18 cláusulas V6 (CONTRATO_V6_CORPO) com os valores do
      // formulário em negrito. NUNCA contratoV6TextoDoModelo aqui — ele embute
      // os Anexos I/II/III no texto, o que duplicava anexos e produzia o
      // "Anexo 1 (2)" nas guias. Os anexos vêm do BANCO (contract_annexes).
      const corpoTexto = fillPlaceholders(CONTRATO_V6_CORPO, data, true)
      const corpoHtml = contractTextoParaHtml(corpoTexto)
      // SEÇÕES IGUAIS ÀS DO SELETOR: corpo → anexos do modelo
      // (contract_annexes, rótulo real de annex_type, {{variáveis}} com os
      // valores do formulário — inclusive as 6 testemunha_*, fallback
      // Speedwork) → termos aditivos vigentes (contract_additives, "Termo
      // Aditivo N"). Sem contrato salvo: sem aditivos, mesmo comportamento.
      return await montarConteudoEmSecoes(
        corpoHtml,
        data,
        contractId,
        modeloSelecionadoId || undefined,
      )
    } finally {
      setGerando(false)
    }
  }

  const handleGerar = async () => {
    // Mesmo caminho do seletor de modelo: corpo gerado + anexos do BANCO
    // (contract_annexes) + aditivos vigentes (contract_additives), cada parte
    // em seção marcada — as guias saem idênticas às do seletor, na ordem do
    // documento, sem "Anexo 1 (2)".
    const secoes = await gerarConteudoV6()
    if (!secoes) return
    setContent(secoes)
    setContentEditada(true)
    // Após gerar, o botão volta a ficar desabilitado (a usuária pediu:
    // "desative o botão novamente"); trocar de modelo reabilita.
    setContratoGeradoNestaSessao(true)
    toast({
      title: 'Contrato V6 gerado',
      description:
        'Corpo, anexos e termos aditivos carregados nas guias, com os valores preenchidos.',
    })
  }

  /** Salva mantendo o status atual (CRIADO quando o contrato é novo). */
  const handleSalvarAtual = async () => {
    // Conteúdo existente (carregado do banco ou editado) prevalece; só gera
    // quando o contrato ainda não tem documento. Sempre gravado como HTML.
    const texto =
      contentEditada || content ? content : contractConteudoParaHtml(await gerarConteudoV6())
    if (!texto) return
    setContent(texto)
    setContentEditada(true)
    await handleSave(undefined, texto)
  }

  /** Contrato COMPLETO em HTML: corpo + anexos do modelo (contract_annexes) +
   * termos aditivos vigentes (contract_additives), cada parte em PÁGINA
   * PRÓPRIA (.secao-pagina), com as {{variáveis}} substituídas pelos valores do
   * contrato selecionado (incluindo as 6 testemunha_*, fallback Speedwork).
   * Sem contrato salvo, devolve só o corpo gerado. */
  const montarHtmlCompleto = async (corpoHtml: string): Promise<string> => {
    if (!contractId) return corpoHtml
    const dados = await carregarDadosDoContrato(contractId)
    const corpo = dados ? fillPlaceholders(corpoHtml, dados) : corpoHtml
    return (await carregarDocumentoCompletoHtml(corpo, contractId)).html
  }

  /** Testemunhas do formulário (com fallback para as padrão da Speedwork). */
  const testemunhasForm = () =>
    testemunhasDoDocumento(
      {
        nome: form.testemunha_contratante_nome,
        cpf: form.testemunha_contratante_cpf,
        email: form.testemunha_contratante_email,
      },
      {
        nome: form.testemunha_contratada_nome,
        cpf: form.testemunha_contratada_cpf,
        email: form.testemunha_contratada_email,
      },
    )

  const handleDownloadDocx = async () => {
    const texto =
      contentEditada || content ? content : contractConteudoParaHtml(await gerarConteudoV6())
    if (!texto) return
    const numero = (form as any).numero_contrato || `CTR-${Date.now()}`
    await downloadContractCompletoDocx(
      `Contrato ${numero}`,
      await montarHtmlCompleto(texto),
      `${numero.replace(/[^\w-]/g, '')}-contrato.docx`,
      testemunhasForm(),
    )
  }

  const handleImprimir = async () => {
    if (!content) {
      toast({ title: 'Gere o contrato antes de imprimir', variant: 'destructive' })
      return
    }
    const numero = (form as any).numero_contrato || 'contrato'
    await imprimirContratoCompleto(
      `Contrato ${numero}`,
      await montarHtmlCompleto(content),
      blocoAssinaturasHtml({
        contratante: clienteInfo?.nome,
        contratanteCpf: clienteInfo?.cnpj,
        testemunhaContratante: testemunhasForm()[0],
        testemunhaContratada: testemunhasForm()[1],
      }),
    )
  }

  /** Grava contract_services e contract_signers do formulário (tabela REAL contract_signers). */
  const sincronizarServicosESignatarios = async (cid: string) => {
    await supabase.from('contract_services').delete().eq('contract_id', cid)
    if (selectedServices.length > 0) {
      await supabase.from('contract_services').insert(
        selectedServices.map((serviceId) => ({
          contract_id: cid,
          service_id: serviceId,
        })),
      )
    }
    await saveSigners(
      cid,
      signatarios.map((s) => ({ profile_id: s.profile_id, role: s.role })),
    )
  }

  /**
   * Persiste o contrato e devolve o id. Contrato novo nasce com status CRIADO
   * (etapa 1 do fluxo, CONTRACT_STATUS); em edição mantém o status gravado,
   * salvo quando um status explícito é passado.
   */
  const persistContrato = async (
    statusParam?: string,
    conteudoFinal?: string,
  ): Promise<string | null> => {
    if (!form.cliente_id) {
      toast({ title: 'Erro', description: 'Cliente obrigatório', variant: 'destructive' })
      return null
    }

    let responsavel_id = user?.id
    if (user?.id) {
      const { data: usuario } = await supabase
        .from('usuarios')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle()
      if (usuario?.id) {
        responsavel_id = usuario.id
      }
    }

    const numeroContrato = (form as any).numero_contrato || `CTR-${Date.now()}`
    const statusFinal =
      statusParam ||
      (contractId && (form as any).status ? (form as any).status : CONTRACT_STATUS.CRIADO)
    const payload: any = {
      ...form,
      desconto_adicional: Math.min(Math.max(descontoPercentual, 0), 100),
      status: statusFinal,
      user_id: user?.id,
      responsavel_id,
      numero_contrato: numeroContrato,
      data_proxima_cobranca: (form as any).data_proxima_cobranca || form.data_inicio,
    }
    if (conteudoFinal) payload.content = conteudoFinal
    if (!payload.conta_id) payload.conta_id = null
    if (!payload.sla_id) payload.sla_id = null
    if (!payload.data_fim) payload.data_fim = null
    if (!payload.cliente_representante_nome) payload.cliente_representante_nome = null
    if (!payload.cliente_representante_cpf) payload.cliente_representante_cpf = null
    if (!payload.cliente_email_notificacao) payload.cliente_email_notificacao = null
    // Testemunhas: texto vazio vira NULL nos 6 campos (padrão dos demais campos de texto).
    for (const campo of [
      'testemunha_contratante_nome',
      'testemunha_contratante_cpf',
      'testemunha_contratante_email',
      'testemunha_contratada_nome',
      'testemunha_contratada_cpf',
      'testemunha_contratada_email',
    ]) {
      if (!payload[campo]) payload[campo] = null
    }

    if (contractId) {
      const { error } = await supabase.from('contratos').update(payload).eq('id', contractId)
      if (error) {
        toast({
          title: 'Erro ao salvar contrato',
          description: error.message,
          variant: 'destructive',
        })
        return null
      }
      await sincronizarServicosESignatarios(contractId)
      return contractId
    }

    const { data: newContract, error } = await supabase
      .from('contratos')
      .insert([payload])
      .select('id')
      .single()
    if (error || !newContract) {
      toast({
        title: 'Erro ao salvar contrato',
        description: error?.message,
        variant: 'destructive',
      })
      return null
    }
    const novoId = newContract.id
    setContractId(novoId)
    await sincronizarServicosESignatarios(novoId)
    return novoId
  }

  const handleSave = async (statusParam?: string, conteudoFinal?: string) => {
    setSalvando(true)
    try {
      const salvoId = await persistContrato(statusParam, conteudoFinal)
      if (!salvoId) return
      // Após salvar no banco o botão fica INATIVO (a usuária pediu); em
      // contrato novo a tela sai para a listagem — sem risco de estado velho.
      setSalvoNestaSessao(true)
      setSalvandoComSucesso(true)
      setAlteradoPosSalvamento(false)
      toast({ title: 'Contrato salvo com sucesso' })
      navigate('/admin/commercial/contratos')
    } finally {
      setSalvando(false)
    }
  }

  /** Etapa 2 do fluxo: envia o contrato para assinatura na Autentique. */
  const handleColetarAssinaturas = async () => {
    setColetando(true)
    const flowType = 'contrato_assinaturas' as const
    // Grava a etapa (sucesso/falha) em integration_logs — o log falha em
    // silêncio, nunca quebra o fluxo principal.
    const logEtapa = async (
      step: string,
      status: 'sucesso' | 'falha',
      cid: string | null,
      errorMessage?: string | null,
    ) => registrarLogIntegracao({ contractId: cid, flowType, step, status, errorMessage })
    // Controla até onde o fluxo chegou: evita log duplicado de resultado na falha.
    let chamadaOk = false
    let salvoId: string | null = null
    try {
      // Etapa 1: montagem do documento (gera o V6 quando ainda não há conteúdo).
      let texto = ''
      try {
        texto =
          contentEditada || content ? content : contractConteudoParaHtml(await gerarConteudoV6())
      } catch (e) {
        await logEtapa(
          ETAPAS_INTEGRACAO.montagemDocumento,
          'falha',
          contractId,
          resumirErroIntegracao(e),
        )
        throw e
      }
      if (!texto) {
        await logEtapa(
          ETAPAS_INTEGRACAO.montagemDocumento,
          'falha',
          contractId,
          'Conteúdo do contrato vazio',
        )
        throw new Error('Gere o contrato antes de coletar assinaturas')
      }
      await logEtapa(ETAPAS_INTEGRACAO.montagemDocumento, 'sucesso', contractId)

      // Etapa 2: persistência do contrato e dos signatários (status CRIADO).
      salvoId = await persistContrato(CONTRACT_STATUS.CRIADO, texto)
      if (!salvoId) {
        await logEtapa(
          ETAPAS_INTEGRACAO.gravacaoSignatarios,
          'falha',
          contractId,
          'Falha ao salvar contrato/signatários',
        )
        throw new Error('Falha ao salvar o contrato antes do envio')
      }
      await logEtapa(ETAPAS_INTEGRACAO.gravacaoSignatarios, 'sucesso', salvoId)

      // Etapa 3: chamada à Autentique (a edge monta o documento a partir do
      // contract_id — o payload NÃO leva o content gigante).
      let resultado: Awaited<ReturnType<typeof criarDocumentoAutentique>>
      try {
        resultado = await criarDocumentoAutentique(salvoId, 'contrato')
      } catch (e) {
        await logEtapa(
          ETAPAS_INTEGRACAO.chamadaAutentique,
          'falha',
          salvoId,
          resumirErroIntegracao(e),
        )
        throw e
      }
      await logEtapa(ETAPAS_INTEGRACAO.chamadaAutentique, 'sucesso', salvoId)
      chamadaOk = true

      // Etapa 4: resultado da integração (documento criado e amarrado).
      await logEtapa(
        ETAPAS_INTEGRACAO.resultadoIntegracao,
        'sucesso',
        salvoId,
        `Documento ${resultado.name} (public_id ${resultado.public_id}) criado na Autentique`,
      )

      // Etapa 5: e-mails — enviados server-side pela edge (send-email); o
      // resultado real vem na resposta (emails_falha).
      const falhaEmails = resultado.emails_falha ?? 0
      await logEtapa(
        ETAPAS_INTEGRACAO.envioEmails,
        falhaEmails > 0 ? 'falha' : 'sucesso',
        salvoId,
        falhaEmails > 0 ? `${falhaEmails} e-mail(s) de assinatura não enviado(s)` : null,
      )

      // Integração com a Autentique concluída: o botão fica desabilitado e
      // PERMANECE desabilitado (a tela sai para a listagem).
      setAssinaturasEnviadas(true)
      toast({
        title: 'Coleta de assinaturas iniciada',
        description: 'Os signatários receberão o e-mail com o link de assinatura da Autentique.',
      })
      navigate('/admin/commercial/contratos')
    } catch (e) {
      // Falha: resultado_integracao em falha SOMENTE quando o documento já
      // tinha sido criado (depois da chamada ok) — as etapas anteriores já
      // gravaram o próprio log de falha.
      const msg = resumirErroIntegracao(e)
      if (chamadaOk) {
        await logEtapa(ETAPAS_INTEGRACAO.resultadoIntegracao, 'falha', salvoId, msg)
      }
      toast({
        title: 'Erro ao coletar assinaturas',
        description: msg || 'Tente novamente',
        variant: 'destructive',
      })
    } finally {
      setColetando(false)
    }
  }

  const handleQuickAddClient = async () => {
    if (!newClientName) return
    const { data } = await supabase
      .from('profiles')
      .insert([{ name: newClientName, is_client: true }])
      .select()
      .single()
    if (data) {
      setClientes([
        ...clientes,
        {
          id: data.id,
          nome: data.name,
          cnpj: data.cpf_cnpj,
          endereco: data.address,
          email: data.email,
        },
      ])
      setForm({ ...form, cliente_id: data.id })
      setNewClientOpen(false)
      setNewClientName('')
      toast({ title: 'Cliente adicionado' })
    }
  }

  const handleQuickAddConta = async () => {
    if (!newConta.nome || !newConta.codigo_estrutural) return
    const { data } = await supabase
      .from('plano_contas')
      .insert([{ ...newConta, is_active: true }])
      .select()
      .single()
    if (data) {
      setPlanoContas([...planoContas, data])
      setForm({ ...form, conta_id: data.id })
      setNewContaOpen(false)
      setNewConta({ nome: '', codigo_estrutural: '', natureza: 'receita' })
      toast({ title: 'Conta financeira adicionada' })
    }
  }

  const handleQuickAddSla = async () => {
    if (!newSlaName) return
    const { data } = await supabase
      .from('sla_types')
      .insert([{ name: newSlaName }])
      .select()
      .single()
    if (data) {
      setSlas([...slas, data])
      setForm({ ...form, sla_id: data.id })
      setNewSlaOpen(false)
      setNewSlaName('')
      toast({ title: 'SLA adicionado' })
    }
  }

  const addSignatario = async () => {
    if (!novoSig.profile_id) return
    if (signatarios.some((s) => s.profile_id === novoSig.profile_id)) {
      toast({ title: 'Signatário já adicionado', variant: 'destructive' })
      return
    }
    const novaLista: SignerRow[] = [
      ...signatarios,
      {
        id: `novo-${signatarios.length}`,
        profile_id: novoSig.profile_id,
        role: novoSig.role,
        order_index: signatarios.length,
        status: 'Pendente',
        profiles: null,
      },
    ]
    setSignatarios(novaLista)
    setNovoSig({ profile_id: '', role: 'Contratante', cpf: '' })
    // Contrato novo: salva na hora (status CRIADO) para persistir o signatário.
    if (!contractId) {
      const salvoId = await persistContrato(CONTRACT_STATUS.CRIADO)
      if (salvoId) {
        toast({
          title: 'Contrato criado (status CRIADO) e signatário salvo',
          description: 'Continue preenchendo o contrato e salve ao final.',
        })
      }
      return
    }
    await saveSigners(
      contractId,
      novaLista.map((s) => ({ profile_id: s.profile_id, role: s.role })),
    )
  }

  const removeSignatario = async (pid: string) => {
    const novaLista = signatarios.filter((s) => s.profile_id !== pid)
    setSignatarios(novaLista)
    if (contractId) {
      await saveSigners(
        contractId,
        novaLista.map((s) => ({ profile_id: s.profile_id, role: s.role })),
      )
    }
  }

  /** patch genérico do formulário, compartilhado pelas seções extraídas. Qualquer
   * alteração marca "há mudança não salva", reabilitando o botão Salvar após
   * um salvamento com sucesso. */
  const updateForm = (patch: Record<string, unknown>) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setAlteradoPosSalvamento(true)
  }

  const statusAtual = ((form as any).status as string | undefined) || null
  // Botão Coletar Assinaturas: contrato com signatários, ainda não enviado
  // (CRIADO) ou em status legado anterior ao fluxo.
  const podeColetar =
    signatarios.length > 0 &&
    !!form.cliente_id &&
    (!statusAtual ||
      statusAtual === CONTRACT_STATUS.CRIADO ||
      statusAtual === 'rascunho' ||
      statusAtual === 'ativo')

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 space-y-6">
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" onClick={() => navigate(-1)}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
        </Button>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{contractId ? 'Editar Contrato' : 'Novo Contrato'}</h1>
          {statusAtual && (
            <Badge className={contractStatusBadgeClass(statusAtual)}>
              {CONTRACT_STATUS_LABEL[statusAtual] || statusAtual}
            </Badge>
          )}
        </div>
      </div>

      <Tabs defaultValue="cliente" className="w-full">
        <TabsList className="grid w-full grid-cols-4 mb-6">
          <TabsTrigger value="cliente">Cliente e Signatários</TabsTrigger>
          <TabsTrigger value="servicos">Serviços</TabsTrigger>
          <TabsTrigger value="faturamento">Faturamento</TabsTrigger>
          <TabsTrigger value="contrato">Contratos e Aditivos</TabsTrigger>
        </TabsList>

        {/* GUIA ÚNICA: dados do cliente + signatários no mesmo lugar (pedido da
            usuária — as antigas guias "Cliente" e "Signatários" viraram uma só). */}
        <TabsContent value="cliente" className="space-y-6 bg-card p-6 border rounded-xl">
          <ClienteSectionFields
            form={form}
            update={updateForm}
            clientes={clientes}
            onAddCliente={() => setNewClientOpen(true)}
          />
          <div className="border-t pt-6 space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Signatários ({signatarios.length})
            </h3>
            <SignatariosSectionFields
              clientes={clientes}
              novoSig={novoSig}
              setNovoSig={setNovoSig}
              signatarios={signatarios}
              addSignatario={addSignatario}
              removeSignatario={removeSignatario}
              update={updateForm}
              form={form}
            />
          </div>
        </TabsContent>

        <TabsContent value="faturamento" className="space-y-6 bg-card p-6 border rounded-xl">
          <FaturamentoSectionFields
            form={form}
            update={updateForm}
            totalServicos={totalServicos}
            descontoPercentual={descontoPercentual}
            setDescontoPercentual={setDescontoPercentual}
            setValorManual={setValorManual}
            planoContas={planoContas}
            onAddConta={() => setNewContaOpen(true)}
          />
        </TabsContent>

        <TabsContent value="servicos" className="space-y-4 bg-card p-6 border rounded-xl">
          <ServicosSectionFields
            form={form}
            services={services}
            selectedServices={selectedServices}
            setSelectedServices={setSelectedServices}
            setValorManual={setValorManual}
            totalServicos={totalServicos}
          />
        </TabsContent>

        <TabsContent value="contrato" className="space-y-4 bg-card p-4 md:p-6 border rounded-xl">
          <ModeloContratoSeletor
            temConteudo={!!content.trim()}
            contractId={contractId}
            disabled={gerando}
            onModeloSelecionado={(mid) => {
              // Modelo escolhido no seletor: habilita "Gerar contrato V6" — e,
              // se o usuário trocar para OUTRO modelo, o botão reabilita.
              setModeloSelecionadoId(mid)
              setContratoGeradoNestaSessao(false)
            }}
            onCarregar={(html) => {
              // Já vem em seções marcadas (corpo + um anexo por guia): aplica direto.
              setContent(html)
              setContentEditada(true)
              setAlteradoPosSalvamento(true)
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {/* Gerar contrato V6: desabilitado até selecionar o modelo no
                seletor; durante a geração também fica desabilitado, e DEPOIS de
                gerar permanece desabilitado — só reabilita quando o usuário
                trocar de modelo (ou escolher outro). */}
            <Button
              type="button"
              onClick={handleGerar}
              disabled={gerando || !modeloSelecionadoId || contratoGeradoNestaSessao}
            >
              <FileText className="w-4 h-4 mr-2" />
              {gerando ? 'Gerando…' : 'Gerar contrato V6'}
            </Button>
            <Button type="button" variant="outline" onClick={handleDownloadDocx} disabled={gerando}>
              <FileDown className="w-4 h-4 mr-2" /> Baixar .docx
            </Button>
            <Button type="button" variant="outline" onClick={handleImprimir} disabled={!content}>
              Imprimir / PDF
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            "Gerar contrato V6" monta o corpo (18 cláusulas) + os anexos e termos aditivos do modelo
            SGC4WEB - V6 (do banco: contract_annexes e contract_additives) com os valores do
            formulário — cada parte em sua guia. Ajuste manualmente pelo editor (negrito, itálico,
            listas) antes de salvar.
          </p>
          {assinaturasEnviadas && (
            <p className="text-xs text-muted-foreground">Coleta de assinaturas já enviada.</p>
          )}
          {/* GUIAS COMO NO EDITAR MODELO: 1ª aba o corpo do contrato, depois uma
              aba por anexo (splitContractSections do conteúdo integral). ROLAGEM
              SÓ NO TEXTO: quem rola é a área do contrato (maxHeight no editor). A
              barra de botões é sticky no topo do editor e não é escondida pela
              rolagem; o restante da página permanece visível. */}
          <ContratoEditorGuias
            content={content}
            contractId={contractId}
            setContent={(v) => {
              setContent(v)
              setContentEditada(true)
              setAlteradoPosSalvamento(true)
            }}
          />
        </TabsContent>
      </Tabs>

      <div className="flex justify-end gap-4 mt-8">
        <Button variant="outline" onClick={() => navigate(-1)}>
          Cancelar
        </Button>
        {/* Coletar Assinaturas: ativo até executar a integração com a
            Autentique — desabilitado durante o envio e PERMANECE desabilitado
            após o envio (o contrato sai daqui para a fila de assinaturas;
            reabrir o contrato em novo status reabilita o fluxo). */}
        {podeColetar && (
          <Button
            onClick={handleColetarAssinaturas}
            disabled={coletando || gerando || assinaturasEnviadas}
          >
            <PenLine className="w-4 h-4 mr-2" />
            {coletando ? 'Enviando…' : 'Coletar Assinaturas'}
          </Button>
        )}
        {/* Salvar Contrato: habilitado enquanto houver alteração não salva —
            desabilita ao clicar (durante o salvamento), volta a habilitar se
            o salvamento falhar ou se algo for alterado de novo; some da tela
            após salvar com sucesso (a página sai para a listagem). */}
        {salvandoComSucesso && !alteradoPosSalvamento ? null : (
          <Button
            variant="secondary"
            onClick={handleSalvarAtual}
            disabled={gerando || salvando || (salvoNestaSessao && !alteradoPosSalvamento)}
          >
            {salvando ? 'Salvando…' : 'Salvar Contrato'}
          </Button>
        )}
      </div>

      {/* Quick Add Modals */}
      <Dialog open={newClientOpen} onOpenChange={setNewClientOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Cliente</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Nome</Label>
            <Input value={newClientName} onChange={(e) => setNewClientName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewClientOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleQuickAddClient}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newContaOpen} onOpenChange={setNewContaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova Conta Financeira</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Código Estrutural</Label>
              <Input
                placeholder="Ex: 1.01.01"
                value={newConta.codigo_estrutural}
                onChange={(e) => setNewConta({ ...newConta, codigo_estrutural: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Nome da Conta</Label>
              <Input
                placeholder="Ex: Receitas Diversas"
                value={newConta.nome}
                onChange={(e) => setNewConta({ ...newConta, nome: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewContaOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleQuickAddConta}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newSlaOpen} onOpenChange={setNewSlaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo SLA</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Nome do SLA</Label>
            <Input value={newSlaName} onChange={(e) => setNewSlaName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSlaOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleQuickAddSla}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
