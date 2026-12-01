-- Número sequencial do Termo Aditivo POR CONTRATO (1, 2, 3… na ordem de
-- created_at), usado na grid de aditivos e como variável {{numero_aditivo}}
-- no texto do termo. Preenche retroativamente os aditivos existentes.
alter table public.contract_additives
  add column if not exists additive_number integer;

-- Retroativo: por contrato, ordem de criação (created_at, id como desempate).
with ordenados as (
  select
    id,
    row_number() over (partition by contract_id order by created_at asc, id asc) as seq
  from public.contract_additives
)
update public.contract_additives a
set additive_number = o.seq
from ordenados o
where a.id = o.id and a.additive_number is null;

-- Índice para o cálculo de max(additive_number) por contrato na tela.
create index if not exists contract_additives_contract_number_idx
  on public.contract_additives (contract_id, additive_number);
