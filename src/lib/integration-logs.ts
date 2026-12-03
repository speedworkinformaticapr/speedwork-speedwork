// Log persistente de integrações em public.integration_logs (migration
// 20261204010000). Um registro por etapa do fluxo "Coletar Assinaturas"
// (montagem do documento, gravação de signatários, chamada à Autentique,
// resultado da integração, envio de e-mails), em sucesso e falha.
import { supabase } from '@/lib/supabase/client'

export type IntegrationFlowType =
  | 'contrato_assinaturas'
  | 'aditivo_assinaturas'
  | 'cancelamento_assinaturas'

export const ETAPAS_INTEGRACAO = {
  montagemDocumento: 'montagem_documento',
  gravacaoSignatarios: 'gravacao_signatarios',
  chamadaAutentique: 'chamada_autentique',
  resultadoIntegracao: 'resultado_integracao',
  envioEmails: 'envio_emails',
} as const

/** Limite de caracteres do error_message (o Bug Scanner precisa caber). */
const MAX_ERROR_MESSAGE = 500

export type IntegrationLogStatus = 'sucesso' | 'falha'

/** Grava um registro em integration_logs (falha silenciosa: o log nunca
 * deve quebrar o fluxo principal). */
export async function registrarLogIntegracao(params: {
  contractId?: string | null
  flowType: IntegrationFlowType
  step: string
  status: IntegrationLogStatus
  errorMessage?: string | null
}): Promise<void> {
  try {
    const errorMessage = params.errorMessage
      ? params.errorMessage.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_MESSAGE)
      : null
    const { error } = await supabase.from('integration_logs').insert({
      contract_id: params.contractId || null,
      flow_type: params.flowType,
      step: params.step,
      status: params.status,
      error_message: errorMessage,
      // user_id fica por conta do default/RLS — o auth.uid() vem da sessão.
    })
    if (error) console.warn('[integration_logs] falha ao gravar log:', error.message)
  } catch (e) {
    console.warn('[integration_logs] falha ao gravar log:', e)
  }
}
