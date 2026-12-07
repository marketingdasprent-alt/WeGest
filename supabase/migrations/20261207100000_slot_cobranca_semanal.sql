-- Motorista SLOT cobrado todas as semanas.
--
-- Pedido a 07/12/2026: além da 1ª a 4ª semana do mês, a "Semana da cobrança" passa a
-- ter "Semanal". slot_semana_cobranca = 0 é esse modo: o valor gravado em
-- slot_valor_semanal é o valor de cada semana e é lançado em todas as segundas-feiras.
--
-- Trocar de modo a meio do mês não cobra o mesmo mês duas vezes: o semanal salta o mês
-- que já tem mensalidade lançada, e a mensalidade salta o mês que já tem semanas.

ALTER TABLE public.motoristas_ativos
  DROP CONSTRAINT IF EXISTS motoristas_ativos_slot_semana_cobranca_check;
ALTER TABLE public.motoristas_ativos
  ADD CONSTRAINT motoristas_ativos_slot_semana_cobranca_check
  CHECK (slot_semana_cobranca BETWEEN 0 AND 4);

COMMENT ON COLUMN public.motoristas_ativos.slot_semana_cobranca IS
  '0 = semanal (slot_valor_semanal lançado todas as segundas-feiras); 1 a 4 = N-ésima segunda-feira do mês em que gerar_slot_mensal_motoristas lança a mensalidade.';

CREATE OR REPLACE FUNCTION public.gerar_slot_mensal_motoristas(p_data date DEFAULT current_date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_semana    date := date_trunc('week', p_data)::date;
  v_mes       date := date_trunc('month', v_semana)::date;
  -- 1ª segunda do mês = dias 1–7, 2ª = 8–14, ...; a 5ª não existe todos os meses.
  v_n         integer := ceil(extract(day FROM v_semana) / 7.0)::integer;
  v_motorista record;
  v_criadas   integer := 0;
  v_rowcount  integer;
BEGIN
  FOR v_motorista IN
    SELECT m.id, m.org_id, m.slot_valor_semanal AS valor,
           (m.slot_semana_cobranca = 0) AS semanal
      FROM public.motoristas_ativos m
      JOIN public.organizacoes o ON o.id = m.org_id
     WHERE o.slot_mensal_automatico
       AND m.status_ativo = true
       AND m.is_slot = true
       AND m.slot_valor_semanal > 0
       AND m.slot_semana_cobranca IN (0, v_n)
       -- Quem já tem recorrência de slot ativa é cobrado por ela.
       AND NOT EXISTS (
         SELECT 1 FROM public.motorista_financeiro_recorrencias r
          WHERE r.motorista_id = m.id AND r.categoria = 'slot_mensal' AND r.status = 'ativa'
       )
       -- Nem por cima de um lançamento de slot nessa semana (manual ou automático).
       AND NOT EXISTS (
         SELECT 1 FROM public.motorista_financeiro f
          WHERE f.motorista_id = m.id AND f.categoria = 'slot_mensal'
            AND f.status IS DISTINCT FROM 'cancelado'
            AND f.data_movimento BETWEEN v_semana AND v_semana + 6
       )
       -- Semanal: o mês já pago pela mensalidade fica de fora.
       AND NOT (m.slot_semana_cobranca = 0 AND EXISTS (
         SELECT 1 FROM public.motorista_financeiro f
          WHERE f.motorista_id = m.id AND f.categoria = 'slot_mensal'
            AND f.status IS DISTINCT FROM 'cancelado'
            AND f.referencia = 'slot-auto:' || m.id || ':' || to_char(v_mes, 'YYYY-MM')
       ))
       -- Mensal: o mês que já teve semanas cobradas fica de fora.
       AND NOT (m.slot_semana_cobranca <> 0 AND EXISTS (
         SELECT 1 FROM public.motorista_financeiro f
          WHERE f.motorista_id = m.id AND f.categoria = 'slot_mensal'
            AND f.status IS DISTINCT FROM 'cancelado'
            AND f.referencia LIKE 'slot-auto:' || m.id || ':sem:%'
            AND f.data_movimento >= v_mes
            AND f.data_movimento < (v_mes + interval '1 month')::date
       ))
  LOOP
    -- Referência por mês (mensal) ou por segunda-feira (semanal): mudar a semana a meio
    -- do mês não cobra outra vez, e correr duas vezes na mesma semana também não.
    INSERT INTO public.motorista_financeiro (
      motorista_id, org_id, tipo, categoria, descricao, valor,
      data_movimento, status, referencia
    ) VALUES (
      v_motorista.id, v_motorista.org_id, 'debito', 'slot_mensal',
      -- MM/YYYY e não TMMonth: o locale da base é inglês ("November").
      CASE WHEN v_motorista.semanal
        THEN 'Slot semanal — ' || to_char(v_semana, 'DD/MM/YYYY')
        ELSE 'Mensalidade slot — ' || to_char(v_mes, 'MM/YYYY')
      END,
      v_motorista.valor, v_semana, 'pendente',
      CASE WHEN v_motorista.semanal
        THEN 'slot-auto:' || v_motorista.id || ':sem:' || to_char(v_semana, 'YYYY-MM-DD')
        ELSE 'slot-auto:' || v_motorista.id || ':' || to_char(v_mes, 'YYYY-MM')
      END
    )
    ON CONFLICT (referencia) WHERE categoria = 'slot_mensal' AND referencia LIKE 'slot-auto:%'
    DO NOTHING;

    GET DIAGNOSTICS v_rowcount = ROW_COUNT;
    v_criadas := v_criadas + v_rowcount;
  END LOOP;

  RETURN v_criadas;
END;
$$;

COMMENT ON FUNCTION public.gerar_slot_mensal_motoristas(date) IS
  'Lança o slot (débito slot_mensal) dos motoristas slot das organizações com slot_mensal_automatico: todas as segundas-feiras quando slot_semana_cobranca = 0 (referência slot-auto:<motorista>:sem:<YYYY-MM-DD>), senão na N-ésima segunda-feira do mês (referência slot-auto:<motorista>:<YYYY-MM>). Idempotente. Devolve o nº criado.';

REVOKE EXECUTE ON FUNCTION public.gerar_slot_mensal_motoristas(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gerar_slot_mensal_motoristas(date) TO service_role;

NOTIFY pgrst, 'reload schema';
