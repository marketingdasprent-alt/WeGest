-- ============================================================
-- O motorista só entrega recibos por validar: pgTAP. Ver a migração 20261230130000.
-- ============================================================

begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000006e01ff', 'bootstrap@recibo-val.pt');
insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000006e0000', 'Org Recibo Val', 'recibo-val'),
  ('00000000-0000-0000-0000-0000006e0001', 'Outra Org', 'recibo-val-2');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000006e0101', 'admin@recibo-val.pt'),
  ('00000000-0000-0000-0000-0000006e0103', 'motorista@recibo-val.pt'),
  ('00000000-0000-0000-0000-0000006e0104', 'colega@recibo-val.pt');
insert into public.user_org_ativa (user_id, org_id) values
  ('00000000-0000-0000-0000-0000006e0101', '00000000-0000-0000-0000-0000006e0000'),
  ('00000000-0000-0000-0000-0000006e0103', '00000000-0000-0000-0000-0000006e0000'),
  ('00000000-0000-0000-0000-0000006e0104', '00000000-0000-0000-0000-0000006e0000')
on conflict (user_id) do update set org_id = excluded.org_id;
insert into public.user_organizacoes (user_id, org_id, is_admin) values
  ('00000000-0000-0000-0000-0000006e0101', '00000000-0000-0000-0000-0000006e0000', true),
  ('00000000-0000-0000-0000-0000006e0103', '00000000-0000-0000-0000-0000006e0000', false),
  ('00000000-0000-0000-0000-0000006e0104', '00000000-0000-0000-0000-0000006e0000', false)
on conflict (user_id, org_id) do update set is_admin = excluded.is_admin;
insert into public.motoristas_ativos (id, org_id, nome, user_id) values
  ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0000', 'Motorista', '00000000-0000-0000-0000-0000006e0103'),
  ('00000000-0000-0000-0000-0000006e0402', '00000000-0000-0000-0000-0000006e0000', 'Colega', '00000000-0000-0000-0000-0000006e0104');

-- Como o motorista, com a sessão dele.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000006e0103","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, periodo_referencia, semana_referencia_inicio, valor_total, ficheiro_url, nome_ficheiro, status)
    values ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'normal', 'semana', '2026-12-21', 100, 'x/1.pdf', '1.pdf', 'submetido')$$,
  'o motorista entrega o recibo como a app o grava');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio, status)
    values ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/2.pdf', '2026-12-14', 'validado')$$,
  '42501', null, 'não grava um recibo já validado');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio, validado_por)
    values ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/3.pdf', '2026-12-14', '00000000-0000-0000-0000-0000006e0103')$$,
  '42501', null, 'não preenche quem validou');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio, data_validacao)
    values ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/4.pdf', '2026-12-14', now())$$,
  '42501', null, 'não preenche a data de validação');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio, tipo)
    values ('00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/5.pdf', '2026-12-14', 'relatorio')$$,
  '42501', null, 'não grava um resumo da equipa');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values ('00000000-0000-0000-0000-0000006e0402', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/6.pdf', '2026-12-14')$$,
  '42501', null, 'não grava na ficha de outro motorista');
select throws_ok(
  $$insert into public.motorista_recibos (org_id, motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values ('00000000-0000-0000-0000-0000006e0001', '00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/7.pdf', '2026-12-14')$$,
  '42501', null, 'não grava noutra empresa');
select throws_ok(
  $$insert into public.motorista_recibos (org_id, motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values (null, '00000000-0000-0000-0000-0000006e0401', '00000000-0000-0000-0000-0000006e0103', 'falso', 'x/8.pdf', '2026-12-14')$$,
  '42501', null, 'não grava sem empresa');

-- A equipa continua a gravar em nome do motorista.
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000006e0101","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio, status)
    values ('00000000-0000-0000-0000-0000006e0402', '00000000-0000-0000-0000-0000006e0101', 'pela equipa', 'x/9.pdf', '2026-12-21', 'submetido')$$,
  'a equipa adiciona um recibo pelo motorista');
select lives_ok(
  $$insert into public.motorista_recibos (motorista_id, descricao, ficheiro_url, semana_referencia_inicio, tipo, status, data_validacao)
    values ('00000000-0000-0000-0000-0000006e0401', 'resumo', 'x/10.pdf', '2026-12-21', 'relatorio', 'validado', now())$$,
  'a equipa envia o resumo da semana para a conta');

reset role;
select is((select count(*)::int from public.motorista_recibos where descricao = 'falso'
            and org_id is not distinct from '00000000-0000-0000-0000-0000006e0000'),
  0, 'nenhuma tentativa recusada ficou gravada');

select * from finish();
rollback;
