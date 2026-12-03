/**
 * SignatariosSectionFields — campos da guia Signatários extraídos para
 * componente, reutilizado tanto na guia quanto na seção compacta abaixo da
 * área do contrato (AdminContratoForm, aba "Contratos e Aditivos").
 *
 * Nenhum handler, payload ou fluxo de status é alterado aqui: recebe setState
 * puro do formulário, as listas já carregadas e os handlers de add/remove.
 */
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { maskDocument } from '@/lib/cpf-cnpj'
import { Plus, Trash2, AlertTriangle } from 'lucide-react'
import { ClienteCombobox } from './ClienteCombobox'
import { SIGNER_ROLES, type SignerRow } from '@/lib/contract-signers'
import type { ClientInfo, SignatarioNovo } from './contrato-form-types'

/** Campos de testemunha do contrato (por parte, nome + CPF + e-mail). */
export type TestemunhaFields = {
  testemunha_contratante_nome?: string
  testemunha_contratante_cpf?: string
  testemunha_contratante_email?: string
  testemunha_contratada_nome?: string
  testemunha_contratada_cpf?: string
  testemunha_contratada_email?: string
}

/** Par de campos de testemunha de UMA parte (CONTRATANTE ou CONTRATADA). */
function TestemunhaCampos({
  titulo,
  prefixo,
  clientes,
  form,
  update,
}: {
  titulo: string
  prefixo: 'contratante' | 'contratada'
  clientes: ClientInfo[]
  form: TestemunhaFields
  update: (patch: Record<string, unknown>) => void
}) {
  const nomeAtual = form[`testemunha_${prefixo}_nome`] || ''
  const cpfAtual = form[`testemunha_${prefixo}_cpf`] || ''
  const emailAtual = form[`testemunha_${prefixo}_email`] || ''

  // Escolha no combobox: preenche nome, CPF e e-mail do cadastro. A digitação
  // manual do usuário continua podendo sobrepor tudo depois.
  const onSelectTestemunha = (c: ClientInfo | null) => {
    if (!c) {
      update({
        [`testemunha_${prefixo}_nome`]: '',
        [`testemunha_${prefixo}_cpf`]: '',
        [`testemunha_${prefixo}_email`]: '',
      })
      return
    }
    update({
      [`testemunha_${prefixo}_nome`]: c.nome || '',
      [`testemunha_${prefixo}_cpf`]: c.cnpj ? maskDocument(c.cnpj) : '',
      [`testemunha_${prefixo}_email`]: c.email || '',
    })
  }

  // Perfil selecionado = o cadastro cujo nome bate com o campo nome.
  const perfilSelecionado = clientes.find((c) => c.nome === nomeAtual) || null

  return (
    <div className="rounded-md border bg-muted/20 p-3 space-y-2">
      <Label className="text-sm font-medium">{titulo}</Label>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs" htmlFor={`testemunha-${prefixo}-perfil`}>
            Do cadastro
          </Label>
          <ClienteCombobox
            clientes={clientes}
            value={perfilSelecionado?.id || ''}
            onSelect={onSelectTestemunha}
            ariaLabel={`Buscar testemunha da ${titulo} no cadastro`}
            placeholder="Selecione ou digite manual"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor={`testemunha-${prefixo}-nome`}>
            Nome
          </Label>
          <Input
            id={`testemunha-${prefixo}-nome`}
            placeholder="Nome completo da testemunha"
            autoComplete="off"
            className="h-9"
            value={nomeAtual}
            onChange={(e) => update({ [`testemunha_${prefixo}_nome`]: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor={`testemunha-${prefixo}-cpf`}>
            CPF
          </Label>
          <Input
            id={`testemunha-${prefixo}-cpf`}
            inputMode="numeric"
            placeholder="000.000.000-00"
            autoComplete="off"
            className="h-9"
            value={cpfAtual}
            onChange={(e) =>
              update({ [`testemunha_${prefixo}_cpf`]: maskDocument(e.target.value) })
            }
          />
        </div>
      </div>
      <div className="space-y-1 max-w-sm">
        <Label className="text-xs" htmlFor={`testemunha-${prefixo}-email`}>
          E-mail (para assinar pela Autentique)
        </Label>
        <Input
          id={`testemunha-${prefixo}-email`}
          type="email"
          placeholder="testemunha@email.com"
          autoComplete="off"
          className="h-9"
          value={emailAtual}
          onChange={(e) => update({ [`testemunha_${prefixo}_email`]: e.target.value })}
        />
        <p className="text-xs text-muted-foreground">
          Escolhida do cadastro, o e-mail vem preenchido; digitada manualmente, informe o e-mail
          para receber o link de assinatura.
        </p>
      </div>
    </div>
  )
}

export function SignatariosSectionFields({
  clientes,
  novoSig,
  setNovoSig,
  signatarios,
  addSignatario,
  removeSignatario,
  update,
  form,
  compacta = false,
}: {
  clientes: ClientInfo[]
  novoSig: SignatarioNovo
  setNovoSig: (v: SignatarioNovo) => void
  signatarios: SignerRow[]
  addSignatario: () => void
  removeSignatario: (pid: string) => void
  update: (patch: Record<string, unknown>) => void
  form: TestemunhaFields & {
    cliente_representante_nome?: string
    cliente_representante_cpf?: string
    cliente_email_notificacao?: string
  }
  compacta?: boolean
}) {
  const nomeSignatario = (s: SignerRow) =>
    s.profiles?.name || clientes.find((c) => c.id === s.profile_id)?.nome || '—'

  // Aviso de testemunhas vazias: só na guia (não na seção compacta), e apenas
  // quando NENHUMA testemunha tem nome preenchido (contratos com testemunha
  // nos campos testemunha_* não mostram nada).
  const temTestemunha = !!(
    form.testemunha_contratante_nome?.trim() || form.testemunha_contratada_nome?.trim()
  )

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Signatários do Contrato</Label>
        {!compacta && (
          <p className="text-sm text-muted-foreground">
            Adicione quem assina o documento (CONTRATANTE, CONTRATADA, testemunhas). A ordem define
            a sequência de assinatura. Em contrato novo, o contrato é salvo na hora (status CRIADO)
            quando o primeiro signatário é adicionado.
          </p>
        )}
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[220px] space-y-1">
            <Label className="text-xs">Perfil</Label>
            <ClienteCombobox
              clientes={clientes}
              value={novoSig.profile_id}
              onSelect={(c) => {
                // Preenche o perfil escolhido e o CPF/CNPJ do cadastro (o que o
                // usuário digitou manualmente prevalece sobre o cadastro).
                // "Cliente não cadastrado" limpa o perfil e volta à digitação
                // manual. O papel (Contratante/Contratado/testemunha) segue
                // escolhido no campo ao lado.
                setNovoSig({
                  ...novoSig,
                  profile_id: c?.id ?? '',
                  cpf: (novoSig.cpf || c?.cnpj || '').trim(),
                })
              }}
              ariaLabel="Buscar e selecionar o perfil do signatário"
              placeholder="Selecione o perfil"
            />
          </div>
          <div className="w-44 space-y-1">
            <Label className="text-xs" htmlFor="signatario-cpf">
              CPF/CNPJ
            </Label>
            <Input
              id="signatario-cpf"
              inputMode="numeric"
              placeholder="000.000.000-00"
              autoComplete="off"
              className="h-9"
              value={novoSig.cpf || ''}
              onChange={(e) => setNovoSig({ ...novoSig, cpf: maskDocument(e.target.value) })}
            />
          </div>
          <div className="w-44 space-y-1">
            <Label className="text-xs">Papel</Label>
            <Select value={novoSig.role} onValueChange={(v) => setNovoSig({ ...novoSig, role: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SIGNER_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" onClick={addSignatario}>
            <Plus className="w-4 h-4 mr-1" /> Adicionar
          </Button>
        </div>
        {novoSig.profile_id && (
          <div className="rounded-md border bg-muted/20 px-3 py-2 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Representa no contrato:
              </span>
              <Badge
                variant="outline"
                className={
                  novoSig.role === 'Contratante'
                    ? 'bg-blue-500/10 text-blue-600 border-blue-500/30'
                    : novoSig.role === 'Contratado'
                      ? 'bg-purple-500/10 text-purple-600 border-purple-500/30'
                      : ''
                }
              >
                {novoSig.role}
              </Badge>
            </div>
            {novoSig.role === 'Contratante' && (
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">Representante da CONTRATANTE</Label>
                  <Input
                    placeholder="Nome do representante legal"
                    autoComplete="off"
                    className="h-8 text-xs"
                    value={form.cliente_representante_nome || ''}
                    onChange={(e) => update({ cliente_representante_nome: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">CPF do representante</Label>
                  <Input
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    autoComplete="off"
                    className="h-8 text-xs"
                    value={form.cliente_representante_cpf || ''}
                    onChange={(e) =>
                      update({ cliente_representante_cpf: maskDocument(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">E-mail de notificação</Label>
                  <Input
                    type="email"
                    placeholder="notificacoes@cliente.com.br"
                    autoComplete="off"
                    className="h-8 text-xs"
                    value={form.cliente_email_notificacao || ''}
                    onChange={(e) => update({ cliente_email_notificacao: e.target.value })}
                  />
                </div>
              </div>
            )}
          </div>
        )}
        {/* Testemunhas do contrato (CONTRATANTE e CONTRATADA) — gravadas nos
            campos testemunha_* e enviadas à Autentique após as partes. */}
        <div className="space-y-2 pt-2 border-t">
          <Label>Testemunhas do Contrato</Label>
          {!compacta && (
            <>
              <p className="text-sm text-muted-foreground">
                Opcional. Entram no documento após as partes, com assinatura de testemunha na
                Autentique.
              </p>
              {!temTestemunha && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Nenhuma testemunha informada. O contrato será enviado à Autentique apenas com as
                    partes (Contratante/Contratada) — preencha o nome e o e-mail das testemunhas
                    abaixo para incluí-las na assinatura.
                  </span>
                </div>
              )}
            </>
          )}
          <TestemunhaCampos
            titulo="Testemunha da CONTRATANTE"
            prefixo="contratante"
            clientes={clientes}
            form={form}
            update={update}
          />
          <TestemunhaCampos
            titulo="Testemunha da CONTRATADA"
            prefixo="contratada"
            clientes={clientes}
            form={form}
            update={update}
          />
        </div>
        <div className="space-y-2 mt-2">
          {signatarios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum signatário adicionado.</p>
          ) : (
            signatarios.map((s) => (
              <div
                key={s.profile_id}
                className="flex items-center justify-between gap-2 bg-muted/30 p-2 rounded-md"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-sm truncate">{nomeSignatario(s)}</p>
                    <Badge variant="outline">{s.role}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Ordem {(s.order_index ?? 0) + 1} ·{' '}
                    <Badge
                      variant="outline"
                      className={
                        s.status === 'Assinado' || s.status === 'signed'
                          ? 'bg-green-500/10 text-green-600 border-green-500/30'
                          : 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                      }
                    >
                      {s.status === 'Assinado' || s.status === 'signed' ? 'Assinado' : 'Pendente'}
                    </Badge>
                  </p>
                </div>
                {s.status === 'Assinado' || s.status === 'signed' ? null : (
                  <button
                    type="button"
                    aria-label={`Remover signatário ${nomeSignatario(s)}`}
                    onClick={() => removeSignatario(s.profile_id)}
                    className="text-red-500 hover:text-red-700 p-1 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
