import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { autentiqueGraphQL } from '../_shared/autentique.ts'
import {
  gerarMensalidadesContrato,
  type ContratoFinanceiroInput,
} from '../_shared/contract-financeiro.ts'

/**
 * autentique-webhook
 * Rota pública. Autentica pelo header x-webhook-secret comparado com
 * autentique_webhook_secret em system_data.integrations — proteção mantida.
 * Payload REAL da Autentique v2 (confere com autentique_events e a doc oficial):
 *   { id (id do WEBHOOK — IGUAL em todo evento), event: { id (id do EVENTO —
 *   único), type: 'document.created'|'document.updated'|..., data: {
 *   object: 'document', id (id do documento), signatures: [{ public_id,
 *   viewed, signed, rejected, user{email,name}, ... }] } } }
 * Fluxo: dedup por event_id (NUNCA por payload.id — é o id do webhook, igual
 * para todo evento) em autentique_events → casa cada signature com
 * contract_signers (por autentique_signature_id = signature.public_id, ou por
 * e-mail, ou por ordem ainda não processada) → viewed_at quando `viewed`,
 * signed_at + 'Assinado' quando `signed`. Quando TODOS do documento assinarem:
 *  - contrato: baixa o PDF assinado (files.signed do payload, com fallback de
 *    query signatures[].link.pdf) e arquiva no bucket 'contratos' → status
 *    ASSINADO + signed_at + signed_pdf_url; em seguida gera as mensalidades
 *    (financial_charges + financial_master_records) — falha deixa o contrato
 *    em ASSINADO com log do erro; com as parcelas gravadas, status FINANCEIRO.
 *  - aditivo: contract_additives Assinado + PDF.
 *  - termos de cancelamento/responsabilidade: status concluído.
 * Cada etapa grava em integration_logs (mesmo padrão do create-document),
 * sucesso e falha, mensagens truncadas.
 */

const BUCKET = 'contratos'
const SYSTEM_DATA_ID = '00000000-0000-0000-0000-000000000001'

type LogStatus = 'sucesso' | 'falha'
type StepLogger = (step: string, status: LogStatus, errorMessage?: string | null) => Promise<void>

/** Grava uma etapa do fluxo em integration_logs (falha silenciosa — o log
 * nunca quebra o processamento). Mesmo helper do autentique-create-document. */
function makeStepLogger(
  supabaseAdmin: SupabaseClient,
  contractId: string | null,
  flowType: string,
): StepLogger {
  return async (step, status, errorMessage) => {
    try {
      const msg = errorMessage
        ? String(errorMessage).replace(/\s+/g, ' ').trim().slice(0, 500)
        : null
      await supabaseAdmin.from('integration_logs').insert({
        user_id: null,
        contract_id: contractId,
        flow_type: flowType,
        step,
        status,
        error_message: msg,
      })
    } catch (e) {
      console.warn('autentique-webhook: falha ao gravar log', step, e)
    }
  }
}

interface AssinaturaPayload {
  public_id?: string | null
  viewed?: string | null
  signed?: string | null
  rejected?: string | null
  user?: { email?: string | null; name?: string | null; cpf?: string | null } | null
}

interface DocumentoPayload {
  id?: string | null
  name?: string | null
  signatures?: AssinaturaPayload[] | null
  files?: { signed?: string | null } | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') {
    return json(405, { error: 'Método não permitido' })
  }

  let payload: any = null
  try {
    payload = JSON.parse((await req.text()) || '{}')
  } catch {
    return json(400, { error: 'Payload não é JSON válido' })
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    // 1) Autenticação por token compartilhado (falha fechada)
    const { data: sys } = await supabaseAdmin
      .from('system_data')
      .select('integrations')
      .eq('id', SYSTEM_DATA_ID)
      .single()
    const expected = (sys?.integrations as Record<string, string> | null)?.autentique_webhook_secret
    if (!expected) return json(401, { error: 'Webhook secret não configurado' })
    const provided =
      req.headers.get('x-webhook-secret') || new URL(req.url).searchParams.get('secret') || ''
    if (provided !== expected) {
      console.warn('autentique-webhook: secret inválido')
      return json(401, { error: 'Webhook secret inválido' })
    }

    // 2) Payload v2: tudo que interessa vive em payload.event.type e
    //    payload.event.data (mantém fallbacks do formato antigo, sem custar nada).
    const eventType: string = String(
      payload?.event?.type || payload?.event_type || payload?.type || '',
    )
    const docData: DocumentoPayload | null =
      (payload?.event?.data as DocumentoPayload | undefined) ||
      payload?.document ||
      payload?.data ||
      null
    const eventId = extractEventId(payload)
    if (eventId) {
      const { data: existing } = await supabaseAdmin
        .from('autentique_events')
        .select('id')
        .eq('event_id', String(eventId))
        .maybeSingle()
      if (existing) return json(200, { ok: true, dedup: true })
    }

    const docId = String(docData?.id || payload?.document_id || '') || null

    // 3) Localiza o documento pelo id — pode ser o contrato principal
    //    (contract_signers/contratos), um aditivo ou um termo de cancelamento.
    let contractId: string | null = null
    let documentType = 'contrato'
    let additiveId: string | null = null
    let documentName: string | null = docData?.name ?? null
    if (docId) {
      // Primeiro sem contract_additive_id (documento do CONTRATO); depois com
      // (documento do ADITIVO); por fim, termos de cancelamento.
      const { data: signer } = await supabaseAdmin
        .from('contract_signers')
        .select('contract_id')
        .eq('autentique_public_id', docId)
        .is('contract_additive_id', null)
        .limit(1)
        .maybeSingle()
      if (signer) {
        contractId = signer.contract_id || null
      } else {
        const { data: additiveSigner } = await supabaseAdmin
          .from('contract_signers')
          .select('contract_id, contract_additive_id')
          .eq('autentique_public_id', docId)
          .not('contract_additive_id', 'is', null)
          .limit(1)
          .maybeSingle()
        if (additiveSigner) {
          contractId = additiveSigner.contract_id || null
          documentType = 'aditivo'
          additiveId = additiveSigner.contract_additive_id
        } else {
          const { data: cancelDoc } = await supabaseAdmin
            .from('contract_cancel_documents')
            .select('contract_id, document_type')
            .eq('autentique_public_id', docId)
            .limit(1)
            .maybeSingle()
          if (cancelDoc) {
            contractId = cancelDoc.contract_id
            documentType = cancelDoc.document_type
          }
        }
      }
    }

    // 4) Registra o evento (histórico + dedup), distinguindo o tipo de documento
    await supabaseAdmin.from('autentique_events').insert({
      event_id: eventId ? String(eventId) : null,
      event_type: eventType || 'UNKNOWN',
      contract_id: contractId,
      document_type: documentType,
      document_name: documentName,
      status: docConcluido(eventType) ? 'concluido' : null,
      payload: payload as any,
    })

    if (!docId || !contractId) {
      return json(200, { ok: true, ignored: 'documento/contrato não localizado' })
    }

    const flowType = documentType === 'aditivo' ? 'aditivo_assinaturas' : 'contrato_assinaturas'
    const logStep = makeStepLogger(supabaseAdmin, contractId, flowType)
    await logStep('webhook_recebido', 'sucesso', `${eventType} — documento ${docId}`)

    const signatures = docData?.signatures || []
    if (signatures.length === 0) {
      await logStep('processamento_signatarios', 'falha', 'Payload sem signatures[]')
      return json(200, { ok: true, ignored: 'sem signatures no payload' })
    }

    const apiKey = Deno.env.get('AUTENTIQUE_API_KEY') || undefined

    // 5) Casa cada signature do payload com os signatários locais.
    const { data: linhas, error: lErr } = await supabaseAdmin
      .from('contract_signers')
      .select('id, autentique_signature_id, autentique_public_id, profiles(email)')
      .eq('contract_id', contractId)
      .eq('contract_additive_id', documentType === 'aditivo' ? additiveId! : null)
      .order('order_index', { ascending: true })
    if (lErr) {
      await logStep('processamento_signatarios', 'falha', lErr.message)
      return json(200, { ok: true, warning: lErr.message })
    }
    const locais = (linhas || []) as {
      id: string
      autentique_signature_id: string | null
      autentique_public_id: string | null
      profiles?: { email?: string | null } | null
    }[]

    for (const sig of signatures) {
      const alvo = casarSignatario(locais, sig)
      if (!alvo) {
        await logStep(
          'processamento_signatarios',
          'falha',
          `Signature ${sig.public_id} (${sig.user?.email || 'sem e-mail'}) sem correspondente local`,
        )
        continue
      }
      const patch: Record<string, unknown> = {}
      if (sig.viewed) patch.viewed_at = new Date(sig.viewed)
      if (sig.signed) {
        patch.signed_at = new Date(sig.signed)
        patch.status = 'Assinado'
      } else if (sig.viewed) {
        patch.status = 'Visualizado'
      }
      if (Object.keys(patch).length === 0) continue
      const { error: uErr } = await supabaseAdmin
        .from('contract_signers')
        .update(patch)
        .eq('id', alvo.id)
      if (uErr) {
        await logStep('processamento_signatarios', 'falha', `Update signatário: ${uErr.message}`)
      } else if (sig.signed) {
        // Marca a linha local como processada para o casamento por ordem não
        // reatribuir a mesma linha a outra signature.
        alvo.autentique_signature_id = sig.public_id || alvo.autentique_signature_id
        await logStep(
          'processamento_signatarios',
          'sucesso',
          `Assinatura registrada: ${sig.user?.name || alvo.id}`,
        )
      }
    }

    // 6) Contagem real no banco: todos os signatários do documento assinaram?
    const { count: pendentes, error: pErr } = await supabaseAdmin
      .from('contract_signers')
      .select('id', { count: 'exact', head: true })
      .eq('contract_id', contractId)
      .neq('status', 'Assinado')
      .eq('contract_additive_id', documentType === 'aditivo' ? additiveId! : null)
    if (pErr) {
      await logStep('conclusao_documento', 'falha', `Contagem pendentes: ${pErr.message}`)
      return json(200, { ok: true, warning: pErr.message })
    }
    if ((pendentes ?? 0) > 0) {
      await logStep(
        'conclusao_documento',
        'sucesso',
        `${pendentes} signatário(s) ainda pendente(s) — aguardando`,
      )
      return json(200, { ok: true, handled: 'assinaturas registradas', pendentes })
    }

    // 7) TODOS assinaram — conclusão por tipo de documento.
    if (documentType === 'aditivo') {
      await concluirAditivo(supabaseAdmin, logStep, additiveId!, apiKey, docData)
      return json(200, { ok: true, handled: 'aditivo concluído' })
    }
    if (documentType !== 'contrato') {
      const { error: termErr } = await supabaseAdmin
        .from('contract_cancel_documents')
        .update({ status: 'concluido' })
        .eq('autentique_public_id', docId)
      if (termErr) console.error('autentique-webhook termo:', termErr.message)
      await logStep('conclusao_documento', 'sucesso', `Termo ${documentType} concluído`)
      return json(200, { ok: true, handled: `termo ${documentType} concluído` })
    }

    await concluirContrato(supabaseAdmin, logStep, contractId, apiKey, docId, docData)
    return json(200, { ok: true, handled: 'contrato concluído' })
  } catch (error: any) {
    console.error('autentique-webhook:', error?.message)
    return json(500, { error: error?.message || 'Erro interno' })
  }
})

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

/** Dedup pelo id do EVENTO (payload.event.id). NUNCA usar payload.id como
 * fallback: na v2 ele é o id do WEBHOOK, igual em todo evento, e faria o
 * segundo evento em diante ser descartado como duplicado (bug original). */
function extractEventId(payload: any): string | null {
  return payload?.event?.id || payload?.event_id || payload?.eventId || null
}

function docConcluido(eventType: string): boolean {
  return eventType === 'document.finished' || eventType === 'DOCUMENT_FINISHED'
}

/** Casamento signature ↔ contract_signers: 1) autentique_signature_id =
 * signature.public_id; 2) e-mail do usuário Autentique = profiles.email;
 * 3) ordem: primeira linha ainda NÃO casada nesta rodada (para não atribuir
 * duas signatures à mesma linha nem deixar a última sem par). */
function casarSignatario(
  locais: {
    id: string
    autentique_signature_id: string | null
    autentique_public_id: string | null
    profiles?: { email?: string | null } | null
  }[],
  sig: AssinaturaPayload,
): { id: string } | null {
  if (sig.public_id) {
    const porId = locais.find((l) => l.autentique_signature_id === sig.public_id)
    if (porId) return porId
  }
  const email = (sig.user?.email || '').trim().toLowerCase()
  if (email) {
    const porEmail = locais.find((l) => (l.profiles?.email || '').trim().toLowerCase() === email)
    if (porEmail) return porEmail
  }
  // Fallback por ordem: primeira linha sem autentique_signature_id amarrado.
  return locais.find((l) => !l.autentique_signature_id) || null
}

/** Baixa o PDF assinado da Autentique. Na v2 o Document não tem campo pdf
 * no nível raiz: o link assinado vem de files.signed (no payload do webhook)
 * ou de signatures[].link.pdf (query document(id: ...)). */
async function baixarPdfAssinado(
  apiKey: string | undefined,
  docId: string,
  filesUrl: string | null | undefined,
  logStep: StepLogger,
): Promise<Uint8Array | null> {
  let url: string | null | undefined = filesUrl || null
  if (!url) {
    if (!apiKey) {
      await logStep('download_pdf', 'falha', 'AUTENTIQUE_API_KEY não configurada')
      return null
    }
    try {
      const res = await autentiqueGraphQL<{
        data?: { document?: { signatures?: { link?: { pdf?: string } }[] } }
        errors?: { message: string }[]
      }>(
        apiKey,
        `query ($id: ID!) {
          document(id: $id) {
            signatures { link { pdf } }
          }
        }`,
        { id: docId },
      )
      if (res.errors?.length) {
        await logStep('download_pdf', 'falha', `Query PDF: ${res.errors[0]?.message}`)
        return null
      }
      url = res.data?.document?.signatures?.[0]?.link?.pdf || null
    } catch (e: any) {
      await logStep('download_pdf', 'falha', e?.message || 'erro na query do PDF')
      return null
    }
  }
  if (!url) {
    await logStep('download_pdf', 'falha', 'PDF assinado indisponível na Autentique')
    return null
  }
  try {
    const dl = await fetch(url)
    if (!dl.ok) {
      await logStep('download_pdf', 'falha', `Falha ao baixar PDF (${dl.status})`)
      return null
    }
    return new Uint8Array(await dl.arrayBuffer())
  } catch (e: any) {
    await logStep('download_pdf', 'falha', e?.message || 'erro no download do PDF')
    return null
  }
}

/** Conclui o CONTRATO: PDF assinado no bucket + status ASSINADO + signed_at +
 * signed_pdf_url; mensalidades (falha logada, contrato permanece ASSINADO) e
 * status FINANCEIRO. Idempotente: chamado só quando 0 pendentes. */
async function concluirContrato(
  supabaseAdmin: SupabaseClient,
  logStep: StepLogger,
  contractId: string,
  apiKey: string | undefined,
  docId: string,
  docData: DocumentoPayload | null,
): Promise<void> {
  const bytes = await baixarPdfAssinado(apiKey, docId, docData?.files?.signed, logStep)
  let path: string | null = null
  if (bytes) {
    path = `assinados/${contractId}-${Date.now()}.pdf`
    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: 'application/pdf', upsert: false })
    if (upErr) {
      await logStep('download_pdf', 'falha', `Upload do PDF: ${upErr.message}`)
      path = null
    }
  }

  const { error: cErr } = await supabaseAdmin
    .from('contratos')
    .update({ status: 'ASSINADO', signed_at: new Date(), signed_pdf_url: path })
    .eq('id', contractId)
  if (cErr) {
    await logStep('conclusao_documento', 'falha', `Update contrato: ${cErr.message}`)
    return
  }
  await logStep(
    'conclusao_documento',
    'sucesso',
    `Contrato ASSINADO (PDF ${path || 'indisponível'})`,
  )

  // Mensalidades: falha deixa o contrato em ASSINADO com log do erro.
  try {
    const { data: contratoRow, error: cFetchErr } = await supabaseAdmin
      .from('contratos')
      .select(
        'id, numero_contrato, cliente_id, valor_ciclo, duracao_ciclo, data_inicio, conta_id, cliente:profiles(name)',
      )
      .eq('id', contractId)
      .single()
    if (cFetchErr || !contratoRow) {
      throw new Error(
        `Contrato não localizado ao gerar mensalidades: ${cFetchErr?.message || 'linha ausente'}`,
      )
    }
    const contratoFinanceiro: ContratoFinanceiroInput = {
      id: contratoRow.id,
      numero_contrato: contratoRow.numero_contrato,
      cliente_id: contratoRow.cliente_id,
      clienteNome: contratoRow.cliente?.name ?? null,
      valor_ciclo: contratoRow.valor_ciclo,
      duracao_ciclo: contratoRow.duracao_ciclo,
      data_inicio: contratoRow.data_inicio,
      conta_id: contratoRow.conta_id,
    }
    const resultado = await gerarMensalidadesContrato(supabaseAdmin, contratoFinanceiro)
    if (!resultado.ok) throw new Error(resultado.message || 'Falha ao gerar mensalidades')
    const { error: fErr } = await supabaseAdmin
      .from('contratos')
      .update({ status: 'FINANCEIRO' })
      .eq('id', contractId)
    if (fErr) throw fErr
    await logStep('geracao_mensalidades', 'sucesso', 'Mensalidades geradas — status FINANCEIRO')
  } catch (finErr: any) {
    console.error(
      `autentique-webhook: falha ao gerar mensalidades do contrato ${contractId}:`,
      finErr?.message,
    )
    await logStep('geracao_mensalidades', 'falha', finErr?.message)
  }
}

/** Conclui o ADITIVO: PDF assinado no bucket + Assinado + signed_at + PDF. */
async function concluirAditivo(
  supabaseAdmin: SupabaseClient,
  logStep: StepLogger,
  additiveId: string,
  apiKey: string | undefined,
  docData: DocumentoPayload | null,
): Promise<void> {
  const docId = String(docData?.id || '') || null
  if (!docId) {
    await logStep('conclusao_documento', 'falha', 'Aditivo sem id de documento no payload')
    return
  }
  const bytes = await baixarPdfAssinado(apiKey, docId, docData?.files?.signed, logStep)
  let signedPath: string | null = null
  if (bytes) {
    signedPath = `assinados/aditivo-${additiveId}-${Date.now()}.pdf`
    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(signedPath, bytes, { contentType: 'application/pdf', upsert: false })
    if (upErr) {
      await logStep('download_pdf', 'falha', `Upload do PDF: ${upErr.message}`)
      signedPath = null
    }
  }
  const { error: aErr } = await supabaseAdmin
    .from('contract_additives')
    .update({ status: 'Assinado', signed_at: new Date(), signed_pdf_url: signedPath })
    .eq('id', additiveId)
  if (aErr) await logStep('conclusao_documento', 'falha', `Update aditivo: ${aErr.message}`)
  else await logStep('conclusao_documento', 'sucesso', `Aditivo Assinado (PDF ${signedPath})`)
}
