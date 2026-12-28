-- ============================================================
-- A viatura não pode entrar antes de sair: pgTAP
-- ============================================================
-- Ver a migração 20261224100000.
--   (1) recolha antes do início do contrato é recusada, ao criar e ao mover;
--   (2) recolha no próprio minuto ou depois passa;
--   (3) um evento antigo com data impossível continua editável noutros campos,
--       mesmo que o ecrã regrave a hora sem segundos;
--   (4) num contrato fechado, a saída não passa para depois da entrada;
--   (5) num TVDE em aberto, o início fica sempre antes da próxima renovação.
-- ============================================================

begin;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000007a00ff', 'gestor@recolha-saida.pt');
insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000007a0000', 'Org Recolha Saída', 'recolha-saida');
insert into public.user_org_ativa (user_id, org_id) values
  ('00000000-0000-0000-0000-0000007a00ff', '00000000-0000-0000-0000-0000007a0000');
insert into public.viatura_marcas (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000007a0aa1', '00000000-0000-0000-0000-0000007a0000', 'Toyota');
insert into public.viatura_modelos (id, org_id, marca_id, nome) values
  ('00000000-0000-0000-0000-0000007a0ab1', '00000000-0000-0000-0000-0000007a0000',
   '00000000-0000-0000-0000-0000007a0aa1', 'Yaris');
insert into public.viaturas (id, org_id, matricula, marca_id, modelo_id) values
  ('00000000-0000-0000-0000-0000007a0e01', '00000000-0000-0000-0000-0000007a0000', 'RS-01-AA',
   '00000000-0000-0000-0000-0000007a0aa1', '00000000-0000-0000-0000-0000007a0ab1');
insert into public.clientes (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000007a0c01', '00000000-0000-0000-0000-0000007a0000', 'Cliente Recolha');
insert into public.reservas (id, org_id, codigo, data_inicio, viatura_id, cliente_id, estado) values
  ('00000000-0000-0000-0000-0000007a0f01', '00000000-0000-0000-0000-0000007a0000', 991701,
   '2026-07-05 10:00:30+00', '00000000-0000-0000-0000-0000007a0e01',
   '00000000-0000-0000-0000-0000007a0c01', 'concluida');
insert into public.contratos_renting
  (id, org_id, codigo, reserva_id, cliente_id, viatura_id, matricula, data_inicio, data_fim,
   estado_operacional, regime, created_by) values
  ('00000000-0000-0000-0000-0000007a0b01', '00000000-0000-0000-0000-0000007a0000', 991701,
   '00000000-0000-0000-0000-0000007a0f01', '00000000-0000-0000-0000-0000007a0c01',
   '00000000-0000-0000-0000-0000007a0e01', 'RS-01-AA', '2026-07-05 10:00:30+00',
   '2026-07-20 10:00+00', 'em_curso', 'rent_a_car', '00000000-0000-0000-0000-0000007a00ff');

create function pg_temp.recolha(p_id uuid, p_data timestamptz, p_tipo text default 'recolha')
returns void language sql as $$
  insert into public.calendario_eventos
    (id, org_id, titulo, tipo, data_inicio, criado_por, origem_tipo, origem_id)
  values (p_id, '00000000-0000-0000-0000-0000007a0000', 'RS01AA', p_tipo, p_data,
          '00000000-0000-0000-0000-0000007a00ff', 'contrato_renting',
          '00000000-0000-0000-0000-0000007a0b01');
$$;

-- (1)
select throws_ok(
  $$select pg_temp.recolha('00000000-0000-0000-0000-0000007a0801', '2026-07-04 10:00+00')$$,
  '23514', 'A viatura não pode entrar antes de sair. O contrato começou a 05/07/2026 11:00.',
  'recolha antes da saída é recusada com mensagem clara');

-- (2)
select lives_ok(
  $$select pg_temp.recolha('00000000-0000-0000-0000-0000007a0802', '2026-07-05 10:00+00')$$,
  'recolha no mesmo minuto da saída passa');
select lives_ok(
  $$update public.calendario_eventos set data_inicio = '2026-07-10 10:00+00'
     where id = '00000000-0000-0000-0000-0000007a0802'$$,
  'mover a recolha para depois da saída passa');
select throws_ok(
  $$update public.calendario_eventos set data_inicio = '2026-07-01 10:00+00'
     where id = '00000000-0000-0000-0000-0000007a0802'$$,
  '23514', null, 'mover a recolha para antes da saída é recusado');
select lives_ok(
  $$select pg_temp.recolha('00000000-0000-0000-0000-0000007a0803', '2026-07-04 10:00+00', 'entrega')$$,
  'os outros tipos de evento não são afectados');

select lives_ok(
  $$insert into public.calendario_eventos
      (org_id, titulo, tipo, data_inicio, dia_todo, criado_por, origem_tipo, origem_id)
    values ('00000000-0000-0000-0000-0000007a0000', 'RS01AA', 'recolha', '2026-07-04 23:00+00', true,
            '00000000-0000-0000-0000-0000007a00ff', 'contrato_renting',
            '00000000-0000-0000-0000-0000007a0b01')$$,
  'recolha "dia todo" no próprio dia da saída passa');
select throws_ok(
  $$update public.calendario_eventos set dia_todo = true, data_inicio = '2026-07-03 23:00+00'
     where id = '00000000-0000-0000-0000-0000007a0802'$$,
  '23514', null, 'recolha "dia todo" na véspera da saída é recusada');
select throws_ok(
  $$update public.calendario_eventos set tipo = 'recolha'
     where id = '00000000-0000-0000-0000-0000007a0803'$$,
  '23514', null, 'transformar outro evento em recolha com data impossível é recusado');

-- (3) A linha antiga nasce com a guarda desligada, como as que já existem.
alter table public.calendario_eventos disable trigger trg_recolha_nao_antes_da_saida;
select pg_temp.recolha('00000000-0000-0000-0000-0000007a0804', '2026-07-01 10:00:30+00');
alter table public.calendario_eventos enable trigger trg_recolha_nao_antes_da_saida;
select lives_ok(
  $$update public.calendario_eventos set descricao = 'nota', data_inicio = '2026-07-01 10:00+00'
     where id = '00000000-0000-0000-0000-0000007a0804'$$,
  'evento antigo com data impossível continua editável');
delete from public.calendario_eventos where id = '00000000-0000-0000-0000-0000007a0804';

-- (4) Fica só a recolha real: a automática, no fim contratado, também conta.
delete from public.calendario_eventos
 where origem_id = '00000000-0000-0000-0000-0000007a0b01' and tipo = 'recolha'
   and id <> '00000000-0000-0000-0000-0000007a0802';
update public.contratos_renting set estado_operacional = 'fechado'
 where id = '00000000-0000-0000-0000-0000007a0b01';
update public.calendario_eventos set realizado_em = '2026-07-10 10:00+00'
 where id = '00000000-0000-0000-0000-0000007a0802';
select throws_ok(
  $$update public.contratos_renting set data_inicio = '2026-07-12 10:00+00'
     where id = '00000000-0000-0000-0000-0000007a0b01'$$,
  '23514', 'A viatura não pode sair depois de entrar. A entrada foi a 10/07/2026 11:00.',
  'contrato fechado: a saída não passa para depois da entrada');
select lives_ok(
  $$update public.contratos_renting set data_inicio = '2026-07-06 10:00+00'
     where id = '00000000-0000-0000-0000-0000007a0b01'$$,
  'contrato fechado: corrigir a saída para uma data possível passa');

select ok(
  not has_function_privilege('anon', 'public.fn_recolha_nao_antes_da_saida()', 'execute')
  and not has_function_privilege('anon', 'public.fn_saida_nao_depois_da_recolha()', 'execute'),
  'as funções não ficam expostas a anon');

-- (5) TVDE em aberto: o caso do ticket (#1005).
insert into public.user_organizacoes (user_id, org_id, is_admin) values
  ('00000000-0000-0000-0000-0000007a00ff', '00000000-0000-0000-0000-0000007a0000', true)
  on conflict do nothing;
insert into public.viaturas (id, org_id, matricula, marca_id, modelo_id)
select ('00000000-0000-0000-0000-0000007a0e1' || n)::uuid, '00000000-0000-0000-0000-0000007a0000',
       'RS-1' || n || '-AA', '00000000-0000-0000-0000-0000007a0aa1', '00000000-0000-0000-0000-0000007a0ab1'
  from generate_series(1, 3) n;
insert into public.reservas (id, org_id, codigo, data_inicio, viatura_id, cliente_id, estado)
select ('00000000-0000-0000-0000-0000007a0f1' || n)::uuid, '00000000-0000-0000-0000-0000007a0000',
       991710 + n, '2026-10-18 09:39:40+00', ('00000000-0000-0000-0000-0000007a0e1' || n)::uuid,
       '00000000-0000-0000-0000-0000007a0c01', 'concluida'
  from generate_series(1, 3) n;
-- 1: em curso; 2: por entregar; 3: em curso, para trocar de viatura.
insert into public.contratos_renting
  (id, org_id, codigo, reserva_id, cliente_id, viatura_id, matricula, data_inicio,
   proxima_renovacao_em, estado_operacional, estado_financeiro, regime, is_longa_duracao,
   renovacao_opcao, created_by)
select ('00000000-0000-0000-0000-0000007a0b1' || n)::uuid, '00000000-0000-0000-0000-0000007a0000',
       991710 + n, ('00000000-0000-0000-0000-0000007a0f1' || n)::uuid,
       '00000000-0000-0000-0000-0000007a0c01', ('00000000-0000-0000-0000-0000007a0e1' || n)::uuid,
       'RS-1' || n || '-AA', '2026-10-18 09:39:40+00', '2026-11-18 10:39:40+00',
       (case n when 2 then 'agendado' else 'em_curso' end)::public.contrato_estado_operacional_enum,
       'pendente', 'tvde', true, 'mesmo_dia_cada_mes', '00000000-0000-0000-0000-0000007a00ff'
  from generate_series(1, 3) n;

select throws_ok(
  $$update public.contratos_renting set data_inicio = '2026-12-10 12:00+00'
     where id = '00000000-0000-0000-0000-0000007a0b11'$$,
  '23514', 'A saída tem de ser antes da próxima renovação (18/11/2026 10:39).',
  'TVDE em curso: início depois da próxima renovação é recusado');
select lives_ok(
  $$update public.contratos_renting set data_inicio = '2026-10-20 12:00+00'
     where id = '00000000-0000-0000-0000-0000007a0b11'$$,
  'TVDE em curso: corrigir o início para uma data possível passa');

update public.contratos_renting set data_inicio = '2026-12-10 12:00+00'
 where id = '00000000-0000-0000-0000-0000007a0b12';
select is(
  (select proxima_renovacao_em from public.contratos_renting
    where id = '00000000-0000-0000-0000-0000007a0b12'),
  '2027-01-10 12:00+00'::timestamptz,
  'TVDE por entregar: adiar o início recalcula a próxima renovação');

alter table public.contratos_renting disable trigger trg_b_tvde_inicio_antes_da_renovacao;
update public.contratos_renting set data_inicio = '2026-12-10 12:00:25+00'
 where id = '00000000-0000-0000-0000-0000007a0b11';
alter table public.contratos_renting enable trigger trg_b_tvde_inicio_antes_da_renovacao;
select lives_ok(
  $$update public.contratos_renting set observacoes = 'nota', data_inicio = '2026-12-10 12:00+00'
     where id = '00000000-0000-0000-0000-0000007a0b11'$$,
  'TVDE antigo já com datas impossíveis continua editável');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000007a00ff', true);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000007a00ff","role":"authenticated"}', true);
create temp table trocado on commit drop as
  select public.criar_versao_contrato_renting('00000000-0000-0000-0000-0000007a0b13', 'Avaria',
           '2026-12-10 12:00+00'::timestamptz, null::uuid) as id;
select is(
  (select c.proxima_renovacao_em from public.contratos_renting c join trocado t on t.id = c.id),
  '2026-12-18 10:39:40+00'::timestamptz,
  'trocar a viatura com a renovação em atraso avança a próxima renovação no ciclo');

select ok(
  not has_function_privilege('anon', 'public.fn_tvde_inicio_antes_da_renovacao()', 'execute')
  and not has_function_privilege('authenticated', 'public.fn_tvde_inicio_antes_da_renovacao()', 'execute'),
  'a função do TVDE não fica exposta');

select * from finish();
rollback;
