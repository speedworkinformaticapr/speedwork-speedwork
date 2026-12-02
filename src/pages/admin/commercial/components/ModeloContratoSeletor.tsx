/**
 * ModeloContratoSeletor — list-box para escolher o modelo de contrato (tabela
 * contract_templates) na guia "Contratos e Aditivos". Ao escolher, busca o
 * corpo do modelo e os anexos (contract_annexes, Anexo 1 a 5) e entrega o HTML
 * já dividido em seções marcadas (corpo + uma seção por anexo), para o editor
 * por guias abrir cada anexo em guia própria ao lado do corpo.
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

export function ModeloContratoSeletor({
  temConteudo,
  onCarregar,
}: {
  temConteudo: boolean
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
    const [tpl, anexos] = await Promise.all([
      supabase.from('contract_templates').select('*').eq('id', id).single(),
      supabase.from('contract_annexes').select('*').eq('contract_id', id).order('annex_type'),
    ])
    setCarregando(false)
    if (tpl.error || !tpl.data) {
      setErro('Não foi possível carregar o modelo selecionado.')
      return
    }
    const corpo = ((tpl.data as any).content as string) ?? ''
    // Corpo = seção "contrato"; cada anexo = uma seção própria (guia no editor).
    const secoes = [secaoMarcada('contrato', 'Contrato', contractTextoParaHtml(corpo))]
    ;((anexos.data ?? []) as any[]).forEach((a, i) => {
      const titulo = tituloAbaAnexo(i + 1)
      secoes.push(
        secaoMarcada(`anexo:${i + 1}`, titulo, contractTextoParaHtml((a.content as string) ?? '')),
      )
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
