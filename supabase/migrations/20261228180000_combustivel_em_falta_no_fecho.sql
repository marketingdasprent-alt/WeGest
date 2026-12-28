-- Combustível em falta no fecho, cobrado pelo mesmo canal dos km extra.
--
-- A viatura sai com um nível e volta com menos: a diferença via-se no contrato
-- mas ninguém a cobrava. Mesma regra de 20261028150000: rent-a-car → linha nos
-- extras; TVDE → débito na conta-corrente do motorista. O preço é da
-- organização, por oitavo de depósito; vazio (o que fica ao aplicar) = não se cobra.
-- Contratos que já estavam fechados ficam como estão.
-- Reverter: supabase/rollbacks/20261228180000_rollback_combustivel_em_falta_no_fecho.sql

-- Antes falhar e repetir do que deixar a aplicação à espera atrás de uma transacção longa.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.org_definicoes
  ADD COLUMN IF NOT EXISTS combustivel_preco_oitavo numeric(10,2)
    CONSTRAINT org_definicoes_combustivel_preco_oitavo_check CHECK (combustivel_preco_oitavo > 0);

COMMENT ON COLUMN public.org_definicoes.combustivel_preco_oitavo IS
  'Preço por cada 1/8 de depósito em falta no fecho (sem IVA no rent-a-car). NULL = não se cobra.';

ALTER TABLE public.contratos_renting
  ADD COLUMN IF NOT EXISTS cobrar_combustivel boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS combustivel_preco_oitavo numeric(10,2),
  ADD COLUMN IF NOT EXISTS combustivel_avaliado_em timestamptz;

COMMENT ON COLUMN public.contratos_renting.cobrar_combustivel IS
  'false quando o gestor perdoa o combustível em falta do fecho.';
COMMENT ON COLUMN public.contratos_renting.combustivel_preco_oitavo IS
  'Preço por 1/8 em vigor quando o contrato fechou; mudar o preço da organização não mexe em fechos antigos.';
COMMENT ON COLUMN public.contratos_renting.combustivel_avaliado_em IS
  'Quando o fecho avaliou o combustível. NULL num contrato fechado = fechou sem preço definido; não se cobra.';


-- Os níveis são texto livre; o que não for oitavo reconhecido dá NULL e não se cobra.
CREATE OR REPLACE FUNCTION public.combustivel_oitavos(p_nivel text)
RETURNS integer
    LANGUAGE sql
    IMMUTABLE
    SET search_path TO 'public'
    AS $$
  SELECT CASE lower(btrim(p_nivel))
    WHEN 'reserva' THEN 0 WHEN 'vazio' THEN 0
    WHEN '1/8' THEN 1 WHEN '1/4' THEN 2 WHEN '3/8' THEN 3 WHEN '1/2' THEN 4
    WHEN '5/8' THEN 5 WHEN '3/4' THEN 6 WHEN '7/8' THEN 7 WHEN 'cheio' THEN 8
  END;
$$;

REVOKE ALL ON FUNCTION public.combustivel_oitavos(text) FROM PUBLIC, anon, authenticated;


-- Quem edita contratos pode escrever em qualquer coluna pela API. Estas duas mandam
-- lançar e retirar cobranças: só o fecho as escreve, no trigger que corre a seguir.
CREATE OR REPLACE FUNCTION public.fn_combustivel_protege_avaliacao()
RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.combustivel_preco_oitavo := OLD.combustivel_preco_oitavo;
  NEW.combustivel_avaliado_em := OLD.combustivel_avaliado_em;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_combustivel_protege_avaliacao() FROM PUBLIC, anon, authenticated;

-- "zy": os triggers correm por ordem alfabética e este tem de ser antes do "zz".
DROP TRIGGER IF EXISTS trg_zy_combustivel_protege_avaliacao ON public.contratos_renting;
CREATE TRIGGER trg_zy_combustivel_protege_avaliacao
  BEFORE UPDATE ON public.contratos_renting
  FOR EACH ROW
  WHEN ((NEW.combustivel_preco_oitavo, NEW.combustivel_avaliado_em)
        IS DISTINCT FROM (OLD.combustivel_preco_oitavo, OLD.combustivel_avaliado_em))
  EXECUTE FUNCTION public.fn_combustivel_protege_avaliacao();


-- Decide se o fecho (re)avalia o combustível. Só marca a linha; quem lança é o
-- AFTER, que já vê o contrato gravado.
CREATE OR REPLACE FUNCTION public.fn_combustivel_avaliar_fecho()
RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.estado_operacional = 'fechado' AND NEW.estado_operacional = 'fechado' THEN
    -- Fechou sem preço definido, ou nada do que conta mudou.
    IF OLD.combustivel_avaliado_em IS NULL
       OR (NEW.combustivel_saida, NEW.combustivel_entrada, NEW.cobrar_combustivel)
          IS NOT DISTINCT FROM
          (OLD.combustivel_saida, OLD.combustivel_entrada, OLD.cobrar_combustivel) THEN
      RETURN NEW;
    END IF;
  END IF;

  -- O que já foi cobrado não se mexe: débito pago, ou linha que pode já estar numa
  -- fatura. Lançada depois de o contrato ser faturado e ainda sem fatura, corrige-se.
  IF EXISTS (SELECT 1 FROM public.motorista_financeiro
              WHERE org_id = NEW.org_id
                AND referencia = 'combustivel_fecho:' || NEW.id AND status IS DISTINCT FROM 'pendente')
     OR (EXISTS (SELECT 1 FROM public.contrato_extras
                  WHERE contrato_id = NEW.id AND extra_nome LIKE 'Combustível em falta no fecho%')
         AND ((OLD.estado_financeiro IS DISTINCT FROM 'pendente'
               AND (OLD.facturado_em IS NULL OR OLD.facturado_em >= OLD.combustivel_avaliado_em))
              OR EXISTS (SELECT 1 FROM public.contrato_cobrancas
                          WHERE contrato_id = NEW.id AND estado <> 'anulada'
                            AND created_at >= OLD.combustivel_avaliado_em))) THEN
    RETURN NEW;
  END IF;

  IF NEW.estado_operacional <> 'fechado' THEN
    NEW.combustivel_preco_oitavo := NULL;
    NEW.combustivel_avaliado_em := NULL;
    RETURN NEW;
  END IF;

  IF OLD.estado_operacional IS DISTINCT FROM 'fechado' THEN
    SELECT combustivel_preco_oitavo INTO NEW.combustivel_preco_oitavo
      FROM public.org_definicoes WHERE org_id = NEW.org_id;
  END IF;
  -- clock_timestamp: duas correcções na mesma transacção têm de contar como duas.
  NEW.combustivel_avaliado_em :=
    CASE WHEN NEW.combustivel_preco_oitavo IS NOT NULL THEN clock_timestamp() END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_combustivel_avaliar_fecho() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_zz_combustivel_avaliar_fecho ON public.contratos_renting;
CREATE TRIGGER trg_zz_combustivel_avaliar_fecho
  BEFORE UPDATE OF estado_operacional, combustivel_saida, combustivel_entrada, cobrar_combustivel
  ON public.contratos_renting
  FOR EACH ROW
  WHEN (NEW.substituido_em IS NULL
        AND (OLD.estado_operacional = 'fechado' OR NEW.estado_operacional = 'fechado'))
  EXECUTE FUNCTION public.fn_combustivel_avaliar_fecho();


CREATE OR REPLACE FUNCTION public.fn_combustivel_cobrar_fecho()
RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_ref       text := 'combustivel_fecho:' || NEW.id;
  v_falta     integer;
  v_valor     numeric;
  v_detalhe   text;
  v_motorista uuid;
  v_extra_id  uuid;
BEGIN
  DELETE FROM public.contrato_extras
   WHERE contrato_id = NEW.id AND extra_nome LIKE 'Combustível em falta no fecho%';
  DELETE FROM public.motorista_financeiro
   WHERE org_id = NEW.org_id AND referencia = v_ref AND status = 'pendente';

  -- Débito que ainda existe foi pago entretanto: não se lança outro por cima.
  IF NEW.combustivel_avaliado_em IS NULL OR NOT NEW.cobrar_combustivel
     OR EXISTS (SELECT 1 FROM public.motorista_financeiro
                 WHERE org_id = NEW.org_id AND referencia = v_ref) THEN
    RETURN NULL;
  END IF;

  v_falta := public.combustivel_oitavos(NEW.combustivel_saida)
           - public.combustivel_oitavos(NEW.combustivel_entrada);
  IF v_falta IS NULL OR v_falta <= 0 THEN
    RETURN NULL;
  END IF;

  v_valor := v_falta * NEW.combustivel_preco_oitavo;
  v_detalhe := v_falta || '/8 × '
    || replace(to_char(NEW.combustivel_preco_oitavo, 'FM99999990.00'), '.', ',') || ' €';

  IF NEW.regime = 'tvde' THEN
    SELECT cc.motorista_id INTO v_motorista
      FROM public.contrato_condutores cc
     WHERE cc.contrato_id = NEW.id
       AND cc.motorista_id IS NOT NULL
     ORDER BY cc.is_principal DESC NULLS LAST, (cc.data_fim IS NULL) DESC, cc.data_inicio DESC NULLS LAST
     LIMIT 1;
  END IF;

  IF v_motorista IS NOT NULL THEN
    INSERT INTO public.motorista_financeiro (
      org_id, motorista_id, tipo, categoria, descricao, valor, data_movimento, status, referencia, criado_por
    ) VALUES (
      NEW.org_id, v_motorista, 'debito', 'outro',
      'Combustível em falta no fecho do contrato #' || NEW.codigo || ' (' || v_detalhe || ')',
      v_valor, (now() AT TIME ZONE 'Europe/Lisbon')::date, 'pendente', v_ref, auth.uid()
    );
    RETURN NULL;
  END IF;

  SELECT id INTO v_extra_id
    FROM public.renting_extras
   WHERE org_id = NEW.org_id AND nome = 'Combustível em falta'
   LIMIT 1;

  -- Inactivo ao nascer: os extras activos aparecem no catálogo da API pública.
  IF v_extra_id IS NULL THEN
    INSERT INTO public.renting_extras (org_id, nome, descricao, preco_unidade, tipo_calculo, ativo, created_by)
    VALUES (NEW.org_id, 'Combustível em falta', 'Combustível em falta no fecho — gerado automaticamente.',
            0, 'fixo', false, auth.uid())
    RETURNING id INTO v_extra_id;
  END IF;

  INSERT INTO public.contrato_extras (
    org_id, contrato_id, extra_id, extra_nome, preco_unidade, tipo_calculo, quantidade, total, created_by
  ) VALUES (
    NEW.org_id, NEW.id, v_extra_id, 'Combustível em falta no fecho (' || v_detalhe || ')',
    v_valor, 'fixo', 1, v_valor, auth.uid()
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_combustivel_cobrar_fecho() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_combustivel_cobrar_fecho ON public.contratos_renting;
CREATE TRIGGER trg_combustivel_cobrar_fecho
  AFTER UPDATE ON public.contratos_renting
  FOR EACH ROW
  WHEN (OLD.combustivel_avaliado_em IS DISTINCT FROM NEW.combustivel_avaliado_em)
  EXECUTE FUNCTION public.fn_combustivel_cobrar_fecho();


-- Renovação e troca criam a versão nova copiando todas as colunas da antiga.
CREATE OR REPLACE FUNCTION public.fn_combustivel_contrato_novo()
RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.cobrar_combustivel := true;
  NEW.combustivel_preco_oitavo := NULL;
  NEW.combustivel_avaliado_em := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_combustivel_contrato_novo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_combustivel_contrato_novo ON public.contratos_renting;
CREATE TRIGGER trg_combustivel_contrato_novo
  BEFORE INSERT ON public.contratos_renting
  FOR EACH ROW EXECUTE FUNCTION public.fn_combustivel_contrato_novo();


-- A troca também copia os extras: a linha do fecho é da versão que fechou, e
-- copiada cobrava o mesmo combustível duas vezes.
CREATE OR REPLACE FUNCTION public.fn_combustivel_linha_so_do_fecho()
RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.contratos_renting
              WHERE id = NEW.contrato_id AND combustivel_avaliado_em IS NULL) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_combustivel_linha_so_do_fecho() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_combustivel_linha_so_do_fecho ON public.contrato_extras;
CREATE TRIGGER trg_combustivel_linha_so_do_fecho
  BEFORE INSERT ON public.contrato_extras
  FOR EACH ROW
  WHEN (NEW.extra_nome LIKE 'Combustível em falta no fecho%')
  EXECUTE FUNCTION public.fn_combustivel_linha_so_do_fecho();

NOTIFY pgrst, 'reload schema';
