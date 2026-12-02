-- Rodada 3 — Etapa 3 da auditoria de segurança: endurecer contract_signers.
--
-- A tabela tinha a política permissiva "authenticated_all" (ALL, USING true /
-- WITH CHECK true) que abria leitura e escrita de TODOS os signatários a
-- qualquer usuário logado — além de 5 políticas auxiliares também USING true
-- (authenticated_delete/insert/select/update e authenticated_select_contract_signers),
-- que tornavam a permissividade redundante por operação.
--
-- A política correta "admin_all_contract_signers" (dono do registro —
-- profile_id = auth.uid() — ou admin/master via profiles ou via user_roles)
-- permanece como ÚNICA política da tabela: nenhuma linha nova é criada aqui,
-- apenas DDL de políticas. Idempotente: DROP POLICY IF EXISTS.

DROP POLICY IF EXISTS "authenticated_all" ON public.contract_signers;
DROP POLICY IF EXISTS "authenticated_delete_contract_signers" ON public.contract_signers;
DROP POLICY IF EXISTS "authenticated_insert_contract_signers" ON public.contract_signers;
DROP POLICY IF EXISTS "authenticated_select" ON public.contract_signers;
DROP POLICY IF EXISTS "authenticated_select_contract_signers" ON public.contract_signers;
DROP POLICY IF EXISTS "authenticated_update_contract_signers" ON public.contract_signers;

-- Prova no log de apply da migration: só a política dono/admin-master deve sobrar.
DO $$
DECLARE
  restantes text;
BEGIN
  SELECT string_agg(polname, ', ' ORDER BY polname)
    INTO restantes
    FROM pg_policy
   WHERE polrelid = 'public.contract_signers'::regclass;
  RAISE NOTICE 'contract_signers: políticas restantes após cleanup = %', COALESCE(restantes, '(nenhuma)');
END $$;
