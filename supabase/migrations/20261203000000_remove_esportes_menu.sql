-- Remove o grupo 'Esportes' do menu admin salvo em system_data.admin_menu_config.
-- A tela correspondente (/admin/sports/athletes) também sai do ar: sem outra entrada
-- de navegação para ela, a rota é removida do App.tsx nesta mesma versão (acesso
-- direto cai no 404 padrão).
DO $block$
DECLARE
  v_menu jsonb;
  v_group jsonb;
  v_new_menu jsonb := '[]'::jsonb;
BEGIN
  SELECT admin_menu_config INTO v_menu FROM system_data WHERE id = '00000000-0000-0000-0000-000000000001';

  IF v_menu IS NOT NULL AND jsonb_typeof(v_menu) = 'array' THEN
    FOR v_group IN SELECT * FROM jsonb_array_elements(v_menu)
    LOOP
      IF v_group->>'id' IS DISTINCT FROM 'esportes' THEN
        v_new_menu := v_new_menu || v_group;
      END IF;
    END LOOP;

    UPDATE system_data SET admin_menu_config = v_new_menu WHERE id = '00000000-0000-0000-0000-000000000001';
  END IF;
END $block$;
