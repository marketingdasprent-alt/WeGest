-- Reverte 20261230120000_recibo_recusado_liberta_a_semana.sql.
-- Falha, sem estragar nada, se já houver duas linhas na mesma semana (recusado e
-- reenviado, ou recibo e resumo). Nesse caso é preciso decidir quais ficam.
BEGIN;
ALTER TABLE public.motorista_recibos
  ADD CONSTRAINT unique_motorista_semana UNIQUE (motorista_id, semana_referencia_inicio);
DROP INDEX IF EXISTS public.motorista_recibos_um_recibo_por_semana;
DROP INDEX IF EXISTS public.motorista_recibos_um_resumo_por_semana;
NOTIFY pgrst, 'reload schema';
COMMIT;
