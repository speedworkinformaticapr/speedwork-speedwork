// Testemunhas do contrato (CONTRATANTE e CONTRATADA). Gravadas em contratos
// (testemunha_contratante_* / testemunha_contratada_*). No documento impresso e
// no termo aditivo a testemunha aparece pelo E-MAIL usado na assinatura
// Autentique (cai para o nome quando não há e-mail); sem testemunha escolhida,
// vale a testemunha padrão da Speedwork (CONTRATADA.testemunhas).
import { CONTRATADA } from './contract-speedwork'

export interface Testemunha {
  nome: string
  cpf?: string | null
  email?: string | null
}

/** Rótulo exibido no documento: e-mail da testemunha; sem e-mail, o nome. */
export function rotuloTestemunha(t: Testemunha): string {
  const email = t.email?.trim()
  return email ? email : t.nome
}

/**
 * Duas testemunhas do documento (uma por parte). Cada posição usa a testemunha
 * escolhida no contrato; se não houver, cai para a testemunha padrão da
 * Speedwork de mesma posição.
 */
export function testemunhasDoDocumento(
  contratante?: Testemunha | null,
  contratada?: Testemunha | null,
): Testemunha[] {
  const padrao = CONTRATADA.testemunhas
  const escolhidas = [contratante, contratada]
  return escolhidas.map((t, i) => {
    if (t && t.nome?.trim()) return { nome: t.nome, cpf: t.cpf ?? null, email: t.email ?? null }
    const p = padrao[i] ?? padrao[0]
    return { nome: p.nome, cpf: p.cpf, email: null }
  })
}
