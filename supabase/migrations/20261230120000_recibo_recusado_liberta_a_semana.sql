-- Um recibo verde recusado ocupava a semana para sempre: o motorista via
-- "submete um novo recibo para esta semana" e a base recusava-o. O resumo que a
-- equipa envia para a conta (tipo 'relatorio') ocupava o mesmo lugar.
-- Passa a haver, por motorista e semana, um recibo em vigor e um resumo; os
-- recusados ficam como histórico.
-- Não falha com os dados atuais: a regra antiga era mais apertada do que estas.
-- Reverter: supabase/rollbacks/20261230120000_rollback_recibo_recusado_liberta_a_semana.sql

CREATE UNIQUE INDEX IF NOT EXISTS motorista_recibos_um_recibo_por_semana
  ON public.motorista_recibos (motorista_id, semana_referencia_inicio)
  WHERE tipo IS DISTINCT FROM 'relatorio' AND status IS DISTINCT FROM 'rejeitado';

CREATE UNIQUE INDEX IF NOT EXISTS motorista_recibos_um_resumo_por_semana
  ON public.motorista_recibos (motorista_id, semana_referencia_inicio)
  WHERE tipo = 'relatorio';

ALTER TABLE public.motorista_recibos DROP CONSTRAINT IF EXISTS unique_motorista_semana;

-- A equipa gravava o número do recibo à mão (máximo + 1) e o contador ficava
-- para trás: o recibo seguinte de um motorista batia num número já usado.
SELECT setval(
  'public.motorista_recibos_codigo_seq',
  GREATEST(
    (SELECT max(codigo) FROM public.motorista_recibos),
    (SELECT last_value FROM public.motorista_recibos_codigo_seq)
  )
);

NOTIFY pgrst, 'reload schema';
