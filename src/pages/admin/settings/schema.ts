import * as z from 'zod'

// Recusa valores "data:" (base64 colado): imagens embutidas em base64
// quebram o logo nos e-mails de autenticação e estouram o limite de
// tamanho do Gmail — o arquivo deve ser enviado ao Storage (Galeria).
const nonDataImage = (label: string) =>
  z
    .string()
    .optional()
    .refine((v) => !v || !v.startsWith('data:'), {
      message: `${label}: não é permitido colar imagem embutida (base64/data:). Use o botão "Selecionar da Galeria" para enviar o arquivo ao Storage e salvar a URL.`,
    })

export const systemDataSchema = z.object({
  platform_name: z.string().optional(),
  slogan: z.string().optional(),
  login_bg_image_url: z.string().optional(),
  login_title: z.string().optional(),
  login_subtitle: z.string().optional(),
  login_impact_text: z.string().optional(),
  logo_url: nonDataImage('URL da Logo'),
  browser_icon_url: nonDataImage('URL do Ícone do Navegador (Favicon)'),
  menu_logo_size: z.coerce.number().optional(),
  active_theme: z.string().optional(),
  razao_social: z.string().optional(),
  cnpj: z.string().optional(),
  show_cnpj: z.boolean().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  mobile: z.string().optional(),
  address_street: z.string().optional(),
  address_number: z.string().optional(),
  address_complement: z.string().optional(),
  address_city: z.string().optional(),
  address_state: z.string().optional(),
  address_zip: z.string().optional(),
  responsible_name: z.string().optional(),
  responsible_cpf: z.string().optional(),
  responsible_role: z.string().optional(),
  responsible_email: z.string().optional(),
  responsible_phone: z.string().optional(),
  business_hours: z.string().optional(),
  scheduling_interval_minutes: z.coerce.number().optional(),
  quote_validity_days: z.coerce.number().optional(),
  records_per_page: z.coerce.number().optional(),
  session_lifetime: z.coerce.number().optional(),
  dark_mode: z.boolean().optional(),
  language: z.string().optional(),
  libras_enabled: z.boolean().optional(),
  footer_icon_size: z.coerce.number().optional(),
  short_description: z.string().max(80, 'Máximo de 80 caracteres').optional(),
  terms_uso: z.string().optional(),
  terms_lgpd: z.string().optional(),
  terms_cookies: z.string().optional(),
  quote_footer_text: z.string().optional(),
  footer_links: z.any().optional(),

  // Preferências
  ai_context: z.string().optional(),
  show_contact_bar: z.boolean().optional(),
  two_factor_auth: z.boolean().optional(),
  two_factor_method: z.string().optional(),

  // Redes sociais e Acessibilidade/Widgets
  instagram: z.string().optional(),
  facebook: z.string().optional(),
  youtube: z.string().optional(),
  accessibility_enabled: z.boolean().optional(),
  cookie_consent_enabled: z.boolean().optional(),
  whatsapp_enabled: z.boolean().optional(),
  whatsapp_number: z.string().optional(),

  // Integrações Externas
  active_payment_gateway: z.string().optional(),
  payment_environment: z.string().optional(),
  stripe_public_key: z.string().optional(),
  stripe_secret_key: z.string().optional(),
  stripe_webhook_secret: z.string().optional(),
  stripe_pix_enabled: z.boolean().optional(),
  stripe_pass_fees_to_customer: z.boolean().optional(),
  stripe_card_fee_percentage: z.coerce.number().optional(),
  stripe_card_fee_fixed: z.coerce.number().optional(),
  asaas_production_key: z.string().optional(),
  asaas_sandbox_key: z.string().optional(),
  asaas_webhook_secret: z.string().optional(),
  asaas_payment_environment: z.string().optional(),
  google_maps_key: z.string().optional(),
  google_place_id: z.string().optional(),
  openai_environment: z.string().optional(),
  openai_api_key_test: z.string().optional(),
  openai_api_key_production: z.string().optional(),
  blog_ai_model: z.string().optional(),
  recaptcha_site_key: z.string().optional(),
  recaptcha_secret_key: z.string().optional(),
  smtp_key: z.string().optional(),
  smtp_sender_email: z.string().optional(),
  correios_token: z.string().optional(),
  mercadolivre_token: z.string().optional(),
  autentique_webhook_secret: z.string().optional(),
})

export type SystemDataFormValues = z.infer<typeof systemDataSchema>
