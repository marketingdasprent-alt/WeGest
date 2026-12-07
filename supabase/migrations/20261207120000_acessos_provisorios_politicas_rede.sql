-- motorista_acessos_provisorios (20261125100000) nasceu sem as duas políticas de
-- rede que todas as tabelas de public têm, e o pgTAP (rls_org_isolation teste 3,
-- rls_anon_exposure teste 18) falha no main desde então.
-- Ambas são RESTRICTIVE: só estreitam, não abrem nada. A tabela continua sem
-- grants para anon/authenticated; quem a lê e escreve são as funções SECURITY
-- DEFINER do acesso provisório (dono da tabela, não passam pela RLS).

ALTER TABLE public.motorista_acessos_provisorios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_org_isolation ON public.motorista_acessos_provisorios;
CREATE POLICY rls_org_isolation ON public.motorista_acessos_provisorios
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (org_id = (SELECT public.get_current_org_id()))
  WITH CHECK (org_id = (SELECT public.get_current_org_id()));

DROP POLICY IF EXISTS rls_deny_anon ON public.motorista_acessos_provisorios;
CREATE POLICY rls_deny_anon ON public.motorista_acessos_provisorios
  AS RESTRICTIVE FOR ALL TO anon
  USING (false)
  WITH CHECK (false);

NOTIFY pgrst, 'reload schema';
