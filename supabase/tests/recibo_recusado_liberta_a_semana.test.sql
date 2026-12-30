-- ============================================================
-- Recibo verde recusado liberta a semana: pgTAP. Ver a migração 20261230120000.
-- ============================================================

begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000005e01ff', 'bootstrap@recibo-rec.pt');
insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000005e0000', 'Org Recibo', 'recibo-rec');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000005e0103', 'motorista@recibo-rec.pt');
insert into public.user_org_ativa (user_id, org_id) values
  ('00000000-0000-0000-0000-0000005e0103', '00000000-0000-0000-0000-0000005e0000')
on conflict (user_id) do update set org_id = excluded.org_id;
insert into public.user_organizacoes (user_id, org_id, is_admin) values
  ('00000000-0000-0000-0000-0000005e0103', '00000000-0000-0000-0000-0000005e0000', false)
on conflict (user_id, org_id) do update set is_admin = false;
insert into public.motoristas_ativos (id, org_id, nome, user_id) values
  ('00000000-0000-0000-0000-0000005e0401', '00000000-0000-0000-0000-0000005e0000', 'Motorista Recibo', '00000000-0000-0000-0000-0000005e0103');

-- Como o motorista, com a sessão dele: é assim que a app grava.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000005e0103","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values ('00000000-0000-0000-0000-0000005e0401', '00000000-0000-0000-0000-0000005e0103', 'primeiro', 'x/1.pdf', '2026-12-21')$$,
  'o motorista entrega o recibo da semana');
select throws_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values ('00000000-0000-0000-0000-0000005e0401', '00000000-0000-0000-0000-0000005e0103', 'repetido', 'x/2.pdf', '2026-12-21')$$,
  '23505', null, 'com um à espera, um segundo para a mesma semana é recusado');

reset role;
update public.motorista_recibos set status = 'rejeitado' where descricao = 'primeiro'
  and motorista_id = '00000000-0000-0000-0000-0000005e0401';
set local role authenticated;

select lives_ok(
  $$insert into public.motorista_recibos (motorista_id, user_id, descricao, ficheiro_url, semana_referencia_inicio)
    values ('00000000-0000-0000-0000-0000005e0401', '00000000-0000-0000-0000-0000005e0103', 'corrigido', 'x/3.pdf', '2026-12-21')$$,
  'depois da recusa, o motorista envia outro para a mesma semana');

reset role;
select is((select count(*)::int from public.motorista_recibos
            where motorista_id = '00000000-0000-0000-0000-0000005e0401'),
  2, 'o recusado fica como histórico');
select throws_ok(
  $$update public.motorista_recibos set status = 'validado'
     where motorista_id = '00000000-0000-0000-0000-0000005e0401' and descricao = 'primeiro'$$,
  '23505', null, 'o recusado não volta a valer com outro já entregue');
select lives_ok(
  $$insert into public.motorista_recibos (org_id, motorista_id, descricao, ficheiro_url, semana_referencia_inicio, tipo, status)
    values ('00000000-0000-0000-0000-0000005e0000', '00000000-0000-0000-0000-0000005e0401', 'resumo', 'x/4.pdf', '2026-12-21', 'relatorio', 'validado')$$,
  'o resumo da equipa convive com o recibo da mesma semana');
select throws_ok(
  $$insert into public.motorista_recibos (org_id, motorista_id, descricao, ficheiro_url, semana_referencia_inicio, tipo, status)
    values ('00000000-0000-0000-0000-0000005e0000', '00000000-0000-0000-0000-0000005e0401', 'resumo 2', 'x/5.pdf', '2026-12-21', 'relatorio', 'validado')$$,
  '23505', null, 'só há um resumo por semana');
select is((select count(*)::int from pg_constraint where conname = 'unique_motorista_semana'),
  0, 'a regra antiga saiu');

select * from finish();
rollback;
