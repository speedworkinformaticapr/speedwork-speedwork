-- Testemunhas do contrato (Contratante e Contratada): nome e CPF, aditivo.
-- Quando nulas, o gerador usa as duas testemunhas padrão da Speedwork.
alter table public.contratos
  add column if not exists testemunha_contratante_nome text,
  add column if not exists testemunha_contratante_cpf text,
  add column if not exists testemunha_contratante_email text,
  add column if not exists testemunha_contratada_nome text,
  add column if not exists testemunha_contratada_cpf text,
  add column if not exists testemunha_contratada_email text;
