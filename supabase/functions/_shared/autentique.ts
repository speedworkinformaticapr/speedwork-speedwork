// Integração Autentique (contratos): GraphQL + helpers compartilhados pelas
// edge functions autentique-create-document e autentique-webhook.

export interface AutentiqueSignerInput {
  id?: string
  /** 'SIGN' = parte que assina, 'AGREE' = acordou, 'SIGN_AS_A_WITNESS' = testemunha. */
  action?: 'SIGN' | 'AGREE' | 'SIGN_AS_A_WITNESS'
  name?: string
  email?: string
  /** CPF/CNPJ do signatário — validado pela Autentique via configs.cpf. */
  configs?: { cpf?: string }
}

/** Resposta da Autentique usa snake_case. public_id existe APENAS em
 * signatures[] (nível do signatário) — no Document o identificador é id. */
export interface AutentiqueMutationResult {
  data?: {
    createDocument?: {
      id: string
      name: string
      signatures: {
        public_id?: string
        status?: string
        link?: { short_link?: string }
      }[]
    }
  }
  errors?: { message: string }[]
}

const AUTENTIQUE_API_URL = 'https://api.autentique.com.br/v2/graphql'

/**
 * Chama a API GraphQL da Autentique. A mutation createDocument EXIGE upload de
 * arquivo (file: Upload!) e por isso é multipart (spec graphql-multipart-request);
 * demais operações (queries e mutations sem arquivo) são JSON puro.
 */
export async function autentiqueGraphQL<T = AutentiqueMutationResult>(
  apiKey: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(AUTENTIQUE_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Autentique HTTP ${res.status}: ${text.slice(0, 300)}`)
  }
  return (await res.json()) as T
}

/** Nome do arquivo enviado no multipart (sanitizado, sem caracteres especiais). */
export function nomeArquivoPdf(documentName: string): string {
  return `${
    documentName
      .replace(/[^\p{L}\p{N} -]/gu, '')
      .trim()
      .slice(0, 80) || 'documento'
  }.pdf`
}

/** Monta o corpo EXATO do campo "operations" do multipart (query + variables,
 * sem o binário do PDF) — usado pela chamada e pelo log de integração. */
export function montarOperationsCreateDocument(
  documentName: string,
  signers: AutentiqueSignerInput[],
  sandbox: boolean,
): string {
  // sandbox é ARGUMENTO da mutation (createDocument(sandbox: ...) — campo
  // sandbox NÃO existe em DocumentInput; enviá-lo causa HTTP 500 genérico).
  const sandboxArg = sandbox ? 'sandbox: true, ' : ''
  const query = `mutation CreateDocument($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!) {
    createDocument(${sandboxArg}document: $document, signers: $signers, file: $file) {
      id name refusable sortable created_at
      signatures { public_id name email created_at action { name } link { short_link } user { id name email } }
    }
  }`
  return JSON.stringify({
    query,
    variables: {
      document: { name: documentName },
      signers,
      file: null,
    },
  })
}

/**
 * Cria um documento na Autentique enviando o PDF via multipart (spec
 * graphql-multipart-request-spec): operations (query+variables com file: null),
 * map ({"file": ["variables.file"]}) e o campo "file" com o binário — é a única
 * forma documentada para createDocument; JSON puro com file null devolve 500.
 * A mutation usa o selection set EXATO da doc oficial (id no Document;
 * public_id/link.short_link apenas dentro de signatures[]) e o modo sandbox é
 * ARGUMENTO de createDocument (não existe campo sandbox em DocumentInput —
 * enviá-lo causa HTTP 500 genérico; public_id no nível do Document causa
 * "Cannot query field \"public_id\" on type \"Document\"").
 * Signer actions: SIGN / SIGN_AS_A_WITNESS. Em caso de erro devolve o status,
 * o corpo (truncado) da Autentique e o corpo EXATO enviado (operations —
 * query + variables, sem o binário do PDF) para o log de integração.
 */
export async function autentiqueCreateDocument(
  apiKey: string,
  documentName: string,
  signers: AutentiqueSignerInput[],
  pdf: Uint8Array,
  sandbox: boolean,
): Promise<{
  result?: AutentiqueMutationResult
  httpStatus?: number
  errorBody?: string
  respostaCompleta?: string
  operationsEnviadas?: string
}> {
  const operations = montarOperationsCreateDocument(documentName, signers, sandbox)
  const map = JSON.stringify({ file: ['variables.file'] })

  const form = new FormData()
  form.append('operations', operations)
  form.append('map', map)
  form.append(
    'file',
    new Blob([pdf as BlobPart], { type: 'application/pdf' }),
    nomeArquivoPdf(documentName),
  )

  const res = await fetch(AUTENTIQUE_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    body: form,
  })
  const text = await res.text().catch(() => '')
  if (!res.ok) {
    // O "Server Error" da Autentique quase sempre é payload malformado —
    // preservar status + corpo (truncado), o corpo COMPLETO da resposta e as
    // operations enviadas para o log de integração.
    return {
      httpStatus: res.status,
      errorBody: `Autentique HTTP ${res.status}: ${text.slice(0, 200) || 'sem corpo'}`,
      respostaCompleta: text.slice(0, 4000) || 'sem corpo',
      operationsEnviadas: operations,
    }
  }
  try {
    return { result: JSON.parse(text) as AutentiqueMutationResult, operationsEnviadas: operations }
  } catch {
    return {
      httpStatus: res.status,
      errorBody: `Autentique HTTP ${res.status}: resposta não-JSON`,
      respostaCompleta: text.slice(0, 4000) || 'sem corpo',
      operationsEnviadas: operations,
    }
  }
}

/**
 * Busca signatário existente na Autentique por CPF/CNPJ (evita duplicidade).
 * NUNCA lança: qualquer falha (HTTP 500 "Server Error", erro GraphQL, rede)
 * devolve null e a criação segue com configs.cpf — que identifica o signatário
 * na plataforma. O filtro legado docs:{number} não é mais aceito pela API v2
 * (devolve HTTP 500 genérico) e era lançado aqui, matando o fluxo ANTES do
 * upload do documento — causa do "Autentique HTTP 500" no Coletar Assinaturas.
 */
export async function findSignerByDocument(
  apiKey: string,
  docNumber: string,
): Promise<{ id: string; name?: string } | null> {
  const number = cleanDoc(docNumber)
  if (!number) return null
  try {
    const res = await autentiqueGraphQL<{
      data?: { signers?: { nodes?: { id: string; name?: string }[] } }
      errors?: { message: string }[]
    }>(
      apiKey,
      `query ($where: SignerWhereInput) {
        signers(where: $where, limit: 1) {
          nodes { id name }
        }
      }`,
      { where: { docs: { number } } },
    )
    if (res.errors?.length) return null
    return res.data?.signers?.nodes?.[0] || null
  } catch {
    return null
  }
}

export function cleanDoc(doc: string | null | undefined): string {
  return String(doc || '').replace(/\D/g, '')
}

/** Pega o ID do evento do webhook em qualquer formato de payload. */
export function extractEventId(payload: any): string | null {
  return payload?.event_id || payload?.eventId || payload?.id || payload?.webhook?.id || null
}

/** Tipos de evento que nos interessam: cada assinatura, cada visualização e a finalização. */
export const SIGNATURE_SIGNED_TYPES = ['SIGNATURE_SIGNED', 'DOCUMENT_SIGNED', 'SIGN_SIGNED']

/** Visualização do documento pelo signatário (viewed_at no aditivo). */
export const SIGNATURE_VIEWED_TYPES = ['SIGNATURE_VIEWED', 'DOCUMENT_VIEWED', 'SIGN_VIEWED']

export function isDocumentFinished(eventType: string): boolean {
  return eventType === 'DOCUMENT_FINISHED'
}
