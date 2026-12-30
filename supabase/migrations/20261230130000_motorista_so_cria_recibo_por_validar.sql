-- O motorista só pode entregar um recibo por validar, dele e na empresa dele.
-- A regra antiga só olhava para o user_id: contornando o ecrã, quem tivesse
-- sessão gravava um recibo já 'validado', um resumo da equipa ('relatorio') ou
-- um recibo na ficha de outro motorista.
-- A equipa grava pela regra mt_motorista_recibos_insert (admin,
-- motoristas_gestao ou financeiro_recibos), que não muda.
-- Só vale para gravações novas; não altera nem apaga recibos existentes.
--
-- Reverter (reabre a falha; sem ficheiro em rollbacks/ de propósito):
--   DROP POLICY IF EXISTS "Motoristas podem criar seus recibos" ON public.motorista_recibos;
--   CREATE POLICY "Motoristas podem criar seus recibos" ON public.motorista_recibos
--     FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Motoristas podem criar seus recibos" ON public.motorista_recibos;

CREATE POLICY "Motoristas podem criar seus recibos" ON public.motorista_recibos
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND org_id = public.get_current_org_id()
    AND tipo = 'recibo'
    AND status = 'submetido'
    AND validado_por IS NULL
    AND data_validacao IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.motoristas_ativos m
      WHERE m.id = motorista_recibos.motorista_id
        AND m.user_id = (SELECT auth.uid())
        AND m.org_id = motorista_recibos.org_id
    )
  );

NOTIFY pgrst, 'reload schema';
