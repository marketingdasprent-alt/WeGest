-- A viatura não pode entrar antes de sair (ticket #7). O fim contratado já tem
-- CHECK; faltava a entrada real, que vive no evento 'recolha' do calendário.
-- Só valida datas novas ou mexidas: contratos antigos com datas impossíveis
-- ficam como estão. Compara ao minuto, a precisão do campo no ecrã.
-- Reverter: DROP dos três triggers e das três funções abaixo.

CREATE OR REPLACE FUNCTION public.fn_recolha_nao_antes_da_saida()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_inicio timestamptz;
  v_entrada timestamptz := NEW.data_inicio;
BEGIN
  -- Ao minuto: o ecrã do calendário regrava a mesma hora sem os segundos.
  IF TG_OP = 'UPDATE'
     AND date_trunc('minute', NEW.data_inicio) = date_trunc('minute', OLD.data_inicio)
     AND (NEW.tipo, NEW.origem_tipo, NEW.origem_id, NEW.dia_todo)
         IS NOT DISTINCT FROM (OLD.tipo, OLD.origem_tipo, OLD.origem_id, OLD.dia_todo) THEN
    RETURN NEW;
  END IF;

  -- "Dia todo" guarda 00:00: vale até ao fim desse dia, senão uma entrada no
  -- próprio dia da saída era recusada.
  IF NEW.dia_todo THEN
    v_entrada := (date_trunc('day', NEW.data_inicio AT TIME ZONE 'Europe/Lisbon')
                  + interval '23 hours 59 minutes') AT TIME ZONE 'Europe/Lisbon';
  END IF;

  -- A mensagem leva a data do contrato: só lê os da organização de quem grava.
  SELECT c.data_inicio INTO v_inicio
    FROM public.contratos_renting c
   WHERE c.id = NEW.origem_id
     AND c.org_id = NEW.org_id
     AND (auth.uid() IS NULL OR c.org_id = public.get_current_org_id());

  IF date_trunc('minute', v_entrada) < date_trunc('minute', v_inicio) THEN
    RAISE EXCEPTION 'A viatura não pode entrar antes de sair. O contrato começou a %.',
      to_char(v_inicio AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_recolha_nao_antes_da_saida() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_recolha_nao_antes_da_saida ON public.calendario_eventos;
CREATE TRIGGER trg_recolha_nao_antes_da_saida
  BEFORE INSERT OR UPDATE OF data_inicio, dia_todo, tipo, origem_tipo, origem_id
  ON public.calendario_eventos
  FOR EACH ROW
  WHEN (NEW.origem_tipo = 'contrato_renting' AND NEW.tipo = 'recolha')
  EXECUTE FUNCTION public.fn_recolha_nao_antes_da_saida();

-- O outro lado: num contrato já fechado, empurrar a saída para depois da entrada.
CREATE OR REPLACE FUNCTION public.fn_saida_nao_depois_da_recolha()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_entrada timestamptz;
BEGIN
  SELECT max(CASE WHEN e.dia_todo
                  THEN (date_trunc('day', e.data_inicio AT TIME ZONE 'Europe/Lisbon')
                        + interval '23 hours 59 minutes') AT TIME ZONE 'Europe/Lisbon'
                  ELSE e.data_inicio END) INTO v_entrada
    FROM public.calendario_eventos e
   WHERE e.origem_tipo = 'contrato_renting'
     AND e.origem_id = NEW.id
     AND e.org_id = NEW.org_id
     AND e.tipo = 'recolha'
     AND e.realizado_em IS NOT NULL;

  IF date_trunc('minute', v_entrada) < date_trunc('minute', NEW.data_inicio) THEN
    RAISE EXCEPTION 'A viatura não pode sair depois de entrar. A entrada foi a %.',
      to_char(v_entrada AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_saida_nao_depois_da_recolha() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_saida_nao_depois_da_recolha ON public.contratos_renting;
CREATE TRIGGER trg_saida_nao_depois_da_recolha
  BEFORE UPDATE OF data_inicio ON public.contratos_renting
  FOR EACH ROW
  WHEN (NEW.data_inicio > OLD.data_inicio
        AND NEW.estado_operacional IN ('fechado', 'devolvido'))
  EXECUTE FUNCTION public.fn_saida_nao_depois_da_recolha();

-- TVDE em aberto não tem data_fim: o prazo é proxima_renovacao_em, e nada o
-- comparava com o início (#1005: início a 10/12, próxima renovação a 18/11).
--   * Criar (a troca de viatura e o preço negociado copiam o prazo do contrato
--     antigo, mesmo em atraso): o prazo avança no ciclo para depois do novo início.
--   * Adiar um contrato ainda por entregar: o prazo recalcula-se do novo início.
--   * Em curso: mudar o início para depois do prazo é recusado.
CREATE OR REPLACE FUNCTION public.fn_tvde_inicio_antes_da_renovacao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT COALESCE(NEW.is_longa_duracao, false)
     OR NEW.proxima_renovacao_em IS NULL
     OR date_trunc('minute', NEW.data_inicio) < date_trunc('minute', NEW.proxima_renovacao_em) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Reparações corridas pelo dono da base (reabrir_tvde_parado e afins)
    -- mantêm de propósito o prazo em atraso.
    IF auth.uid() IS NULL THEN
      RETURN NEW;
    END IF;
    NEW.proxima_renovacao_em := public.proxima_renovacao_no_ciclo(
      NEW.proxima_renovacao_em, NEW.renovacao_opcao::text, NEW.renovacao_intervalo_dias,
      date_trunc('minute', NEW.data_inicio) + interval '59.999999 seconds');
    RETURN NEW;
  END IF;

  -- Ao minuto: o formulário regrava a mesma hora sem os segundos.
  IF date_trunc('minute', NEW.data_inicio) = date_trunc('minute', OLD.data_inicio) THEN
    RETURN NEW;
  END IF;

  IF OLD.estado_operacional = 'agendado' THEN
    NEW.proxima_renovacao_em := public.proxima_data_renovacao(
      NEW.data_inicio, NEW.renovacao_opcao::text, NEW.renovacao_intervalo_dias);
  ELSIF NEW.estado_operacional = 'em_curso' THEN
    RAISE EXCEPTION 'A saída tem de ser antes da próxima renovação (%).',
      to_char(NEW.proxima_renovacao_em AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tvde_inicio_antes_da_renovacao() FROM PUBLIC, anon, authenticated;

-- "trg_b": corre depois de trg_a_tvde_nasce_sem_data_fim, que preenche o prazo.
DROP TRIGGER IF EXISTS trg_b_tvde_inicio_antes_da_renovacao ON public.contratos_renting;
CREATE TRIGGER trg_b_tvde_inicio_antes_da_renovacao
  BEFORE INSERT OR UPDATE OF data_inicio ON public.contratos_renting
  FOR EACH ROW
  WHEN (NEW.regime = 'tvde'::public.contrato_regime_enum)
  EXECUTE FUNCTION public.fn_tvde_inicio_antes_da_renovacao();

NOTIFY pgrst, 'reload schema';
