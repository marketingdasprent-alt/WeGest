-- Avisos à equipa ficam só no sino do WeGest (pedido de 23/12/2026).
-- Deixam de sair e-mails para a equipa interna:
--   * as regras de e-mail para a equipa ficam desligadas; a regra de notificação
--     gémea (mesmo evento) já avisa as mesmas pessoas no sino;
--   * os avisos que nascem de triggers (recibo verde, documento, km, tickets,
--     falha num job) passam a criar a notificação no sino e só põem e-mail na
--     fila se o modelo de e-mail estiver ativo, e esses modelos ficam desligados.
-- E-mails para motoristas e clientes não mudam.
-- Reverter os e-mails: reativar os modelos desligados no fim deste ficheiro.

-- 1. Tipos novos do sino.
INSERT INTO public.notificacao_tipos (tipo, descricao) VALUES
  ('motorista_documento_enviado', 'Motorista enviou um documento para aprovação'),
  ('motorista_km_registado', 'Motorista registou km no portal'),
  ('assistencia_ticket_aberto', 'Ticket aberto numa viatura com contrato'),
  ('assistencia_ticket_resolvido', 'Ticket que abriste foi resolvido'),
  ('contrato_renting_fechado_com_danos', 'Contrato fechado com danos')
ON CONFLICT (tipo) DO NOTHING;

-- Sem este mapa as regras de notificação deste evento não criavam linha no sino.
INSERT INTO public.notificacao_tipo_map (event_type, tipo_legado)
VALUES ('contrato_renting.fechado_com_danos', 'contrato_renting_fechado_com_danos')
ON CONFLICT (event_type) DO NOTHING;

-- 2. Envios do motorista (recibo verde, documento, km): um aviso no sino por
-- pessoa da equipa. O documento já tem o aviso da org «Documento por aprovar»,
-- que só admin e gestores veem; os outros recebem o aviso pessoal.
CREATE OR REPLACE FUNCTION public.avisar_staff_envio_motorista(p_org_id uuid, p_motorista_id uuid, p_template_codigo text, p_titulo text, p_mensagem text, p_link text, p_entity_table text, p_entity_id uuid, p_payload jsonb, p_janela interval DEFAULT '00:10:00'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r       record;
  v_notif uuid;
  v_n     integer := 0;
  v_email_ativo boolean;
  v_tipo  text;
BEGIN
  IF p_org_id IS NULL THEN
    RETURN 0;
  END IF;

  IF p_janela IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.notifications
    WHERE org_id = p_org_id
      AND template_codigo = p_template_codigo
      AND link = p_link
      AND created_at > now() - p_janela
  ) THEN
    RETURN 0;
  END IF;

  v_email_ativo := EXISTS (
    SELECT 1 FROM public.notification_templates t
     WHERE t.org_id = p_org_id AND t.codigo = p_template_codigo
       AND t.canal = 'email' AND t.ativo
  );

  v_tipo := CASE p_template_codigo
    WHEN 'motorista.recibo_verde_enviado' THEN 'motorista_recibo_por_validar'
    WHEN 'motorista.documento_enviado'    THEN 'motorista_documento_enviado'
    WHEN 'motorista.km_enviado'           THEN 'motorista_km_registado'
  END;

  FOR r IN
    SELECT p.id AS user_id, p.email,
           -- Mesmo critério da política do sino para «Documento por aprovar».
           bool_or(
             COALESCE(uo.is_admin, false)
             OR EXISTS (
               SELECT 1 FROM public.cargos c
               WHERE c.id = ANY (public.cargo_ids_do_utilizador(uo.user_id, uo.org_id))
                 AND c.nome IN ('Gestor TVDE', 'Administrador', 'Supervisor Gestor TVDE')
             )
           ) AS ve_documentos_pendentes
    FROM public.user_organizacoes uo
    JOIN public.profiles p ON p.id = uo.user_id
    WHERE uo.org_id = p_org_id
      AND p.email IS NOT NULL
      AND btrim(p.email) <> ''
      AND (
        COALESCE(uo.is_admin, false)
        OR EXISTS (
          SELECT 1 FROM public.cargos c
          WHERE c.id = ANY (public.cargo_ids_do_utilizador(uo.user_id, uo.org_id))
            AND lower(c.nome) IN (
              'administrador',
              'gestor tvde',
              'supervisor gestor tvde',
              'financeiro',
              'faturação',
              'faturacao'
            )
        )
      )
    GROUP BY p.id, p.email
  LOOP
    INSERT INTO public.notifications
      (org_id, destinatario_user_id, template_codigo, severidade, titulo, mensagem,
       link, entity_table, entity_id, payload)
    VALUES
      (p_org_id, r.user_id, p_template_codigo, 'normal', p_titulo, p_mensagem,
       p_link, p_entity_table, p_entity_id, COALESCE(p_payload, '{}'::jsonb))
    RETURNING id INTO v_notif;

    IF v_tipo IS NOT NULL
       AND NOT (v_tipo = 'motorista_documento_enviado' AND r.ve_documentos_pendentes) THEN
      -- Um aviso que falhe nunca pode travar o envio do motorista.
      BEGIN
        INSERT INTO public.notificacoes
          (org_id, tipo, titulo, mensagem, severidade, destinatario_id, link)
        VALUES
          (p_org_id, v_tipo, p_titulo, p_mensagem, 'normal', r.user_id, p_link);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'avisar_staff_envio_motorista: sino falhou para %: %', r.user_id, SQLERRM;
      END;
    END IF;

    IF v_email_ativo THEN
    INSERT INTO public.notification_queue
      (notification_id, org_id, canal, destinatario, template_codigo, payload_render)
    VALUES
      (v_notif, p_org_id, 'email', r.email, p_template_codigo, COALESCE(p_payload, '{}'::jsonb));
    END IF;

    v_n := v_n + 1;
  END LOOP;

  RETURN v_n;
END;
$function$;

-- 3. Falha num job: o sino já existia; o e-mail só com o modelo ativo.
CREATE OR REPLACE FUNCTION public.handle_failed_job_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_admin record;
  v_notification_id uuid;
  v_email_ativo boolean;
begin
  v_email_ativo := exists (
    select 1 from public.notification_templates t
     where t.org_id = new.org_id and t.codigo = 'sistema.job_falhou'
       and t.canal = 'email' and t.ativo
  );

  for v_admin in
    select u.id as user_id, u.email
    from auth.users u
    join public.user_organizacoes uo on uo.user_id = u.id
    where uo.org_id = new.org_id and uo.is_admin = true
  loop
    insert into public.notifications (org_id, destinatario_user_id, template_codigo, titulo, mensagem, payload, link)
    values (
      new.org_id,
      v_admin.user_id,
      'sistema.job_falhou',
      'Falha num job agendado',
      coalesce(new.last_error, 'Sem detalhe'),
      jsonb_build_object('source_table', new.source_table, 'job_type', new.job_type, 'last_error', new.last_error),
      '/admin/automacao'
    )
    returning id into v_notification_id;

    insert into public.notificacoes (org_id, tipo, titulo, mensagem, severidade, destinatario_id, link)
    values (
      new.org_id,
      'sistema_job_falhou',
      'Falha num job agendado',
      coalesce(new.last_error, 'Sem detalhe'),
      'urgente',
      v_admin.user_id,
      '/admin/automacao'
    );

    if v_email_ativo and v_admin.email is not null then
      insert into public.notification_queue (notification_id, org_id, canal, destinatario, template_codigo, payload_render)
      values (
        v_notification_id,
        new.org_id,
        'email',
        v_admin.email,
        'sistema.job_falhou',
        jsonb_build_object('source_table', new.source_table, 'job_type', new.job_type, 'last_error', new.last_error)
      );
    end if;
  end loop;

  return new;
end;
$function$;

-- 4. Ticket resolvido: aviso no sino a quem o abriu.
CREATE OR REPLACE FUNCTION public.fn_ticket_resolvido_avisa_criador()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_criador   record;
  v_matricula text;
  v_notif_id  uuid;
BEGIN
  IF NEW.status <> 'resolvido' OR coalesce(OLD.status, '') = 'resolvido' THEN
    RETURN NEW;
  END IF;

  IF NEW.criado_por IS NULL THEN
    RETURN NEW;
  END IF;

  -- Quem resolve o próprio ticket não precisa de aviso.
  IF NEW.criado_por = auth.uid() THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT p.id, p.nome, p.email INTO v_criador
      FROM public.profiles p WHERE p.id = NEW.criado_por;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    SELECT v.matricula INTO v_matricula
      FROM public.viaturas v WHERE v.id = NEW.viatura_id;

    INSERT INTO public.notifications
      (org_id, destinatario_user_id, template_codigo, severidade, titulo,
       mensagem, link, entity_table, entity_id, payload)
    VALUES (
      NEW.org_id,
      v_criador.id,
      'assistencia.ticket_resolvido_criador',
      'normal',
      'O teu ticket foi resolvido',
      coalesce(nullif(btrim(NEW.titulo), ''), 'Ticket de assistência'),
      '/assistencia/' || NEW.id::text,
      'assistencia_tickets',
      NEW.id,
      jsonb_build_object(
        'numero',       coalesce(NEW.numero::text, '-'),
        'titulo',       coalesce(nullif(btrim(NEW.titulo), ''), 'Ticket de assistência'),
        'descricao',    coalesce(nullif(btrim(NEW.descricao), ''), '-'),
        'matricula',    coalesce(v_matricula, '-'),
        'criador_nome', coalesce(v_criador.nome, '-'),
        'link',         'https://wegest.pt/assistencia/' || NEW.id::text
      )
    )
    RETURNING id INTO v_notif_id;

    INSERT INTO public.notificacoes
      (org_id, tipo, titulo, mensagem, severidade, destinatario_id, link)
    VALUES (
      NEW.org_id,
      'assistencia_ticket_resolvido',
      'O teu ticket foi resolvido',
      coalesce(nullif(btrim(NEW.titulo), ''), 'Ticket de assistência')
        || coalesce(' (' || v_matricula || ')', ''),
      'normal',
      v_criador.id,
      '/assistencia/' || NEW.id::text
    );

    IF v_criador.email IS NOT NULL AND btrim(v_criador.email) <> '' AND EXISTS (
      SELECT 1 FROM public.notification_templates t
       WHERE t.org_id = NEW.org_id AND t.codigo = 'assistencia.ticket_resolvido_criador'
         AND t.canal = 'email' AND t.ativo
    ) THEN
      INSERT INTO public.notification_queue
        (notification_id, org_id, canal, destinatario, template_codigo, payload_render)
      SELECT v_notif_id, NEW.org_id, 'email', v_criador.email,
             'assistencia.ticket_resolvido_criador', n.payload
        FROM public.notifications n WHERE n.id = v_notif_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ticket_resolvido: falha ao avisar o criador do ticket %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END $function$;

-- 5. Ticket aberto numa viatura com contrato TVDE: aviso no sino ao gestor.
CREATE OR REPLACE FUNCTION public.fn_ticket_avisa_gestor_contrato()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_contrato   record;
  v_gestor     record;
  v_matricula  text;
  v_categoria  text;
  v_notif_id   uuid;
begin
  -- Contrato TVDE activo daquela viatura. Só a versão viva conta.
  select ct.id, ct.codigo, ct.gestor_id, ct.regime
    into v_contrato
    from public.contratos_renting ct
   where ct.viatura_id = new.viatura_id
     and ct.deleted_at is null
     and ct.substituido_em is null
     and ct.regime = 'tvde'
     and ct.estado_operacional in ('agendado', 'em_curso')
   order by ct.data_inicio desc
   limit 1;

  -- Sem contrato TVDE activo não há gestor a avisar, e isso é legítimo:
  -- rent-a-car, viatura parada, ou entre contratos.
  if not found or v_contrato.gestor_id is null then
    return new;
  end if;

  select p.id, p.nome, p.email
    into v_gestor
    from public.profiles p
   where p.id = v_contrato.gestor_id;

  if not found then
    return new;
  end if;

  select v.matricula into v_matricula
    from public.viaturas v where v.id = new.viatura_id;

  select c.nome into v_categoria
    from public.assistencia_categorias c where c.id = new.categoria_id;

  insert into public.notifications
    (org_id, destinatario_user_id, template_codigo, severidade, titulo,
     mensagem, link, entity_table, entity_id, payload)
  values (
    new.org_id,
    v_gestor.id,
    'assistencia.ticket_aberto_gestor',
    -- A restrição notifications_severidade_check só aceita
    -- baixa/normal/alta/urgente. A prioridade do ticket é baixa/media/urgente
    -- — 'media' não existe do outro lado, por isso mapeia-se. Sem isto o
    -- INSERT viola a restrição e, por falhar dentro do trigger, arrasta o
    -- ticket com ele: bloqueia as assistências às viaturas com contrato TVDE.
    case new.prioridade
      when 'urgente' then 'urgente'
      when 'baixa'   then 'baixa'
      else 'normal'
    end,
    'Ticket aberto na viatura ' || coalesce(v_matricula, '?'),
    coalesce(nullif(btrim(new.titulo), ''), 'Ticket de assistência'),
    '/assistencia/' || new.id::text,
    'assistencia_tickets',
    new.id,
    jsonb_build_object(
      'titulo',        coalesce(nullif(btrim(new.titulo), ''), 'Ticket de assistência'),
      'descricao',     coalesce(nullif(btrim(new.descricao), ''), '-'),
      'categoria',     coalesce(v_categoria, '-'),
      'prioridade',    coalesce(new.prioridade, '-'),
      'matricula',     coalesce(v_matricula, '?'),
      'contrato',      v_contrato.codigo,
      'gestor_nome',   coalesce(v_gestor.nome, '-'),
      'link',          'https://wegest.pt/assistencia/' || new.id::text
    )
  )
  returning id into v_notif_id;

  -- O sino só aceita normal/urgente. Um aviso que falhe não pode travar o ticket.
  begin
    insert into public.notificacoes
      (org_id, tipo, titulo, mensagem, severidade, destinatario_id, link)
    values (
      new.org_id,
      'assistencia_ticket_aberto',
      'Ticket aberto na viatura ' || coalesce(v_matricula, '?'),
      coalesce(nullif(btrim(new.titulo), ''), 'Ticket de assistência'),
      case when new.prioridade = 'urgente' then 'urgente' else 'normal' end,
      v_gestor.id,
      '/assistencia/' || new.id::text
    );
  exception when others then
    raise warning 'ticket_aberto_gestor: sino falhou no ticket %: %', new.id, sqlerrm;
  end;

  if v_gestor.email is not null and btrim(v_gestor.email) <> '' and exists (
    select 1 from public.notification_templates t
     where t.org_id = new.org_id and t.codigo = 'assistencia.ticket_aberto_gestor'
       and t.canal = 'email' and t.ativo
  ) then
    insert into public.notification_queue
      (notification_id, org_id, canal, destinatario, template_codigo, payload_render)
    select v_notif_id, new.org_id, 'email', v_gestor.email,
           'assistencia.ticket_aberto_gestor', n.payload
      from public.notifications n where n.id = v_notif_id;
  end if;

  return new;
end;
$function$;

-- 6. Regra de e-mail para a equipa sem gémea de notificação ganha uma, com as
-- mesmas pessoas, antes de ser desligada (hoje só a de contrato fechado com
-- danos da Década Ousada).
INSERT INTO public.automation_rules (
  org_id, codigo, nome, descricao, event_type, condicoes,
  acao_tipo, acao_config, prioridade, cooldown_minutos, ativo, criado_por, grupo_id
)
SELECT e.org_id,
       regexp_replace(e.codigo, '\.email$', ''),
       regexp_replace(e.nome, '\s*\(email\)$', ''),
       NULL,
       e.event_type,
       e.condicoes,
       'notificacao',
       e.acao_config - 'destinatarios_emails_livres' - 'enviar_email_digest',
       e.prioridade,
       e.cooldown_minutos,
       true,
       NULL,
       e.grupo_id
  FROM public.automation_rules e
 WHERE e.acao_tipo = 'email'
   AND e.ativo
   AND coalesce(e.acao_config->>'destinatarios_estrategia', 'cargo') <> 'motorista'
   AND e.codigo ~ '\.email$'
   AND NOT EXISTS (
     SELECT 1 FROM public.automation_rules t
      WHERE t.org_id = e.org_id
        AND t.event_type = e.event_type
        AND t.acao_tipo = 'notificacao'
   )
ON CONFLICT (codigo, org_id) DO NOTHING;

-- 7. Regras de e-mail para a equipa: desligadas. As de e-mail ao motorista ficam.
UPDATE public.automation_rules
   SET ativo = false, updated_at = now()
 WHERE acao_tipo = 'email'
   AND ativo
   AND coalesce(acao_config->>'destinatarios_estrategia', 'cargo') <> 'motorista';

-- O resumo diário das 9h só junta avisos dessas regras: o que ficou por juntar
-- não sai.
UPDATE public.notifications n
   SET digest_enviado_em = now()
  FROM public.automation_runs r
  JOIN public.automation_rules ar ON ar.id = r.rule_id
 WHERE n.rule_run_id = r.id
   AND n.digest_enviado_em IS NULL
   AND ar.acao_tipo = 'email'
   AND NOT ar.ativo
   AND coalesce((ar.acao_config->>'enviar_email_digest')::boolean, false);

-- 8. Modelos de e-mail dos avisos que nascem de triggers: desligados.
UPDATE public.notification_templates
   SET ativo = false, updated_at = now()
 WHERE canal = 'email'
   AND ativo
   AND codigo IN (
     'motorista.recibo_verde_enviado',
     'motorista.documento_enviado',
     'sistema.job_falhou',
     'assistencia.ticket_resolvido_criador',
     'assistencia.ticket_aberto_gestor'
   );

NOTIFY pgrst, 'reload schema';
