-- ============================================================
-- A viatura não pode entrar antes de sair: pgTAP
-- ============================================================
-- Ver a migração 20261224100000.
--   (1) recolha antes do início do contrato é recusada, ao criar e ao mover;
--   (2) recolha no próprio minuto ou depois passa;
--   (3) um evento antigo com data impossível continua editável noutros campos,
--       mesmo que o ecrã regrave a hora sem segundos;
--   (4) num contrato fechado, a saída não passa para depois da entrada.
-- ============================================================

begin;
select plan(12);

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

select * from finish();
rollback;
