// Edge function: cria documentos na Autentique para o módulo de contratos.
// Tipos suportados: 'contrato', 'cancelamento', 'termo_responsabilidade' (Rodada 2)
// e 'aditivo' (Rodada 2 — assinatura do Termo Aditivo, mesma ordem de signatários).
// Autenticação: JWT válido (usuário admin/master). A API key vive SOMENTE no secret
// AUTENTIQUE_API_KEY — nunca no banco nem no frontend.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  autentiqueCreateDocument,
  cleanDoc,
  findSignerByDocument,
  montarOperationsCreateDocument,
  nomeArquivoPdf,
  type AutentiqueMutationResult,
  type AutentiqueSignerInput,
} from '../_shared/autentique.ts'
import { construirPdfTexto } from '../_shared/pdf-minimo.ts'
import { requireAdmin } from '../_shared/auth.ts'
import { enviarEmailAssinatura } from '../_shared/email-assinatura.ts'

const SYSTEM_DATA_ID = '00000000-0000-0000-0000-000000000001'

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-webhook-secret',
}

type LogStatus = 'sucesso' | 'falha'

/** Grava uma etapa do fluxo em integration_logs (falha silenciosa — o log
 * nunca quebra o fluxo principal). `client` é o cliente com service role
 * (a RLS da tabela aceita admin/master, mas aqui gravamos sempre). */
function makeStepLogger(
  supabaseAdmin: ReturnType<typeof createClient>,
  userId: string | undefined,
  contractId: string | null,
  flowType: string,
) {
  return async (step: string, status: LogStatus, errorMessage?: string | null) => {
    try {
      const msg = errorMessage
        ? String(errorMessage).replace(/\s+/g, ' ').trim().slice(0, 500)
        : null
      await supabaseAdmin.from('integration_logs').insert({
        user_id: userId ?? null,
        contract_id: contractId,
        flow_type: flowType,
        step,
        status,
        error_message: msg,
      })
    } catch (e) {
      console.warn('autentique-create-document: falha ao gravar log', step, e)
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const admin = await requireAdmin(req)
  if (admin.response) return admin.response

  try {
    const apiKey = Deno.env.get('AUTENTIQUE_API_KEY')
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'Integração Autentique não configurada (AUTENTIQUE_API_KEY)' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const { contract_id, document_type = 'contrato', content, additive_id } = await req.json()
    if (!contract_id) {
      return new Response(JSON.stringify({ error: 'contract_id é obrigatório' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (
      !['contrato', 'cancelamento', 'termo_responsabilidade', 'aditivo'].includes(document_type)
    ) {
      return new Response(JSON.stringify({ error: 'document_type inválido' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (document_type === 'aditivo' && !additive_id) {
      return new Response(JSON.stringify({ error: 'additive_id é obrigatório para aditivo' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Cliente Supabase com o JWT do usuário (RLS aplicada).
    const authHeader = req.headers.get('Authorization') || ''
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    )
    // Cliente com service role para gravar status/amarração e invocar send-email.
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    // Logs por etapa em integration_logs (server-side, mesma tabela do
    // frontend; RLS admin/master — aqui gravamos com service role).
    const flowType =
      document_type === 'aditivo'
        ? 'aditivo_assinaturas'
        : document_type === 'cancelamento' || document_type === 'termo_responsabilidade'
          ? 'cancelamento_assinaturas'
          : 'contrato_assinaturas'
    const logStep = makeStepLogger(supabaseAdmin, admin.userId, contract_id, flowType)
    await logStep('chamada_recebida', 'sucesso')

    // Contrato + cliente (CONTRATANTE). No aditivo, o termo gravado vem de
    // contract_additives e o signatário CONTRATANTE é o cliente do contrato.
    let aditivo: any = null
    if (document_type === 'aditivo') {
      const { data: aditivoRow, error: aditivoError } = await supabase
        .from('contract_additives')
        .select('id, contract_id, title, additive_number, content, status')
        .eq('id', additive_id)
        .single()
      if (aditivoError || !aditivoRow) {
        await logStep('gravacao_signatarios', 'falha', 'Aditivo não encontrado')
        return new Response(JSON.stringify({ error: 'Aditivo não encontrado' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      if (aditivoRow.contract_id !== contract_id) {
        await logStep('gravacao_signatarios', 'falha', 'Aditivo não pertence ao contrato informado')
        return new Response(
          JSON.stringify({ error: 'Aditivo não pertence ao contrato informado' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          },
        )
      }
      aditivo = aditivoRow
    }

    const { data: contrato, error: contratoError } = await supabase
      .from('contratos')
      .select(
        'id, numero_contrato, cliente_id, testemunha_contratante_nome, testemunha_contratante_cpf, testemunha_contratante_email, testemunha_contratada_nome, testemunha_contratada_cpf, testemunha_contratada_email, profiles:cliente_id(name, email, cpf_cnpj)',
      )
      .eq('id', contract_id)
      .single()
    if (contratoError || !contrato) {
      await logStep('chamada_autentique', 'falha', 'Contrato não encontrado no banco')
      return new Response(JSON.stringify({ error: 'Contrato não encontrado' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    await logStep('gravacao_signatarios', 'sucesso')

    // Signatário padrão da CONTRATADA e nome do documento, em system_data.integrations.
    const { data: systemData } = await supabase
      .from('system_data')
      .select('integrations')
      .eq('id', SYSTEM_DATA_ID)
      .single()
    const integrations = (systemData?.integrations as Record<string, any>) || {}

    const signerName = integrations.autentique_signer_name as string | undefined
    const signerDoc = integrations.autentique_signer_cpf_cnpj as string | undefined
    const signerEmail = integrations.autentique_signer_email as string | undefined
    const templateName = (integrations.autentique_templates as Record<string, string>)?.[
      document_type
    ]

    const cliente = (contrato as any).profiles as { name?: string; cpf_cnpj?: string } | null
    const docName =
      templateName ||
      (document_type === 'contrato'
        ? `Contrato ${contrato.numero_contrato}`
        : document_type === 'cancelamento'
          ? `Termo de Cancelamento — ${contrato.numero_contrato}`
          : document_type === 'aditivo'
            ? `Termo Aditivo Nº ${aditivo?.additive_number || ''} — ${contrato.numero_contrato}`
            : `Termo de Responsabilidade — ${contrato.numero_contrato}`)

    /** Content do banco (contratos.content / contract_additives.content) quando
     * o request não o trouxe (fluxo principal — o frontend não o envia). */
    const carregarContentDoBanco = async (): Promise<string | null> => {
      try {
        if (document_type === 'aditivo') {
          const { data } = await supabase
            .from('contract_additives')
            .select('content')
            .eq('id', additive_id)
            .single()
          return data?.content || null
        }
        const { data } = await supabase
          .from('contratos')
          .select('content')
          .eq('id', contract_id)
          .single()
        return data?.content || null
      } catch (e) {
        console.warn('autentique-create-document: falha ao carregar content do banco', e)
        return null
      }
    }

    // ===== Signatários na ordem CONTRATADA (1) → CONTRATANTE (2) =====
    // 1) CONTRATADA: dados de system_data.integrations (busca signatário por CPF/CNPJ
    //    para não duplicar cadastro na Autentique).
    const montarSigner = async (nome: string, email: string | undefined, doc: string) => {
      if (doc) {
        const existente = await findSignerByDocument(apiKey, doc)
        if (existente) return { id: existente.id, action: 'SIGN' as const }
        // Formato vigente do SignerInput: CPF vai em configs.cpf (campo
        // docs:[{number}] não existe mais — causa HTTP 500 genérico).
        return { action: 'SIGN' as const, name: nome, email, configs: { cpf: doc } }
      }
      // Sem CPF/CNPJ: cria signatário novo identificado por nome + e-mail.
      return { action: 'SIGN' as const, name: nome, email }
    }

    // Signatários: no aditivo, as linhas de contract_signers com
    // contract_additive_id = aditivo (criadas nesta chamada quando ainda não
    // existem). Nos contratos, a fonte é a guia Signatários (contract_signers,
    // com profiles). Fallback (legado): CONTRATADA de system_data + CONTRATANTE.
    let signersQuery = supabase
      .from('contract_signers')
      .select('id, order_index, profiles(name, email, cpf_cnpj)')
      .eq('contract_id', contract_id)
    if (document_type === 'aditivo') {
      signersQuery = signersQuery.eq('contract_additive_id', additive_id)
    } else {
      signersQuery = signersQuery.is('contract_additive_id', null)
    }
    const { data: dbSigners } = await signersQuery.order('order_index')

    const signers: AutentiqueSignerInput[] = []
    if ((dbSigners || []).length > 0) {
      for (const row of dbSigners || []) {
        const p = (row as any).profiles as {
          name?: string
          email?: string
          cpf_cnpj?: string
        } | null
        if (!p?.name) continue
        signers.push(await montarSigner(p.name, p.email, cleanDoc(p.cpf_cnpj)))
      }
    }
    if (signers.length === 0) {
      // Fallback legado — comportamento anterior à guia Signatários.
      if (!signerName || !signerDoc) {
        return new Response(
          JSON.stringify({
            error: 'Signatário da CONTRATADA não configurado (Configurações > Assinaturas)',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
      signers.push(await montarSigner(signerName, signerEmail, signerDoc))
      const clienteDoc = cleanDoc(cliente?.cpf_cnpj)
      if (!cliente?.name || !clienteDoc) {
        return new Response(
          JSON.stringify({ error: 'Cliente sem nome ou CPF/CNPJ para assinar (CONTRATANTE)' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
      signers.push(await montarSigner(cliente.name, (cliente as any).email, clienteDoc))
    }

    // ===== Testemunhas do contrato — APÓS as partes =====
    // Os 6 campos testemunha_* de contratos (CONTRATANTE e CONTRATADA). Sem
    // nome, a testemunha daquela posição não entra no documento. A testemunha
    // SEM cadastro (profile_id nulo) é aceita em contract_signers.
    const montarTestemunha = (
      nome: string | null | undefined,
      email: string | null | undefined,
      cpf: string | null | undefined,
      ordem: number,
    ) => {
      const nomeLimpo = (nome || '').trim()
      if (!nomeLimpo) return null
      const doc = cleanDoc(cpf)
      const signer: AutentiqueSignerInput = doc
        ? {
            action: 'SIGN_AS_A_WITNESS' as const,
            name: nomeLimpo,
            email: email || undefined,
            configs: { cpf: doc },
          }
        : { action: 'SIGN_AS_A_WITNESS' as const, name: nomeLimpo, email: email || undefined }
      return {
        signer,
        row: {
          role: 'Testemunha',
          order_index: ordem,
          email: email || null,
          nome: nomeLimpo,
          cpf: doc,
        },
      }
    }

    const testemunhasDef = [
      montarTestemunha(
        (contrato as any).testemunha_contratante_nome,
        (contrato as any).testemunha_contratante_email,
        (contrato as any).testemunha_contratante_cpf,
        100,
      ),
      montarTestemunha(
        (contrato as any).testemunha_contratada_nome,
        (contrato as any).testemunha_contratada_email,
        (contrato as any).testemunha_contratada_cpf,
        101,
      ),
    ].filter(Boolean) as {
      signer: AutentiqueSignerInput
      row: { role: string; order_index: number; email: string | null; nome: string; cpf: string }
    }[]

    // Quantidade de assinaturas de PARTES no array enviado à Autentique — as
    // testemunhas vêm depois (order_index 100/101), então updates[partesCount+j].
    const partesCount = signers.length
    for (const t of testemunhasDef) {
      signers.push(t.signer)
    }

    // ===== Criação do documento =====
    // O conteúdo vem do banco (persistContrato grava antes da chamada) ou do
    // corpo pequeno do request (termos de cancelamento/responsabilidade,
    // aditivos). O PDF é gerado aqui e enviado multipart à Autentique.
    const text = htmlToPlainText(content || (await carregarContentDoBanco()) || docName)
    const pdfBytes = construirPdfTexto(docName, text)
    // Total de e-mails de assinatura que falharam (informado ao frontend no response).
    let emailsFalhaCount = 0
    // Log do payload EXATO ANTES da chamada: operations completas (query +
    // variables, sem o binário do PDF) + nome/tamanho/primeiros bytes do arquivo.
    const operations = montarOperationsCreateDocument(docName, signers, false)
    const pdfHead = Array.from(pdfBytes.slice(0, 8))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')
    await logStep(
      'chamada_autentique',
      'sucesso',
      `formato=multipart; operations=${operations}; arquivo="${nomeArquivoPdf(docName)}"; bytes=${pdfBytes.length}; head=${pdfHead}`,
    )
    const {
      result: res,
      httpStatus,
      errorBody,
      respostaCompleta,
      operationsEnviadas,
    } = await autentiqueCreateDocument(apiKey, docName, signers, pdfBytes, false)
    if (httpStatus || !res) {
      // Log de falha com o status HTTP, o corpo COMPLETO da resposta da
      // Autentique e o corpo EXATO enviado (operations) — essenciais para
      // diagnosticar contra a resposta real.
      const msg = errorBody || `Autentique HTTP ${httpStatus}: sem corpo`
      await logStep('chamada_autentique', 'falha', msg)
      if (respostaCompleta) {
        await logStep('resultado_integracao', 'falha', `resposta=${respostaCompleta}`)
      }
      if (operationsEnviadas) {
        await logStep('resultado_integracao', 'falha', `operations_enviadas=${operationsEnviadas}`)
      }
      await logStep('resultado_integracao', 'falha', msg)
      return new Response(JSON.stringify({ error: msg }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (res.errors?.length) {
      const msg = `Autentique: ${res.errors.map((e) => e.message).join('; ')}`
      await logStep('resultado_integracao', 'falha', msg)
      return new Response(JSON.stringify({ error: msg }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const doc = res.data?.createDocument
    if (!doc) {
      await logStep('resultado_integracao', 'falha', 'Autentique não retornou o documento')
      return new Response(JSON.stringify({ error: 'Autentique não retornou o documento' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    await logStep(
      'resultado_integracao',
      'sucesso',
      `Documento ${doc.name} (public_id ${doc.public_id})`,
    )

    // ===== Persistência por tipo de documento =====
    // contrato: contract_signers + autentique_public_id em contratos
    // aditivo: contract_signers (contract_additive_id) + status no aditivo
    // cancelamento / termo_responsabilidade: contract_cancel_documents (Rodada 2)
    if (document_type === 'contrato') {
      const updates = doc.signatures || []

      // ===== Testemunhas: gravar em contract_signers APÓS as partes (ordem
      // 100/101), sem perfil cadastrado — role livre e profile_id nulo são
      // aceitos; é o que permite testemunha de fora da plataforma.
      if (testemunhasDef.length > 0) {
        const { error: insTError } = await supabaseAdmin.from('contract_signers').insert(
          testemunhasDef.map((t) => ({
            contract_id,
            profile_id: null,
            role: t.row.role,
            order_index: t.row.order_index,
            status: 'Pendente',
          })),
        )
        if (insTError) throw insTError
      }

      // Persiste public_id/signature_id nas linhas de signatários. Somente as
      // linhas do CONTRATO — as do aditivo têm contract_additive_id. O array
      // `signatures` da Autentique está na MESMA ordem do array `signers`
      // enviado: para parear corretamente (as testemunhas têm order_index
      // 100/101, acima das partes), alinhamos por ordem de envio, contando as
      // assinaturas de testemunha a partir de partesCount.
      const { data: rows } = await supabaseAdmin
        .from('contract_signers')
        .select('id, order_index, profile_id, profiles(name, email)')
        .eq('contract_id', contract_id)
        .is('contract_additive_id', null)
        .order('order_index')

      // E-mail/nome das testemunhas (sem perfil em contract_signers): mapa
      // order_index → dados vindos dos campos testemunha_* do contrato.
      const testemunhaPorOrdem = new Map(testemunhasDef.map((t) => [t.row.order_index, t.row]))

      // updates[0..partesCount-1] = partes; updates[partesCount+j] = testemunha j
      // (em testemunhasDef, que segue a mesma ordem do array enviado).
      const ordemRows = (rows || []) as any[]
      for (let i = 0; i < ordemRows.length; i++) {
        const row = ordemRows[i]
        const ehTestemunha = row.profile_id == null && testemunhaPorOrdem.has(row.order_index)
        const idx = ehTestemunha
          ? partesCount + testemunhasDef.findIndex((t) => t.row.order_index === row.order_index)
          : ordemRows.filter(
              (r) =>
                !(r.profile_id == null && testemunhaPorOrdem.has(r.order_index)) &&
                ordemRows.indexOf(r) < i,
            ).length
        const sig = updates[idx]
        await supabaseAdmin
          .from('contract_signers')
          .update({
            autentique_public_id: doc.public_id,
            autentique_signature_id: sig?.public_id || null,
            signature_url: sig?.link?.short_link || null,
          })
          .eq('id', row.id)
      }

      // Etapas 2–3 do fluxo: amarração para o webhook + status ASSINATURAS.
      await supabaseAdmin
        .from('contratos')
        .update({
          autentique_public_id: doc.public_id,
          pending_autentique_docs: {
            docs: [
              {
                public_id: doc.public_id,
                name: doc.name,
                document_type,
                created_at: new Date().toISOString(),
              },
            ],
          },
          status: 'ASSINATURAS',
        })
        .eq('id', contract_id)

      // E-mails com o link de assinatura para cada signatário da guia
      // (falha de envio não desfaz a coleta — loga e segue). Testemunha (sem
      // perfil): e-mail e nome vêm dos campos testemunha_* do contrato —
      // mesmo pareamento por índice de envio do loop de updates acima.
      const emailsFalha: string[] = []
      for (let i = 0; i < ordemRows.length; i++) {
        const row = ordemRows[i] as any
        const p = row.profiles || {}
        const t = row.profile_id == null ? testemunhaPorOrdem.get(row.order_index) : undefined
        const email = t
          ? t.email
          : p.email || (row.profile_id === (cliente as any)?.id ? (cliente as any)?.email : null)
        const nomeDestinatario = p.name || t?.nome || ''
        const ehTestemunha = row.profile_id == null && testemunhaPorOrdem.has(row.order_index)
        const idx = ehTestemunha
          ? partesCount + testemunhasDef.findIndex((tt) => tt.row.order_index === row.order_index)
          : ordemRows.filter(
              (r) =>
                !(r.profile_id == null && testemunhaPorOrdem.has(r.order_index)) &&
                ordemRows.indexOf(r) < i,
            ).length
        const falha = await enviarEmailAssinatura(supabaseAdmin, doc.name, {
          email,
          nome: nomeDestinatario,
          link: updates[idx]?.link?.short_link,
        })
        if (falha) emailsFalha.push(falha)
      }
      if (emailsFalha.length) {
        console.error('autentique-create-document: falha ao enviar e-mails para', emailsFalha)
        await logStep('envio_emails', 'falha', `Falha no envio para: ${emailsFalha.join(', ')}`)
      } else {
        await logStep('envio_emails', 'sucesso')
      }
      emailsFalhaCount = emailsFalha.length
    } else if (document_type === 'aditivo') {
      const updates = doc.signatures || []
      // Signatários do aditivo: reusa as linhas já criadas para o aditivo
      // (reenvio) ou cria a partir do padrão dos contratos — CONTRATADA (1)
      // → CONTRATANTE (2), status Pendente, viewed_at/signed_at nulos.
      let rows: any[] = (dbSigners || []) as any[]
      if (rows.length === 0) {
        const { data: inserted, error: insErr } = await supabaseAdmin
          .from('contract_signers')
          .insert([
            {
              contract_id,
              contract_additive_id: additive_id,
              profile_id: null,
              role: 'Contratado',
              order_index: 0,
              status: 'Pendente',
            },
            {
              contract_id,
              contract_additive_id: additive_id,
              profile_id: (cliente as any)?.id ?? null,
              role: 'Contratante',
              order_index: 1,
              status: 'Pendente',
            },
          ])
          .select('id, order_index, profile_id, profiles(name, email)')
        if (insErr) throw insErr
        rows = (inserted || []) as any[]
      }

      // Links e IDs públicos da Autentique em cada signatário, em ordem.
      for (let i = 0; i < rows.length; i++) {
        const sig = updates[i]
        await supabaseAdmin
          .from('contract_signers')
          .update({
            autentique_public_id: doc.public_id,
            autentique_signature_id: sig?.public_id || null,
            signature_url: sig?.link?.short_link || null,
          })
          .eq('id', rows[i].id)
      }

      // Amarração para o webhook + status do aditivo em assinatura.
      const { error: adErr } = await supabaseAdmin
        .from('contract_additives')
        .update({ status: 'ASSINATURAS' })
        .eq('id', additive_id)
      if (adErr) throw adErr

      // E-mails com o link de assinatura para cada signatário (mesmo padrão
      // dos contratos; falha de envio não desfaz a coleta).
      const emailsFalha: string[] = []
      for (let i = 0; i < rows.length; i++) {
        const row: any = rows[i]
        const p = row.profiles || {}
        const email =
          p.email || (row.profile_id === (cliente as any)?.id ? (cliente as any)?.email : null)
        const falha = await enviarEmailAssinatura(supabaseAdmin, doc.name, {
          email,
          nome: p.name,
          link: updates[i]?.link?.short_link,
        })
        if (falha) emailsFalha.push(falha)
      }
      if (emailsFalha.length) {
        console.error('autentique-create-document: falha ao enviar e-mails para', emailsFalha)
        await logStep('envio_emails', 'falha', `Falha no envio para: ${emailsFalha.join(', ')}`)
      } else {
        await logStep('envio_emails', 'sucesso')
      }
      emailsFalhaCount = emailsFalha.length
    } else {
      // Registro do termo de cancelamento/responsabilidade, dedup por (contract_id, type).
      await supabase.from('contract_cancel_documents').upsert(
        {
          contract_id,
          document_type,
          autentique_public_id: doc.public_id,
          status: 'pendente',
        },
        { onConflict: 'contract_id,document_type' },
      )
    }

    return new Response(
      JSON.stringify({
        ok: true,
        public_id: doc.public_id,
        name: doc.name,
        emails_falha: emailsFalhaCount,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    )
  } catch (e) {
    console.error('autentique-create-document error:', e)
    // Log de falha na etapa final — best effort: usa o corpo já lido quando
    // possível (logStep pode não existir se a falha foi antes da sua criação).
    try {
      const msg = e instanceof Error ? e.message : 'Erro interno'
      const adminClient = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      )
      await adminClient.from('integration_logs').insert({
        user_id: admin?.userId ?? null,
        contract_id: null,
        flow_type: 'contrato_assinaturas',
        step: 'resultado_integracao',
        status: 'falha',
        error_message: msg.replace(/\s+/g, ' ').trim().slice(0, 500),
      })
    } catch (logErr) {
      console.warn('autentique-create-document: falha ao gravar log no catch', logErr)
    }
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : 'Erro interno' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }
})
