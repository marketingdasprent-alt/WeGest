-- Reverte 20261228180000_combustivel_em_falta_no_fecho.sql.
-- Pára a cobrança; as linhas e débitos já lançados ficam (podem estar faturados).
-- As colunas saem com os preços e as escolhas "não cobrar" que guardavam.
BEGIN;

DROP TRIGGER IF EXISTS trg_combustivel_linha_so_do_fecho ON public.contrato_extras;
DROP TRIGGER IF EXISTS trg_combustivel_contrato_novo ON public.contratos_renting;
DROP TRIGGER IF EXISTS trg_combustivel_cobrar_fecho ON public.contratos_renting;
DROP TRIGGER IF EXISTS trg_zz_combustivel_avaliar_fecho ON public.contratos_renting;
DROP TRIGGER IF EXISTS trg_zy_combustivel_protege_avaliacao ON public.contratos_renting;

DROP FUNCTION IF EXISTS public.fn_combustivel_linha_so_do_fecho();
DROP FUNCTION IF EXISTS public.fn_combustivel_contrato_novo();
DROP FUNCTION IF EXISTS public.fn_combustivel_cobrar_fecho();
DROP FUNCTION IF EXISTS public.fn_combustivel_avaliar_fecho();
DROP FUNCTION IF EXISTS public.fn_combustivel_protege_avaliacao();
DROP FUNCTION IF EXISTS public.combustivel_oitavos(text);

ALTER TABLE public.contratos_renting
  DROP COLUMN IF EXISTS cobrar_combustivel,
  DROP COLUMN IF EXISTS combustivel_preco_oitavo,
  DROP COLUMN IF EXISTS combustivel_avaliado_em;
ALTER TABLE public.org_definicoes DROP COLUMN IF EXISTS combustivel_preco_oitavo;

NOTIFY pgrst, 'reload schema';

COMMIT;
