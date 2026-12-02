/**
 * ModeloContratoSeletor — list-box para escolher o modelo de contrato (tabela
 * contract_templates) na guia "Contratos e Aditivos". Ao escolher, busca o
 * corpo do modelo, os anexos (contract_annexes, Anexo 1 a 5) e os ADITIVOS
 * vigentes do contrato em edição (contract_additives, ordenados por
 * additive_number), e entrega o HTML já dividido em seções marcadas
 * (corpo + uma seção por anexo + uma por aditivo), para o editor por guias
 * abrir cada parte em guia própria, na ordem do documento:
 * corpo → anexos → aditivos.
 */
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase/client'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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

/** Status que contam como aditivo VIGENTE para montar o documento: assinado
 * (fechado, vale) ou em coleta de assinaturas (enviado). Rascunho/Cancelado
 * ficam de fora — comparação case-insensitive como no AddendumsV2. */
export function aditivoVigente(status: string | null | undefined): boolean {
  const s = (status || '').trim().toUpperCase()
  return s === 'ASSINADO' || s === 'ASSINATURAS'
}

export function ModeloContratoSeletor({
  temConteudo,
  contractId,
  onCarregar,
}: {
  temConteudo: boolean
  /** Contrato em edição: de onde vêm os aditivos vigentes (null = novo contrato, sem aditivos). */
  contractId: string | null
  onCarregar: (html: string) => void
}) {
  const [modelos, setModelos] = useState<Modelo[]>([])
  const [modeloId, setModeloId] = useState('')
  const [carregando, setCarregando] = useState(false)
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
    if (
      temConteudo &&
      !window.confirm('O contrato já tem conteúdo. Substituir pelo modelo escolhido?')
    ) {
      return
    }
    setModeloId(id)
    setCarregando(true)
    setErro('')
    const [tpl, anexos, aditivos] = await Promise.all([
      supabase.from('contract_templates').select('*').eq('id', id).single(),
      supabase.from('contract_annexes').select('*').eq('contract_id', id).order('annex_type'),
      contractId
        ? supabase
            .from('contract_additives')
            .select('id, contract_id, additive_number, title, description, content, status')
            .eq('contract_id', contractId)
            .order('additive_number', { ascending: true })
        : Promise.resolve({ data: [] as any[], error: null }),
    ])
    setCarregando(false)
    if (tpl.error || !tpl.data) {
      setErro('Não foi possível carregar o modelo selecionado.')
      return
    }
    const corpo = ((tpl.data as any).content as string) ?? ''
    // Corpo = seção "contrato"; cada anexo = uma seção própria (guia no editor);
    // depois, cada ADITIVO VIGENTE do contrato = uma seção própria, na ordem do
    // documento (corpo → anexos → aditivos).
    const secoes = [secaoMarcada('contrato', 'Contrato', contractTextoParaHtml(corpo))]
    ;((anexos.data ?? []) as any[]).forEach((a, i) => {
      const titulo = tituloAbaAnexo(i + 1)
      secoes.push(
        secaoMarcada(`anexo:${i + 1}`, titulo, contractTextoParaHtml((a.content as string) ?? '')),
      )
    })
    const vigentes = ((aditivos.data ?? []) as AditivoRow[]).filter((a) => aditivoVigente(a.status))
    if (vigentes.length === 0 && contractId) {
      const todos = ((aditivos.data ?? []) as AditivoRow[]).length
      if (todos > 0) {
        // Há aditivos, mas nenhum vigente (todos rascunho/cancelados): segue só
        // corpo + anexos, sem seção vazia.
      }
    }
    vigentes.forEach((a) => {
      const numero = a.additive_number ?? 0
      const descricao = (a.title || a.description || '').trim()
      const titulo = descricao ? `Aditivo ${numero} – ${descricao}` : `Aditivo ${numero}`
      secoes.push(secaoMarcada(`aditivo:${a.id}`, titulo, contractTextoParaHtml(a.content ?? '')))
    })
    onCarregar(secoes.join('\n'))
  }

  return (
    <div className="space-y-2 max-w-md">
      <Label htmlFor="modelo-contrato">Modelo de contrato</Label>
      <Select value={modeloId} onValueChange={handleSelect} disabled={carregando}>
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
    </div>
  )
}
