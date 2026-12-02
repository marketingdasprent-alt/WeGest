-- Quem tem Administrativo → Resumos lê a Bolt e as contas Uber da sua organização.
--
-- Porquê: a lista de Contas/Resumo calcula e GRAVA o resumo semanal de todos os
-- motoristas (motorista_liquido_semanal), que é o que a ficha e o app mostram.
-- bolt_resumos_semanais e uber_drivers só abriam a quem tem o Financeiro
-- (can_view_financeiro). Um cargo com administrativo_resumos sem o Financeiro
-- (ex.: Gestor TVDE) via a Bolt a 0 € e, ao abrir uma semana fechada,
-- regravava o resumo de todos com a Bolt a 0 € (02/12: 185 motoristas da
-- semana de 16/11). Combustível e portagens já abriam aos gestores.
--
-- Só leitura (SELECT) e só a org ativa; as políticas restritivas
-- rls_org_isolation e rls_deny_anon continuam a aplicar-se.

DROP POLICY IF EXISTS resumos_bolt_select ON public.bolt_resumos_semanais;
CREATE POLICY resumos_bolt_select
  ON public.bolt_resumos_semanais
  FOR SELECT TO authenticated
  USING (
    org_id = public.get_current_org_id()
    AND public.has_permission(auth.uid(), 'administrativo_resumos')
  );

DROP POLICY IF EXISTS resumos_uber_drivers_select ON public.uber_drivers;
CREATE POLICY resumos_uber_drivers_select
  ON public.uber_drivers
  FOR SELECT TO authenticated
  USING (
    org_id = public.get_current_org_id()
    AND public.has_permission(auth.uid(), 'administrativo_resumos')
  );
