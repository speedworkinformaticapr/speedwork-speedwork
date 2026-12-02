-- Rodada 2 Aditivos: assinatura eletrônica (Autentique) para TERMOS ADITIVOS
-- (e infraestrutura para anexos assináveis isolados).
-- 1) contract_signers: vínculo opcional com aditivo (null = fluxo de contrato
--    intacto; preenchido = signatário do termo aditivo).
-- 2) contract_additives: PDF assinado + data de assinatura (webhook).
-- 3) contract_annexes: mesmas colunas, infraestrutura para a UI de anexos.
-- Idempotente.

alter table public.contract_signers
  add column if not exists contract_additive_id uuid
  references public.contract_additives(id) on delete cascade;

create index if not exists contract_signers_additive_idx
  on public.contract_signers (contract_additive_id);

alter table public.contract_additives
  add column if not exists signed_pdf_url text,
  add column if not exists signed_at timestamptz;

alter table public.contract_annexes
  add column if not exists signed_pdf_url text,
  add column if not exists signed_at timestamptz;
-- fim
