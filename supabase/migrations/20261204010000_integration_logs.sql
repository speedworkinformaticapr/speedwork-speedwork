-- Log persistente de integrações (Coletar Assinaturas → Autentique): um
-- registro por etapa do fluxo (montagem do documento, gravação de
-- signatários, chamada à Autentique, resultado, e-mails), em sucesso e
-- falha, com error_message truncada. Leitura/escrita somente admin/master,
-- no padrão das políticas admin_all_* do projeto (v0.0.594/v0.0.595).

create table if not exists public.integration_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references public.profiles(id) on delete set null,
  contract_id uuid references public.contratos(id) on delete cascade,
  flow_type text not null,
  step text not null,
  status text not null,
  error_message text
);

create index if not exists integration_logs_contract_idx
  on public.integration_logs (contract_id, created_at);
create index if not exists integration_logs_flow_idx
  on public.integration_logs (flow_type, created_at);

alter table public.integration_logs enable row level security;

-- Padrão admin_all_*: dono do registro OU admin/master em profiles OU em
-- user_roles (mesma checagem de contract_signers/contract_additives).
drop policy if exists admin_all_integration_logs on public.integration_logs;
create policy admin_all_integration_logs
  on public.integration_logs
  for all
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('admin', 'master', 'Admin', 'Master')
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('admin', 'master')
    )
  )
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('admin', 'master', 'Admin', 'Master')
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('admin', 'master')
    )
  );

-- Sem política para anon: anônimo não lê nem grava (RLS fecha por padrão).
