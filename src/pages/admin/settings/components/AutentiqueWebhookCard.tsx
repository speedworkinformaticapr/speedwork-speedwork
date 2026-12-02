import { useState } from 'react'
import { UseFormReturn } from 'react-hook-form'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Copy, Check, Lock, Pencil, X } from 'lucide-react'
import { useUserRole } from '@/hooks/use-user-role'
import { useToast } from '@/hooks/use-toast'
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormDescription,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { SystemDataFormValues } from '../schema'

const WEBHOOK_URL_EXEMPLO =
  'https://mpnpspsntvufxeweszfy.supabase.co/functions/v1/autentique-webhook?secret=SEU_SECRET'

function maskSecret(value: string | undefined | null): string {
  const v = (value || '').trim()
  if (!v) return ''
  if (v.length <= 8) return '••••••••'
  return `${v.slice(0, 4)}••••••••••••${v.slice(-4)}`
}

export function AutentiqueWebhookCard({ form }: { form: UseFormReturn<SystemDataFormValues> }) {
  const { isAdmin } = useUserRole()
  const { toast } = useToast()
  const [copiado, setCopiado] = useState(false)
  const [editando, setEditando] = useState(false)
  const secretAtual = form.watch('autentique_webhook_secret') || ''
  const secretOriginal = form.formState.defaultValues?.autentique_webhook_secret || ''

  const copiarSecret = async () => {
    if (!secretAtual) return
    try {
      await navigator.clipboard.writeText(secretAtual)
      setCopiado(true)
      toast({
        title: 'Copiado',
        description: 'Secret do webhook copiado para a área de transferência.',
      })
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      toast({
        title: 'Erro ao copiar',
        description: 'Não foi possível copiar o secret. Copie manualmente.',
        variant: 'destructive',
      })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Autentique — Secret do Webhook
          {!isAdmin && <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
        </CardTitle>
        <CardDescription>
          Secret usado na URL do webhook da Autentique para validar as chamadas recebidas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormField
          control={form.control}
          name="autentique_webhook_secret"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Secret do webhook da Autentique</FormLabel>
              <div className="flex flex-wrap items-center gap-2">
                <FormControl>
                  <Input
                    {...field}
                    type="text"
                    readOnly={!editando}
                    value={editando ? field.value || '' : maskSecret(field.value)}
                    placeholder={editando ? 'Cole o novo secret' : 'Não configurado'}
                    className="font-mono text-sm"
                    aria-label={
                      editando
                        ? 'Novo secret do webhook da Autentique'
                        : 'Secret do webhook da Autentique (mascarado)'
                    }
                  />
                </FormControl>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={copiarSecret}
                  disabled={!secretAtual}
                  aria-label="Copiar secret do webhook da Autentique"
                >
                  {copiado ? (
                    <>
                      <Check className="mr-1 h-4 w-4" aria-hidden="true" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="mr-1 h-4 w-4" aria-hidden="true" /> Copiar secret
                    </>
                  )}
                </Button>
                {isAdmin &&
                  (editando ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        form.setValue('autentique_webhook_secret', secretOriginal)
                        setEditando(false)
                      }}
                      aria-label="Cancelar edição do secret"
                    >
                      <X className="mr-1 h-4 w-4" aria-hidden="true" /> Cancelar
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        form.setValue('autentique_webhook_secret', '')
                        setEditando(true)
                      }}
                      aria-label="Editar secret do webhook da Autentique"
                    >
                      <Pencil className="mr-1 h-4 w-4" aria-hidden="true" /> Editar
                    </Button>
                  ))}
              </div>
              {!isAdmin && (
                <FormDescription>
                  Somente administradores e masters podem editar este campo.
                </FormDescription>
              )}
              {isAdmin && editando && (
                <Alert variant="destructive" className="mt-2">
                  <AlertTitle>Atenção: a URL atual deixará de funcionar</AlertTitle>
                  <AlertDescription>
                    Ao salvar com um novo secret, a URL configurada no painel da Autentique (que
                    contém o secret antigo) passa a ser rejeitada — atualize a URL do webhook no
                    painel da Autentique com o novo valor.
                  </AlertDescription>
                </Alert>
              )}
              <FormDescription className="break-all">
                Formato da URL do webhook:{' '}
                <code className="font-mono text-xs">{WEBHOOK_URL_EXEMPLO}</code>
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      </CardContent>
    </Card>
  )
}
