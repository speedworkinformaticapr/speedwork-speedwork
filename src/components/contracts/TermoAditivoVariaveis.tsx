// Painel de variáveis do TERMO do aditivo: mesma estrutura do painel do
// Editar Modelo (ContractVariablesPanel), mas incluindo o grupo "Aditivo"
// (número sequencial por contrato) e sem os grupos exclusivos dos anexos
// (LGPD/Anexo II, blocos) que não pertencem ao termo aditivo. Insere o
// placeholder {{chave}} na posição do cursor do editor.
import { useMemo, useState } from 'react'
import { ChevronDown, Variable } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { CONTRACT_VARIABLES, variaveisUsadas, placeholder } from '@/lib/contract-variables'
import type { ContractVariable } from '@/lib/contract-variables'

/** Grupos do catálogo que fazem sentido no termo do aditivo. */
const GRUPOS_ADITIVO = [
  'Aditivo',
  'Contrato',
  'CONTRATANTE',
  'CONTRATADA',
  'Testemunhas',
  'Plano e limites',
]

export interface TermoAditivoVariaveisProps {
  /** Conteúdo (HTML) do termo no editor — para marcar variáveis em uso. */
  texto: string
  /** Callback com o placeholder "{{chave}}" para inserir no cursor. */
  onInserir: (placeholderTexto: string) => void
  className?: string
}

export function TermoAditivoVariaveis({ texto, onInserir, className }: TermoAditivoVariaveisProps) {
  const [busca, setBusca] = useState('')
  const [abertos, setAbertos] = useState<Record<string, boolean>>({ Aditivo: true })

  const usadas = useMemo(() => variaveisUsadas(texto || ''), [texto])

  const grupos = useMemo(() => {
    const mapa = new Map<string, ContractVariable[]>()
    const termo = busca.trim().toLowerCase()
    for (const v of CONTRACT_VARIABLES) {
      if (!GRUPOS_ADITIVO.includes(v.grupo)) continue
      if (
        termo &&
        !v.descricao.toLowerCase().includes(termo) &&
        !v.chave.toLowerCase().includes(termo) &&
        !v.grupo.toLowerCase().includes(termo)
      )
        continue
      const lista = mapa.get(v.grupo) || []
      lista.push(v)
      mapa.set(v.grupo, lista)
    }
    return Array.from(mapa.entries())
  }, [busca])

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Variable className="h-4 w-4 text-primary" />
          Variáveis do Aditivo
        </CardTitle>
        <CardDescription>
          Clique para inserir no cursor. Os valores reais substituem as variáveis na geração.
        </CardDescription>
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar variável..."
          className="h-8 mt-2"
          aria-label="Buscar variável do aditivo"
        />
      </CardHeader>
      <CardContent className="flex-1 pt-0 space-y-1">
        {grupos.length === 0 && (
          <p className="text-sm text-muted-foreground py-4 text-center">
            Nenhuma variável encontrada.
          </p>
        )}
        {grupos.map(([grupo, vars]) => {
          const aberto = abertos[grupo] ?? false
          return (
            <div key={grupo} className="rounded-md border">
              <button
                type="button"
                className="w-full flex items-center justify-between px-3 py-2 text-sm font-medium hover:bg-muted/50 rounded-md"
                onClick={() => setAbertos((prev) => ({ ...prev, [grupo]: !aberto }))}
                aria-expanded={aberto}
              >
                <span>
                  {grupo}
                  <span className="ml-2 text-xs text-muted-foreground">({vars.length})</span>
                </span>
                <ChevronDown
                  className={cn('h-4 w-4 transition-transform', !aberto && '-rotate-90')}
                />
              </button>
              {aberto && (
                <ul className="px-2 pb-2 space-y-1">
                  {vars.map((v) => {
                    const emUso = usadas.has(v.chave)
                    return (
                      <li key={v.chave}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={cn(
                            'w-full justify-start h-auto py-1.5 px-2 font-mono text-xs',
                            emUso && 'bg-primary/10 text-primary',
                          )}
                          onClick={() => onInserir(placeholder(v.chave))}
                          title={`${v.descricao}${v.exemplo ? ` — ex.: ${v.exemplo}` : ''}`}
                        >
                          <span className="truncate text-left">
                            {`{{${v.chave}}}`}
                            {emUso && <span className="ml-1 font-sans">✓ em uso</span>}
                          </span>
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
