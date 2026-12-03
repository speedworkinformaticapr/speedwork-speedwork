// Envio do e-mail de assinatura (link da Autentique) — compartilhado pelos
// ramos 'contrato' e 'aditivo' da edge function autentique-create-document.
// A falha de envio NÃO desfaz a coleta: apenas entra em emailsFalha (log).

export interface DadosEmailAssinatura {
  email: string | null | undefined
  nome: string | null | undefined
  link: string | null | undefined
}

/** Envia o e-mail de assinatura; devolve o e-mail em caso de falha, senão null. */
export async function enviarEmailAssinatura(
  supabaseAdmin: {
    functions: { invoke: (name: string, opts: { body: unknown }) => Promise<{ error: unknown }> }
  },
  docName: string,
  d: DadosEmailAssinatura,
): Promise<string | null> {
  if (!d.email || !d.link) return null
  const nome = d.nome || ''
  const { error } = await supabaseAdmin.functions.invoke('send-email', {
    body: {
      type: 'custom',
      email: d.email,
      subject: `Assinatura pendente — ${docName}`,
      html: `<p>Olá <strong>${nome}</strong>,</p><p>Você tem um documento para assinar: <strong>${docName}</strong>.</p><p>Acesse o link da Autentique para assinar:</p><p style="text-align:center;margin:24px 0;"><a href="${d.link}" style="background-color:#4f46e5;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">Assinar documento</a></p><p>Se o botão não funcionar, copie e cole este endereço no navegador:<br>${d.link}</p>`,
    },
  })
  return error ? d.email : null
}
