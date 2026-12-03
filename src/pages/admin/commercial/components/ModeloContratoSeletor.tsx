/**
 * ModeloContratoSeletor — list-box para escolher o modelo de contrato (tabela
 * contract_templates) na guia "Contratos e Aditivos". Ao escolher, busca o
 * corpo do modelo, os anexos (contract_annexes, Anexo 1 a 5) e os ADITIVOS
 * vigentes do contrato em edição (contract_additives, ordenados por
 * additive_number), e entrega o HTML já dividido em seções marcadas
 * (corpo + uma seção por anexo + uma por aditivo), para o editor por guias
 * abrir cada parte em guia própria, na ordem do documento:
 * corpo → anexos → aditivos. Os anexos vêm do BANCO (contract_annexes) com o
 * rótulo real (annex_type) e já preenchidos com os valores das variáveis do
 * contrato em edição (fillPlaceholders) — sem contrato, os {{placeholders}}
 * seguem visíveis.
 */
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase/client'
import { Label } from '@/components/ui/label'
import { fillPlaceholders, type ContractDocData } from '@/lib/contract-docx'
import { carregarDadosDoContrato } from '@/lib/contrato-completo'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { contractTextoParaHtml } from '@/lib/contract-docx'
import { secaoMarcada, tituloAbaAnexo } from '@/lib/contract-annex-sections'

type Modelo = { id: string; name: string }

type AditivoRow = {
  id: string
  contract_id: string
  additive_number: number | null
  title: string | null
  description: string | null
  content: string | null
  status: string | null
}

/** Status que contam como aditivo VIGENTE para montar o documento: RASCUNHO
 * (em elaboração), ASSINATURAS (em coleta) e ASSINADO (fechado, vale). Só
 * CANCELADO fica de fora — comparação case-insensitive como no AddendumsV2. */
export function aditivoVigente(status: string | null | undefined): boolean {
  const s = (status || '').trim().toUpperCase()
  return s === 'ASSINADO' || s === 'ASSINATURAS' || s === 'RASCUNHO'
}

export function ModeloContratoSeletor({
  temConteudo,
  contractId,
  onCarregar,
  onModeloSelecionado,
  disabled,
}: {
  temConteudo: boolean
  /** Contrato em edição: de onde vêm os aditivos vigentes (null = novo contrato, sem aditivos). */
  contractId: string | null
  onCarregar: (html: string) => void
  /** Bloqueia o seletor enquanto outra operação roda (ex.: geração do contrato). */
  disabled?: boolean
  /** Avisa ao formulário qual modelo foi escolhido — habilita o botão
   * "Gerar contrato V6" (desabilitado até selecionar um modelo). */
  onModeloSelecionado?: (modeloId: string) => void
}) {
  const [modelos, setModelos] = useState<Modelo[]>([])
  const [modeloId, setModeloId] = useState('')
  const [carregando, setCarregando] = useState(false)
  // Modelo escolhido com contrato já preenchido: fica aguardando a confirmação
  // do diálogo da plataforma (AlertDialog) antes de substituir o conteúdo.
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    supabase
      .from('contract_templates')
      .select('*')
      .then(({ data, error }) => {
        if (error) {
          setErro('Não foi possível carregar os modelos.')
          return
        }
        const linhas = (data ?? []) as any[]
        setModelos(linhas.map((t) => ({ id: t.id, name: t.name ?? t.id })))
      })
  }, [])

  async function handleSelect(id: string) {
    // Contrato já preenchido: pergunta no DIÁLOGO da plataforma (AlertDialog)
    // antes de substituir — nada de window.confirm nativo.
    if (temConteudo) {
      setPendingId(id)
      return
    }
    carregarModelo(id)
  }

  /** Carrega corpo + anexos + aditivos do modelo escolhido e entrega em seções. */
  async function carregarModelo(id: string) {
    setModeloId(id)
    onModeloSelecionado?.(id)
    setCarregando(true)
    setErro('')
    const [tpl, anexos, aditivos, dados] = await Promise.all([
      supabase.from('contract_templates').select('*').eq('id', id).single(),
      // Ordem de version = Anexo 1 a 5 do modelo (annex_type é o RÓTULO real).
      supabase
        .from('contract_annexes')
        .select('annex_type, version, content')
        .eq('contract_id', id)
        .order('version'),
      contractId
        ? supabase
            .from('contract_additives')
            .select('id, contract_id, additive_number, title, description, content, status')
            .eq('contract_id', contractId)
            .order('additive_number', { ascending: true })
        : Promise.resolve({ data: [] as any[], error: null }),
      // Dados do contrato em edição: sem eles (contrato novo), os anexos do
      // modelo ficam CRUS, com os {{placeholders}} visíveis.
      carregarDadosDoContrato(contractId),
    ])
    setCarregando(false)
    if (tpl.error || !tpl.data) {
      setErro('Não foi possível carregar o modelo selecionado.')
      return
    }
    const corpo = ((tpl.data as any).content as string) ?? ''
    // Corpo = seção "contrato"; cada anexo = uma seção própria (guia no editor,
    // RÓTULO = annex_type real de contract_annexes); depois, cada ADITIVO
    // VIGENTE do contrato = uma seção própria, na ordem do documento
    // (corpo → anexos → aditivos) — sem rótulo duplicado.
    const secoes = [secaoMarcada('contrato', 'Contrato', contractTextoParaHtml(corpo))]
    ;((anexos.data ?? []) as any[]).forEach((a, i) => {
      const rotulo = ((a.annex_type as string) || tituloAbaAnexo(i + 1)).trim()
      const html = contractTextoParaHtml(
        dados
          ? fillPlaceholders((a.content as string) ?? '', dados)
          : ((a.content as string) ?? ''),
      )
      secoes.push(secaoMarcada(`anexo:${i + 1}`, rotulo, html))
    })
    const vigentes = ((aditivos.data ?? []) as AditivoRow[]).filter((a) => aditivoVigente(a.status))
    vigentes.forEach((a) => {
      const numero = a.additive_number
      // Rótulo da guia = "Termo Aditivo N" pelo additive_number (sem duplicar o
      // "Termo"/"Anexo" que porventura venha no title do banco).
      const titulo = numero != null ? `Termo Aditivo ${numero}` : 'Termo Aditivo'
      secoes.push(secaoMarcada(`aditivo:${a.id}`, titulo, contractTextoParaHtml(a.content ?? '')))
    })
    onCarregar(secoes.join('\n'))
  }

  return (
    <div className="space-y-2 max-w-md">
      <Label htmlFor="modelo-contrato">Modelo de contrato</Label>
      <Select value={modeloId} onValueChange={handleSelect} disabled={carregando || disabled}>
        <SelectTrigger id="modelo-contrato" className="flex-1">
          <SelectValue placeholder="Selecione o modelo" />
        </SelectTrigger>
        <SelectContent>
          {modelos.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {carregando && <p className="text-xs text-muted-foreground">Carregando modelo…</p>}
      {erro && (
        <p role="alert" className="text-xs text-red-600">
          {erro}
        </p>
      )}

      {/* Confirmação de substituição no padrão da plataforma (sem window.confirm). */}
      <AlertDialog
        open={pendingId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Substituir o conteúdo atual?</AlertDialogTitle>
            <AlertDialogDescription>
              O contrato já tem conteúdo. Ao carregar o modelo selecionado, o conteúdo atual será
              substituído pelo corpo, anexos e termos aditivos do modelo. Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingId(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const alvo = pendingId
                setPendingId(null)
                if (alvo) carregarModelo(alvo)
              }}
            >
              Substituir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
