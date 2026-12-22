-- Km do motorista abaixo do que está na ficha: aceita-se com foto e fica por
-- rever, em vez de bloquear. A ficha só muda quando a equipa confirma.
-- Caso real (22-12-2026): ficha com 194 220 km, conta-quilómetros com 124 581.

ALTER TABLE public.viatura_km_leituras
  ADD COLUMN IF NOT EXISTS estado_revisao text NOT NULL DEFAULT 'aceite'
    CHECK (estado_revisao IN ('aceite', 'por_rever', 'recusada', 'substituida')),
  ADD COLUMN IF NOT EXISTS revisto_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revisto_em timestamptz;

CREATE INDEX IF NOT EXISTS viatura_km_leituras_por_rever_idx
  ON public.viatura_km_leituras (viatura_id, created_at DESC)
  WHERE estado_revisao = 'por_rever';

-- Quem decide o estado é a base, com o km real da ficha, e não o que o ecrã enviou.
CREATE OR REPLACE FUNCTION public.classificar_leitura_km()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_km_ficha integer;
BEGIN
  SELECT km_atual INTO v_km_ficha
    FROM public.viaturas
   WHERE id = NEW.viatura_id AND org_id = NEW.org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Viatura não encontrada nesta organização.' USING ERRCODE = '42501';
  END IF;

  -- O motorista só regista na viatura que tem (critério do useMotoristaViaturaAtual)
  -- e não pode dizer que a leitura veio do backoffice para fugir à foto.
  IF EXISTS (SELECT 1 FROM public.motoristas_ativos ma
              WHERE ma.id = NEW.motorista_id AND ma.user_id = auth.uid()) THEN
    NEW.origem := 'motorista_portal';
    IF NOT EXISTS (SELECT 1 FROM public.motorista_viaturas mv
                    WHERE mv.motorista_id = NEW.motorista_id
                      AND mv.viatura_id = NEW.viatura_id
                      AND mv.status = 'ativo'
                      AND mv.data_fim IS NULL) THEN
      RAISE EXCEPTION 'Esta viatura não está atribuída a este motorista.' USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.km_anterior := v_km_ficha;
  NEW.revisto_por := NULL;
  NEW.revisto_em := NULL;
  NEW.estado_revisao :=
    CASE WHEN NEW.km_confirmado < v_km_ficha THEN 'por_rever' ELSE 'aceite' END;

  IF NEW.estado_revisao = 'por_rever'
     AND NEW.origem = 'motorista_portal'
     AND NULLIF(NEW.foto_url, '') IS NULL THEN
    RAISE EXCEPTION 'Quilómetros abaixo do registado precisam de fotografia.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS viatura_km_leituras_classifica ON public.viatura_km_leituras;
CREATE TRIGGER viatura_km_leituras_classifica
  BEFORE INSERT ON public.viatura_km_leituras
  FOR EACH ROW EXECUTE FUNCTION public.classificar_leitura_km();

-- Uma leitura nova da mesma viatura arruma as que estavam por rever: só a
-- última interessa à equipa.
CREATE OR REPLACE FUNCTION public.aplicar_leitura_km()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.viaturas
     SET km_atual = NEW.km_confirmado,
         updated_at = now()
   WHERE id = NEW.viatura_id
     AND (km_atual IS NULL OR km_atual < NEW.km_confirmado);

  UPDATE public.viatura_km_leituras
     SET estado_revisao = 'substituida'
   WHERE viatura_id = NEW.viatura_id
     AND id <> NEW.id
     AND estado_revisao = 'por_rever';

  RETURN NEW;
END;
$$;

-- `p_km_ficha` é o km que a equipa viu no ecrã: se a ficha mudou entretanto,
-- aceitar uma foto antiga apagava um valor mais recente.
CREATE OR REPLACE FUNCTION public.rever_leitura_km(
  p_leitura_id uuid,
  p_aceitar boolean,
  p_km_ficha integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org        uuid := public.get_current_org_id();
  v_viatura_id uuid;
  v_km_ficha   integer;
  v_estado     text;
  v_km         integer;
BEGIN
  IF p_aceitar IS NULL THEN
    RAISE EXCEPTION 'Indique se a leitura é aceite ou recusada.';
  END IF;

  IF auth.uid() IS NULL OR v_org IS NULL
     OR NOT COALESCE(public.is_current_user_admin()
                     OR public.has_permission(auth.uid(), 'viaturas_editar'), false) THEN
    RAISE EXCEPTION 'Sem permissão para rever quilómetros.' USING ERRCODE = '42501';
  END IF;

  SELECT viatura_id INTO v_viatura_id
    FROM public.viatura_km_leituras
   WHERE id = p_leitura_id AND org_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leitura não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  -- Viatura primeiro, leitura depois: a mesma ordem de quem regista.
  SELECT km_atual INTO v_km_ficha
    FROM public.viaturas
   WHERE id = v_viatura_id AND org_id = v_org
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Viatura não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT estado_revisao, km_confirmado INTO v_estado, v_km
    FROM public.viatura_km_leituras
   WHERE id = p_leitura_id
     FOR UPDATE;
  IF v_estado IS DISTINCT FROM 'por_rever' THEN
    RAISE EXCEPTION 'Esta leitura já foi revista. Atualize a página.';
  END IF;

  IF p_aceitar THEN
    IF v_km_ficha IS DISTINCT FROM p_km_ficha THEN
      RAISE EXCEPTION 'Os quilómetros da ficha mudaram entretanto. Atualize a página e confirme de novo.';
    END IF;
    UPDATE public.viaturas
       SET km_atual = v_km, updated_at = now()
     WHERE id = v_viatura_id;
  END IF;

  UPDATE public.viatura_km_leituras
     SET estado_revisao = CASE WHEN p_aceitar THEN 'aceite' ELSE 'recusada' END,
         revisto_por = auth.uid(),
         revisto_em = now()
   WHERE id = p_leitura_id;
END;
$$;

-- As leituras só mudam por esta função: a política do backoffice deixava quem
-- apenas vê viaturas marcar uma leitura como aceite.
REVOKE UPDATE ON public.viatura_km_leituras FROM PUBLIC, anon, authenticated;

-- Igual à versão de 20260921130000, só com o título a dizer que há algo a rever.
CREATE OR REPLACE FUNCTION public.ao_registar_km_motorista()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_m         record;
  v_matricula text;
BEGIN
  IF NEW.origem IS DISTINCT FROM 'motorista_portal' OR NEW.motorista_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id, nome, org_id INTO v_m FROM public.motoristas_ativos WHERE id = NEW.motorista_id;
  IF v_m.id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT matricula INTO v_matricula FROM public.viaturas WHERE id = NEW.viatura_id;

  PERFORM public.avisar_staff_envio_motorista(
    v_m.org_id,
    v_m.id,
    'motorista.km_enviado',
    COALESCE(v_m.nome, 'Um motorista') || ' registou ' || NEW.km_confirmado::text || ' km'
      || CASE WHEN NEW.estado_revisao = 'por_rever'
              THEN ' (abaixo da ficha, por confirmar)' ELSE '' END,
    COALESCE(v_matricula, 'viatura'),
    '/viaturas/' || NEW.viatura_id::text,
    'viatura_km_leituras',
    NEW.id,
    jsonb_build_object(
      'motorista_id', v_m.id,
      'motorista_nome', COALESCE(v_m.nome, 'Um motorista'),
      'matricula', COALESCE(v_matricula, '—'),
      'km', NEW.km_confirmado,
      'km_lido', COALESCE(NEW.km_lido::text, '—'),
      'km_anterior', COALESCE(NEW.km_anterior::text, '—'),
      'enviado_em', COALESCE(NEW.created_at, now())
    ),
    NULL
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.classificar_leitura_km() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aplicar_leitura_km() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ao_registar_km_motorista() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rever_leitura_km(uuid, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rever_leitura_km(uuid, boolean, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
