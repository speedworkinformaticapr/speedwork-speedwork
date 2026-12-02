/**
 * ClienteCombobox — combobox com busca (Popover + Command, padrão shadcn) para
 * escolher um cliente cadastrado. A lista passada já vem filtrada do banco
 * (profiles com is_client = true). Além da busca por nome/documento, traz um
 * item próprio "Cliente não cadastrado — digitação manual", que limpa a
 * seleção (onSelect(null)) para o usuário preencher os dados à mão.
 */
import { useState } from 'react'
import { Check, ChevronsUpDown, PenLine } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import type { ClientInfo } from './contrato-form-types'

export function ClienteCombobox({
  clientes,
  value,
  onSelect,
  placeholder = 'Selecione o cliente',
  id,
  ariaLabel,
  emptyMessage = 'Nenhum cliente encontrado — use a opção de digitação manual.',
}: {
  clientes: ClientInfo[]
  value: string
  onSelect: (cliente: ClientInfo | null) => void
  placeholder?: string
  id?: string
  ariaLabel?: string
  emptyMessage?: string
}) {
  const [aberto, setAberto] = useState(false)
  const selecionado = clientes.find((c) => c.id === value) || null

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          role="combobox"
          aria-expanded={aberto}
          aria-label={ariaLabel}
          className="w-full justify-between font-normal"
        >
          <span className="truncate">{selecionado ? selecionado.nome : placeholder}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-[260px] p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder="Buscar por nome ou documento…" />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandGroup heading="Clientes cadastrados">
              {clientes.map((c) => (
                <CommandItem
                  key={c.id}
                  value={`${c.nome} ${c.cnpj ?? ''}`}
                  onSelect={() => {
                    onSelect(c)
                    setAberto(false)
                  }}
                >
                  <Check
                    className={cn('mr-2 h-4 w-4', value === c.id ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="truncate">{c.nome}</span>
                  {c.cnpj && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{c.cnpj}</span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup>
              <CommandItem
                value="cliente não cadastrado digitação manual"
                onSelect={() => {
                  onSelect(null)
                  setAberto(false)
                }}
              >
                <PenLine className="mr-2 h-4 w-4" />
                Cliente não cadastrado — digitação manual
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
