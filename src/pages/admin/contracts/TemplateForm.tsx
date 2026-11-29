// Tela Editar Modelo (contrato): nome + descrição, depois o conteúdo em
// GUIAS (abas) na mesma ordem da Visualizar Modelo do documento — primeira
// aba o corpo do Contrato, depois uma aba por anexo (Anexo 1, Anexo 2, ...)
// — cada uma com editor WYSIWYG (RichTextEditor) e painel de variáveis.
// O botão "Adicionar Anexo" fica na linha das guias; a remoção de anexo fica
// no cabeçalho da própria aba.
// Persistência: o corpo fica em contract_templates.content; os anexos, em
// contract_annexes (contract_id = id do modelo, annex_type = título, version = "vN").
// Anexos vazios salvos no banco não geram guia: são descartados ao carregar.
import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { ContractSectionEditor } from '@/components/contracts/ContractSectionEditor'
import {
  fetchContractAnnexes,
  saveContractAnnexes,
  tituloAbaAnexo,
} from '@/lib/contract-annex-sections'
import { contractConteudoParaHtml } from '@/lib/contract-print'

interface AnexoLocal {
  title: string
  html: string
}

const ANEXOS_MAX = 20
const ABA_CORPO = 'corpo'

// Anexo com dados: tem algum texto ou elemento de conteúdo (imagem, tabela, linha).
function anexoTemDados(html: string): boolean {
  if (/<(img|table|hr)\b/i.test(html)) return true
  return (
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim().length > 0
  )
}

export default function AdminTemplateForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [isEditing] = useState<boolean>(!!id)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [contratoHtml, setContratoHtml] = useState('')
  const [anexos, setAnexos] = useState<AnexoLocal[]>([])
  const [confirmAnexo, setConfirmAnexo] = useState<number | null>(null)
  // Guia ativa: 'corpo' ou 'anexo-N' (N = índice do anexo, base 0).
  const [abaAtiva, setAbaAtiva] = useState<string>(ABA_CORPO)
  const editorRef = useRef<{ insertHtml: (html: string) => void } | null>(null)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    ;(async () => {
      try {
        const { data, error } = await supabase
          .from('contract_templates')
          .select('*')
          .eq('id', id)
          .single()
        if (error) throw error
        if (data) {
          setName(data.name || '')
          setDescription(data.description || '')
          // Texto cru com marcadores ** vira HTML formatado; HTML já salvo
          // pelo editor passa intacto, sem reprocessar.
          setContratoHtml(contractConteudoParaHtml(data.content || ''))
          // Anexos persistidos na própria tabela de anexos do modelo (mesma
          // estrutura de contract_annexes, com contract_id = id do modelo).
          // Só entram os que têm conteúdo: anexo vazio não vira guia.
          const linhas = await fetchContractAnnexes(id)
          setAnexos(
            linhas
              .map((r) => ({
                title: r.annex_type || '',
                html: r.content || '',
              }))
              .filter((a) => anexoTemDados(a.html)),
          )
        }
      } catch (error: any) {
        toast({
          title: 'Erro ao carregar modelo',
          description: error?.message || 'Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  const adicionarAnexo = () => {
    if (anexos.length >= ANEXOS_MAX) {
      toast({ title: `Limite de ${ANEXOS_MAX} anexos atingido`, variant: 'destructive' })
      return
    }
    setAnexos((prev) => [...prev, { title: tituloAbaAnexo(prev.length + 1), html: '' }])
    // Abre a guia do anexo recém-criado (sempre visível enquanto estiver na lista).
    setAbaAtiva(`anexo-${anexos.length}`)
  }

  const removerAnexo = (indice: number) => {
    setAnexos((prev) => prev.filter((_, i) => i !== indice))
    setAbaAtiva(ABA_CORPO)
  }

  const atualizarAnexo = (indice: number, html: string) => {
    setAnexos((prev) => prev.map((a, i) => (i === indice ? { ...a, html } : a)))
  }

  const salvar = useCallback(async () => {
    if (!name.trim()) {
      toast({ title: 'Informe o nome do modelo', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      let templateId = id
      if (isEditing && id) {
        const { error } = await supabase
          .from('contract_templates')
          .update({ name, description, content: contratoHtml })
          .eq('id', id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('contract_templates')
          .insert([{ name, description, content: contratoHtml }])
          .select('id')
          .single()
        if (error) throw error
        templateId = data?.id
      }
      // Anexos: persiste na tabela de anexos do modelo (mesma estrutura de
      // contract_annexes, com contract_id = id do modelo).
      if (templateId) {
        await saveContractAnnexes(
          templateId,
          anexos.map((a, i) => ({
            title: a.title || tituloAbaAnexo(i + 1),
            html: a.html,
          })),
        )
      }
      toast({ title: `Modelo ${isEditing ? 'atualizado' : 'criado'} com sucesso` })
      navigate('/admin/contracts/templates')
    } catch (error: any) {
      toast({
        title: 'Erro ao salvar modelo',
        description: error?.message || 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }, [anexos, contratoHtml, description, id, isEditing, name, navigate, toast])

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {isEditing ? 'Editar Modelo' : 'Novo Modelo de Contrato'}
        </h1>
        <p className="text-muted-foreground">
          Crie ou edite um modelo de contrato com variáveis dinâmicas e anexos — as guias seguem a
          mesma ordem da visualização do documento: corpo do contrato e, na sequência, cada anexo.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center p-20">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-4">
              <CardTitle>Identificação do Modelo</CardTitle>
              <CardDescription>Nome e descrição exibidos na lista de modelos.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="template-name">Nome do Modelo</Label>
                <Input
                  id="template-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Contrato de Prestação de Serviços..."
                  autoComplete="off"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="template-description">Descrição Breve</Label>
                <Input
                  id="template-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Para que serve este modelo?"
                  autoComplete="off"
                />
              </div>
            </CardContent>
          </Card>

          {/* GUIAS NA ORDEM DA VISUALIZAÇÃO: 1ª o corpo do Contrato, depois cada
              anexo na sequência em que aparecem no documento (.docx/impressão). */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle id="conteudo-titulo">Conteúdo do Contrato</CardTitle>
              <CardDescription>
                Corpo principal do contrato e anexos — cada um em uma guia, com os placeholders
                substituídos na geração.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="w-full">
                {/* Linha das guias com o botão "Adicionar Anexo" sempre visível
                    no alto, ao lado das abas. */}
                <div className="flex flex-wrap items-center gap-2">
                  <TabsList className="flex h-auto min-w-0 flex-1 flex-wrap justify-start gap-1">
                    <TabsTrigger value={ABA_CORPO}>Corpo do Contrato</TabsTrigger>
                    {anexos.map((anexo, i) => (
                      <TabsTrigger key={i} value={`anexo-${i}`}>
                        {anexo.title || tituloAbaAnexo(i + 1)}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={adicionarAnexo}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Adicionar Anexo
                  </Button>
                </div>

                {/* ROLAGEM SÓ NO TEXTO (padrão v0.0.567 do formulário de
                    contratos): quem rola é a área do conteúdo (maxHeight no
                    editor). A barra de formatação é sticky no topo do editor; o
                    painel de variáveis ao lado permanece visível. */}
                <TabsContent value={ABA_CORPO} className="mt-4">
                  <ContractSectionEditor
                    ref={editorRef}
                    value={contratoHtml}
                    onChange={setContratoHtml}
                    minHeight="480px"
                    maxHeight="calc(100dvh - 380px)"
                    contentClassName="contract-doc-editor"
                    pagePreview
                    label="Conteúdo do Contrato"
                    labelId="conteudo-titulo"
                  />
                </TabsContent>

                {anexos.map((anexo, i) => (
                  <TabsContent key={i} value={`anexo-${i}`} className="mt-4">
                    <div className="mb-4 flex items-center justify-between gap-4">
                      <div>
                        <h3 id={`conteudo-anexo-${i + 1}`} className="text-base font-semibold">
                          Conteúdo do {anexo.title || tituloAbaAnexo(i + 1)}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          Este anexo é gerado como página separada no .docx.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setConfirmAnexo(i)}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Remover anexo
                      </Button>
                    </div>
                    <ContractSectionEditor
                      value={anexo.html}
                      onChange={(html) => atualizarAnexo(i, html)}
                      minHeight="480px"
                      maxHeight="calc(100dvh - 380px)"
                      contentClassName="contract-doc-editor"
                      pagePreview
                      label={`Conteúdo do ${anexo.title || tituloAbaAnexo(i + 1)}`}
                      labelId={`conteudo-anexo-${i + 1}`}
                    />
                  </TabsContent>
                ))}
              </Tabs>
            </CardContent>
          </Card>

          <div className="flex items-center justify-end gap-3 pt-2 pb-6 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/admin/contracts/templates')}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button type="button" onClick={salvar} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Salvar Modelo'
              )}
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmAnexo !== null}
        onOpenChange={(open) => !open && setConfirmAnexo(null)}
        title="Remover anexo"
        description={`Remover o ${
          confirmAnexo != null
            ? anexos[confirmAnexo]?.title || tituloAbaAnexo(confirmAnexo + 1)
            : ''
        } deste modelo? A remoção é efetivada ao salvar o modelo.`}
        confirmLabel="Remover"
        destructive
        onConfirm={() => {
          if (confirmAnexo != null) removerAnexo(confirmAnexo)
          setConfirmAnexo(null)
        }}
      />
    </div>
  )
}
