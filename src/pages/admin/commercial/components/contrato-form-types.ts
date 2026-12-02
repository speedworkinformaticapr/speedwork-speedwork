/** Tipos compartilhados entre as seções de campos do formulário de contrato. */

export interface ClientInfo {
  id: string
  nome: string
  /** CNPJ (ou CPF) do cadastro — usado na busca do combobox e no preenchimento automático. */
  cnpj?: string | null
  endereco?: string | null
  email?: string | null
}

export interface Conta {
  id: string
  codigo_estrutural: string
  nome: string
}

export interface Sla {
  id: string
  name: string
}

export interface Servico {
  id: string
  title: string
  monthly_value: number | null
  semiannual_value: number | null
  annual_value: number | null
  avulso_value: number | null
}

export interface SignatarioNovo {
  profile_id: string
  role: string
  /** CPF do signatário (preenchido do cadastro ao escolher no combobox; com máscara). */
  cpf?: string
}
