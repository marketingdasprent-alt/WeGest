-- Quem tem Administrativo → Resumos lê os cartões frota da sua organização
-- (decisão do Thiago, 02/12: os gestores veem tudo o que o resumo mostra,
-- incluindo o cartão frota, sabendo que a linha traz também o PIN).
--
-- Só leitura (SELECT) e só a org ativa; editar e apagar continuam só para
-- administrativo_cartoes. rls_org_isolation e rls_deny_anon continuam.

DROP POLICY IF EXISTS resumos_cartoes_frota_select ON public.cartoes_frota;
CREATE POLICY resumos_cartoes_frota_select
  ON public.cartoes_frota
  FOR SELECT TO authenticated
  USING (
    org_id = public.get_current_org_id()
    AND public.has_permission(auth.uid(), 'administrativo_resumos')
  );
