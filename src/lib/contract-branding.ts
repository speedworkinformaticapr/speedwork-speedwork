// Identidade visual dos documentos de contrato (impressão/PDF e .docx):
// logo de branding e linha de copyright, com os dados vindos de system_data —
// os mesmos campos que alimentam a barra de copyright do site (Footer.tsx).
// A logo NUNCA é base64 colado: é URL do bucket storage/media, validada antes
// do uso (a regra do schema de system_data para e-mails vale aqui também).
import { supabase } from '@/lib/supabase/client'

/** Dados de branding usados no cabeçalho/rodapé de cada página. */
export interface ContractBranding {
  /** URL da logomarca (storage/media) ou null quando não há logo cadastrada. */
  logoUrl: string | null
  /** Campo de system_data de onde a URL da logo veio (ou o motivo de faltar). */
  logoCampo: string
  /** "© {ano} {plataforma}. Todos os direitos reservados. CNPJ: {cnpj} — …" */
  copyright: string
  /** Nome da plataforma (system_data.platform_name || razao_social). */
  plataforma: string
  cnpj: string
}

function montarCopyright(plataforma: string, cnpj: string): string {
  const ano = new Date().getFullYear()
  return `© ${ano} ${plataforma}. Todos os direitos reservados. CNPJ: ${cnpj} — Desenvolvido por: S4MD (www.s4md.com.br)`
}

/**
 * Carrega logo + copyright de system_data (mesma linha que alimenta o site).
 * Ordem da logo: logo_url → browser_icon_url → favicon_url (o que o Admin
 * usa na sidebar). Devolve logoUrl null e logoCampo explicativo quando não há
 * imagem de branding cadastrada.
 */
export async function carregarContractBranding(): Promise<ContractBranding> {
  try {
    const { data } = await supabase
      .from('system_data')
      .select('logo_url, browser_icon_url, favicon_url, platform_name, razao_social, cnpj')
      .limit(1)
      .maybeSingle()

    const campoLogo =
      (data?.logo_url && 'logo_url') ||
      (data?.browser_icon_url && 'browser_icon_url') ||
      (data?.favicon_url && 'favicon_url') ||
      ''
    const logoUrl = campoLogo ? ((data as any)[campoLogo] as string) : null

    // Descarta data: URI (base64 colado) — regra de branding do schema.
    const urlValida =
      logoUrl && !logoUrl.trim().toLowerCase().startsWith('data:') ? logoUrl.trim() : null

    const plataforma = data?.platform_name || data?.razao_social || 'Speedwork'
    const cnpj = data?.cnpj || '—'
    return {
      logoUrl: urlValida,
      logoCampo: urlValida ? campoLogo : 'sem imagem de branding em system_data',
      copyright: montarCopyright(plataforma, cnpj),
      plataforma,
      cnpj,
    }
  } catch {
    // Banco indisponível: sem logo e com os valores de fallback do site.
    return {
      logoUrl: null,
      logoCampo: 'system_data indisponível',
      copyright: montarCopyright('Speedwork', '—'),
      plataforma: 'Speedwork',
      cnpj: '—',
    }
  }
}
