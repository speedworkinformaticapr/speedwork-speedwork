-- Finalização do módulo Contratos/Aditivos (rodada de 02/12/2026):
-- 1) Bloco de TESTEMUNHAS padrão da Speedwork nos anexos do modelo
--    SGC4WEB - V6 (contract_annexes, contract_id b0c000b7-6650-43ac-b8ed-6c314af2629c),
--    idempotente: só onde o content ainda não menciona TESTEMUNHA.
-- 2) Anexos 1 e 2 do modelo acrescidos ao content do contrato
--    CTR-1795238044243 (pipeline V6: cada anexo em página nova), preservando
--    integralmente corpo, Anexo I do plano, cliente, valores, datas e
--    representante — a coluna content recebe apenas um APPEND.
-- Nenhum outro contrato ou aditivo é tocado (WHERE por número/contract_id).

-- ─────────────────────────────────────────────────────────────────────────────
-- TAREFA 1 — TESTEMUNHAS nos anexos do modelo (idempotente)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  vBlocoTestemunhas constant text := $blk$<p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;"><br></p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;"><strong>TESTEMUNHAS</strong></p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">______________________________________</p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">Willian Figueiredo de Andrade</p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">CPF: 330.660.318-02</p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">______________________________________</p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">Renato Manfredini de Souza</p><p style="font-family:'Segoe UI',Arial,sans-serif;font-size:11pt;text-align:justify;">CPF: 351.710.718-29</p>$blk$;
  vAtualizados integer;
  vRegistro record;
BEGIN
  UPDATE public.contract_annexes
     SET content = content || vBlocoTestemunhas
   WHERE contract_id = 'b0c000b7-6650-43ac-b8ed-6c314af2629c'
     AND content NOT ILIKE '%TESTEMUNHA%';
  GET DIAGNOSTICS vAtualizados = ROW_COUNT;
  RAISE NOTICE '[anexos-modelo] linhas que receberam o bloco TESTEMUNHAS: %', vAtualizados;

  FOR vRegistro IN
    SELECT annex_type,
           (content ILIKE '%TESTEMUNHA%') AS tem_testemunhas,
           length(content) AS len
      FROM public.contract_annexes
     WHERE contract_id = 'b0c000b7-6650-43ac-b8ed-6c314af2629c'
     ORDER BY annex_type
  LOOP
    RAISE NOTICE '[anexos-modelo] % | testemunhas=% | len=%',
      vRegistro.annex_type, vRegistro.tem_testemunhas, vRegistro.len;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- TAREFA 2 — Anexos 1 e 2 do modelo no content do CTR-1795238044243
-- (append idempotente; nada mais do contrato é alterado)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  vContratoId uuid;
  vContentAtual text;
  vAnexo1 text;
  vAnexo2 text;
  vNovo text;
  vQuebra constant text := '<div data-page-break="1"></div>';
BEGIN
  SELECT id, content INTO vContratoId, vContentAtual
    FROM public.contratos
   WHERE numero_contrato = 'CTR-1795238044243'
   LIMIT 1;
  IF vContratoId IS NULL THEN
    RAISE NOTICE '[contrato] CTR-1795238044243 não encontrado — nada a fazer';
    RETURN;
  END IF;

  SELECT content INTO vAnexo1
    FROM public.contract_annexes
   WHERE contract_id = 'b0c000b7-6650-43ac-b8ed-6c314af2629c'
     AND annex_type = 'Anexo 1'
   LIMIT 1;
  SELECT content INTO vAnexo2
    FROM public.contract_annexes
   WHERE contract_id = 'b0c000b7-6650-43ac-b8ed-6c314af2629c'
     AND annex_type = 'Anexo 2'
   LIMIT 1;

  vNovo := vContentAtual;
  IF vAnexo1 IS NOT NULL AND btrim(vAnexo1) <> '' AND vNovo NOT ILIKE '%Anexo 1%'
     AND vNovo NOT ILIKE '%ACORDO DE TRATAMENTO DE DADOS%' THEN
    vNovo := vNovo || vQuebra || vAnexo1;
    RAISE NOTICE '[contrato] Anexo 1 do modelo acrescido';
  ELSE
    RAISE NOTICE '[contrato] Anexo 1 já presente ou modelo vazio — não alterado';
  END IF;

  IF vAnexo2 IS NOT NULL AND btrim(vAnexo2) <> '' AND vNovo NOT ILIKE '%Anexo 2%'
     AND vNovo NOT ILIKE '%SERVIÇOS ADICIONAIS E TABELA DE PREÇOS%' THEN
    vNovo := vNovo || vQuebra || vAnexo2;
    RAISE NOTICE '[contrato] Anexo 2 do modelo acrescido';
  ELSE
    RAISE NOTICE '[contrato] Anexo 2 já presente ou modelo vazio — não alterado';
  END IF;

  IF vNovo <> vContentAtual THEN
    UPDATE public.contratos
       SET content = vNovo
     WHERE id = vContratoId;
    RAISE NOTICE '[contrato] content atualizado: % -> % chars', length(vContentAtual), length(vNovo);
  ELSE
    RAISE NOTICE '[contrato] content inalterado (% chars)', length(vContentAtual);
  END IF;

  RAISE NOTICE '[contrato] provas: Anexo1=% Anexo2=% TESTEMUNHA=% ANEXO_I=% len=%',
    vNovo ILIKE '%Anexo 1%',
    vNovo ILIKE '%Anexo 2%',
    vNovo ILIKE '%TESTEMUNHA%',
    vNovo ILIKE '%ANEXO I%',
    length(vNovo);
END $$;
