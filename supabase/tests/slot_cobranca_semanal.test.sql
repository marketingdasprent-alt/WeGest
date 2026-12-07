-- ============================================================
-- Slot cobrado todas as semanas (pgTAP)
-- ============================================================
-- slot_semana_cobranca = 0: gerar_slot_mensal_motoristas() lança o
-- valor em todas as segundas-feiras, uma vez por semana. Trocar de modo
-- a meio do mês não cobra o mesmo mês duas vezes.
-- Novembro 2026: segundas 02, 09, 16, 23 e 30; dezembro começa a 07.
-- ============================================================

begin;
select plan(12);

insert into public.organizacoes (id, nome, codigo, slot_mensal_automatico) values
  ('00000000-0000-0000-0000-0000005b0001', 'Org Slot Semanal', 'slot-semanal-on', true);

insert into public.motoristas_ativos (id, org_id, nome, status_ativo, is_slot, slot_valor_semanal, slot_semana_cobranca) values
  -- semanal desde o início
  ('00000000-0000-0000-0000-0000005bc001', '00000000-0000-0000-0000-0000005b0001', 'Slot Semanal', true, true, 100, 0),
  -- passou a semanal depois de pagar a mensalidade de novembro
  ('00000000-0000-0000-0000-0000005bc002', '00000000-0000-0000-0000-0000005b0001', 'Slot Mensal Para Semanal', true, true, 100, 0),
  -- passou a mensal (3ª semana) depois de pagar a 1ª semana de novembro
  ('00000000-0000-0000-0000-0000005bc003', '00000000-0000-0000-0000-0000005b0001', 'Slot Semanal Para Mensal', true, true, 400, 3);

insert into public.motorista_financeiro
  (org_id, motorista_id, tipo, categoria, descricao, valor, data_movimento, status, referencia) values
  ('00000000-0000-0000-0000-0000005b0001', '00000000-0000-0000-0000-0000005bc002', 'debito', 'slot_mensal',
   'Mensalidade slot — 11/2026', 400, '2026-11-02', 'pendente',
   'slot-auto:00000000-0000-0000-0000-0000005bc002:2026-11'),
  ('00000000-0000-0000-0000-0000005b0001', '00000000-0000-0000-0000-0000005bc003', 'debito', 'slot_mensal',
   'Slot semanal — 02/11/2026', 100, '2026-11-02', 'pendente',
   'slot-auto:00000000-0000-0000-0000-0000005bc003:sem:2026-11-02');

select is(public.gerar_slot_mensal_motoristas('2026-11-04'), 1, 'semanal lança na 1ª segunda-feira');

select results_eq(
  $$ select valor, data_movimento, categoria, tipo, status, descricao, referencia
       from public.motorista_financeiro
      where motorista_id = '00000000-0000-0000-0000-0000005bc001' $$,
  $$ values (100.00::numeric, '2026-11-02'::date, 'slot_mensal'::text, 'debito'::text, 'pendente'::text,
             'Slot semanal — 02/11/2026'::text,
             'slot-auto:00000000-0000-0000-0000-0000005bc001:sem:2026-11-02'::text) $$,
  'débito semanal com o valor da semana e referência da segunda-feira'
);

select is(public.gerar_slot_mensal_motoristas('2026-11-02'), 0, 'segunda corrida na mesma semana não duplica');

select is(public.gerar_slot_mensal_motoristas('2026-11-09'), 1, 'semanal volta a lançar na 2ª segunda-feira');

select is(
  (select count(*)::int from public.motorista_financeiro where motorista_id = '00000000-0000-0000-0000-0000005bc002'),
  1, 'semanal não cobra semanas de um mês já pago pela mensalidade'
);

select is(public.gerar_slot_mensal_motoristas('2026-11-16'), 1, '3ª segunda-feira lança só o semanal');

select is(
  (select count(*)::int from public.motorista_financeiro where motorista_id = '00000000-0000-0000-0000-0000005bc003'),
  1, 'mensalidade não é cobrada num mês que já teve semanas'
);

select is(public.gerar_slot_mensal_motoristas('2026-11-30'), 1, 'semanal também lança na 5ª segunda-feira');

select is(public.gerar_slot_mensal_motoristas('2026-12-07'), 2, 'em dezembro o que passou a semanal começa a ser cobrado');

select is(
  (select count(*)::int from public.motorista_financeiro where motorista_id = '00000000-0000-0000-0000-0000005bc001'),
  5, 'semanal: uma linha por segunda-feira corrida'
);

select throws_ok(
  $$ update public.motoristas_ativos set slot_semana_cobranca = 5
      where id = '00000000-0000-0000-0000-0000005bc001' $$,
  '23514', null, 'semana 5 continua recusada'
);

select lives_ok(
  $$ update public.motoristas_ativos set slot_semana_cobranca = 0
      where id = '00000000-0000-0000-0000-0000005bc003' $$,
  '0 (semanal) é aceite'
);

select * from finish();
rollback;
