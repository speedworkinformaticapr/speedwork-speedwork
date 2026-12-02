-- Rodada 2 (aditivos na Autentique) — parte estrutural pendente da v0.0.595:
-- 1) Garante que contract_signers tenha contract_additive_id + índice
--    (a migration anterior já criou; idempotente).
-- 2) RLS no padrão da v0.0.594: NENHUMA política USING true em
--    contract_additives — derruba as políticas permissivas (authenticated_*),
--    mantendo apenas a admin_all (dono/admin/master), e cria a do aditivo em
--    contract_signers.
-- 3) Índice do webhook: localizar aditivo por autentique_public_id.

-- ============ 1) Estrutura (idempotente) ============
alter table public.contract_signers
  add column if not exists contract_additive_id uuid
  references public.contract_additives(id) on delete cascade;

create index if not exists contract_signers_additive_idx
  on public.contract_signers (contract_additive_id);

create index if not exists contract_additives_public_id_idx
  on public.contract_additives (signed_pdf_url)
  where signed_pdf_url is not null;

-- ============ 2) RLS contract_additives (dono/admin/master) ============
drop policy if exists authenticated_all on public.contract_additives;
drop policy if exists authenticated_delete_contract_additives on public.contract_additives;
drop policy if exists authenticated_insert_contract_additives on public.contract_additives;
drop policy if exists authenticated_select on public.contract_additives;
drop policy if exists authenticated_select_contract_additives on public.contract_additives;
drop policy if exists authenticated_update_contract_additives on public.contract_additives;

drop policy if exists admin_all_contract_additives on public.contract_additives;
create policy admin_all_contract_additives
  on public.contract_additives
  for all
  to authenticated
  using (
    exists (
      select 1 from public.contratos c
      where c.id = contract_additives.contract_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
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
    exists (
      select 1 from public.contratos c
      where c.id = contract_additives.contract_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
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

-- ============ 3) RLS contract_signers por aditivo ============
drop policy if exists admin_all_contract_signers on public.contract_signers;
create policy admin_all_contract_signers
  on public.contract_signers
  for all
  to authenticated
  using (
    profile_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('admin', 'master', 'Admin', 'Master')
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('admin', 'master')
    )
    or exists (
      select 1 from public.contratos c
      where c.id = contract_signers.contract_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
    or exists (
      select 1 from public.contract_additives a
      join public.contratos c on c.id = a.contract_id
      where a.id = contract_signers.contract_additive_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
  )
  with check (
    profile_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('admin', 'master', 'Admin', 'Master')
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('admin', 'master')
    )
    or exists (
      select 1 from public.contratos c
      where c.id = contract_signers.contract_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
    or exists (
      select 1 from public.contract_additives a
      join public.contratos c on c.id = a.contract_id
      where a.id = contract_signers.contract_additive_id
        and (c.user_id = auth.uid() or c.cliente_id = auth.uid())
    )
  );
