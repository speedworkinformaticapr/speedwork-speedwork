// Integração Autentique — chamadas do frontend às edge functions
// (padrão de invoke com JWT igual ao de src/services/hard-delete.ts).
import { supabase } from '@/lib/supabase/client'

export interface AutentiqueCreateResult {
  ok: boolean
  public_id: string
  name: string
  /** Quantidade de e-mails de assinatura que falharam no envio (edge function). */
  emails_falha?: number
}

/** Tipos de documento suportados pelo fluxo de assinatura. */
export type AutentiqueDocumentType =
  | 'contrato'
  | 'cancelamento'
  | 'termo_responsabilidade'
  | 'aditivo'

/** Timeout da chamada às edge functions (ms) — evita ficar pendurado sem resposta. */
const EDGE_FUNCTION_TIMEOUT_MS = 60_000

/** Reduz uma mensagem de erro a um resumo curto e legível para o toast
 * (o Bug Scanner não consegue exibir erros longos). Mantém a parte útil
 * ("Autentique: ..."/"HTTP 413: ...") e descarta o resto. */
export function resumirErroIntegracao(e: unknown, max = 160): string {
  let msg = e instanceof Error ? e.message : String(e ?? 'Erro desconhecido')
  msg = msg.replace(/\s+/g, ' ').trim()
  if (msg.length > max) msg = `${msg.slice(0, max - 1)}…`
  return msg
}

export async function criarDocumentoAutentique(
  contractId: string,
  documentType: AutentiqueDocumentType = 'contrato',
  content?: string,
  additiveId?: string,
): Promise<AutentiqueCreateResult> {
  const { data: sessionData } = await supabase.auth.getSession()
  const token = sessionData?.session?.access_token
  if (!token) throw new Error('Sessão expirada — faça login novamente')

  // O corpo do contrato (~1 MB no modelo V6) NÃO vai na chamada: a edge
  // function monta o documento a partir do contract_id e a Autentique recebe
  // apenas a URL REST do contrato. Enviá-lo quebrava a chamada
  // ("Failed to send a request to the Edge Function" — payload acima do
  // limite do gateway, sem resposta). O parâmetro content é mantido na
  // assinatura por compatibilidade, mas só é aceito quando pequeno
  // (termos de cancelamento/responsabilidade e aditivos, alguns KB).
  const corpoAceitavel = content && content.length <= 20_000 ? content : undefined

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), EDGE_FUNCTION_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/autentique-create-document`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          contract_id: contractId,
          document_type: documentType,
          content: corpoAceitavel,
          additive_id: additiveId,
        }),
        signal: controller.signal,
      },
    )
  } catch (e) {
    clearTimeout(timeoutId)
    // AbortError (timeout) ou falha de rede: mensagem curta para o toast.
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error(
        `Tempo esgotado ao criar documento na Autentique (${EDGE_FUNCTION_TIMEOUT_MS / 1000}s)`,
      )
    }
    throw new Error(
      `Falha ao criar documento na Autentique: ${resumirErroIntegracao(e) || 'sem resposta do servidor'}`,
    )
  }
  clearTimeout(timeoutId)

  const json = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) {
    throw new Error(
      resumirErroIntegracao(
        json?.error || `Falha ao criar documento na Autentique (${res.status})`,
      ),
    )
  }
  return json as AutentiqueCreateResult
}
