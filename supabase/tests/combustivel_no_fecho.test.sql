-- ============================================================
-- Combustível em falta no fecho — pelo canal do regime
-- ============================================================
-- Corre com:  supabase start  &&  supabase test db
--
-- As provas defendem, por ordem:
--   * sem preço na organização não se cobra, nem depois se o preço aparecer;
--   * fechar cobra pelo canal certo, corrigir o nível recalcula ao preço do
--     fecho, gravar sem mudar nada não mexe, reverter retira;
--   * "não cobrar", nível a subir, nível ilegível, contratos já fechados e
--     versões substituídas não cobram;
--   * o que já foi faturado ou pago não se mexe, o que ficou por faturar corrige-se;
--   * escrever directamente nas colunas do fecho não cobra nem apaga nada;
--   * a versão nova não herda a escolha nem a linha do fecho.
-- ============================================================

begin;
select plan(34);

-- Bootstrap: consome a vaga de "primeiro utilizador da instalação".
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000ea1ff', 'bootstrap@combf.pt');

insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000000ea000', 'Org Comb A', 'combf-a'),
  ('00000000-0000-0000-0000-0000000eb000', 'Org Comb B', 'combf-b');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000ea101', 'admin@combf.pt');

insert into public.user_org_ativa (user_id, org_id) values
  ('00000000-0000-0000-0000-0000000ea101', '00000000-0000-0000-0000-0000000ea000');

insert into public.user_organizacoes (user_id, org_id, is_admin) values
  ('00000000-0000-0000-0000-0000000ea101', '00000000-0000-0000-0000-0000000ea000', true)
on conflict (user_id, org_id) do update set is_admin = excluded.is_admin;

insert into public.viatura_marcas (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000000eaa01', '00000000-0000-0000-0000-0000000ea000', 'Opel'),
  ('00000000-0000-0000-0000-0000000eab01', '00000000-0000-0000-0000-0000000eb000', 'Opel');
insert into public.viatura_modelos (id, org_id, marca_id, nome) values
  ('00000000-0000-0000-0000-0000000ed001', '00000000-0000-0000-0000-0000000ea000',
   '00000000-0000-0000-0000-0000000eaa01', 'Astra'),
  ('00000000-0000-0000-0000-0000000edb01', '00000000-0000-0000-0000-0000000eb000',
   '00000000-0000-0000-0000-0000000eab01', 'Corsa');

-- Uma viatura, uma reserva e um contrato por caso (sufixo 1..6 na org A, b1 na B).
insert into public.viaturas (id, org_id, matricula, marca_id, modelo_id)
select ('00000000-0000-0000-0000-0000000ee00' || n)::uuid, '00000000-0000-0000-0000-0000000ea000',
       'CB-0' || n || '-AA', '00000000-0000-0000-0000-0000000eaa01', '00000000-0000-0000-0000-0000000ed001'
  from generate_series(1, 6) n;
insert into public.viaturas (id, org_id, matricula, marca_id, modelo_id) values
  ('00000000-0000-0000-0000-0000000eeb01', '00000000-0000-0000-0000-0000000eb000', 'CB-01-BB',
   '00000000-0000-0000-0000-0000000eab01', '00000000-0000-0000-0000-0000000edb01');

insert into public.clientes (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000000ef001', '00000000-0000-0000-0000-0000000ea000', 'Cliente Comb A'),
  ('00000000-0000-0000-0000-0000000efb01', '00000000-0000-0000-0000-0000000eb000', 'Cliente Comb B');

insert into public.motoristas_ativos (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000000e1101', '00000000-0000-0000-0000-0000000ea000', 'Motorista Comb');

-- reserva_id é NOT NULL: cada contrato precisa da sua reserva.
insert into public.reservas (id, org_id, codigo, data_inicio, viatura_id, cliente_id, estado)
select ('00000000-0000-0000-0000-0000000ec40' || n)::uuid, '00000000-0000-0000-0000-0000000ea000', 980000 + n,
       '2026-10-01T10:00:00Z', ('00000000-0000-0000-0000-0000000ee00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ef001', 'concluida'
  from generate_series(1, 6) n;
insert into public.reservas (id, org_id, codigo, data_inicio, viatura_id, cliente_id, estado) values
  ('00000000-0000-0000-0000-0000000ec4b1', '00000000-0000-0000-0000-0000000eb000', 980099,
   '2026-10-01T10:00:00Z', '00000000-0000-0000-0000-0000000eeb01', '00000000-0000-0000-0000-0000000efb01', 'concluida');

-- created_by: a trigger de abertura cria o evento de entrega com criado_por NOT NULL.
insert into public.contratos_renting
  (id, org_id, reserva_id, cliente_id, viatura_id, matricula, data_inicio, data_fim,
   estado_operacional, estado_financeiro, regime, taxa_iva, is_longa_duracao,
   combustivel_saida, combustivel_entrada, created_by)
select ('00000000-0000-0000-0000-0000000ec00' || n)::uuid, '00000000-0000-0000-0000-0000000ea000',
       ('00000000-0000-0000-0000-0000000ec40' || n)::uuid, '00000000-0000-0000-0000-0000000ef001',
       ('00000000-0000-0000-0000-0000000ee00' || n)::uuid, 'CB-0' || n || '-AA',
       '2026-10-01T10:00:00Z', case when regime = 'tvde' then null else '2026-10-31T10:00:00Z'::timestamptz end,
       estado::contrato_estado_operacional_enum, 'pendente', regime::contrato_regime_enum, 23, false,
       saida, entrada, '00000000-0000-0000-0000-0000000ea101'
  from (values
    (1, 'rent_a_car', 'Cheio', '5/8',   'em_curso'),  -- R1: faltam 3/8
    (2, 'tvde',       'Cheio', '3/4',   'em_curso'),  -- T1: TVDE com motorista, faltam 2/8
    (3, 'tvde',       'Cheio', '3/4',   'em_curso'),  -- T2: TVDE sem motorista
    (4, 'rent_a_car', '1/2',   'Cheio', 'em_curso'),  -- R2: voltou com mais
    (5, 'rent_a_car', 'Cheio', '1/2',   'fechado'),   -- V: fechou antes desta regra
    (6, 'rent_a_car', 'Cheio', '1/2',   'em_curso')   -- R3: vai ser substituído
  ) as t(n, regime, saida, entrada, estado);

insert into public.contratos_renting
  (id, org_id, reserva_id, cliente_id, viatura_id, matricula, data_inicio, data_fim,
   estado_operacional, estado_financeiro, regime, taxa_iva, is_longa_duracao,
   combustivel_saida, combustivel_entrada, created_by)
values
  ('00000000-0000-0000-0000-0000000ec0b1', '00000000-0000-0000-0000-0000000eb000',
   '00000000-0000-0000-0000-0000000ec4b1', '00000000-0000-0000-0000-0000000efb01',
   '00000000-0000-0000-0000-0000000eeb01', 'CB-01-BB', '2026-10-01T10:00:00Z', '2026-10-31T10:00:00Z',
   'em_curso', 'pendente', 'rent_a_car', 23, false,
   'Cheio', '1/4', '00000000-0000-0000-0000-0000000ea101');

insert into public.contrato_condutores (org_id, contrato_id, motorista_id, is_principal) values
  ('00000000-0000-0000-0000-0000000ea000', '00000000-0000-0000-0000-0000000ec002',
   '00000000-0000-0000-0000-0000000e1101', true);

create function pg_temp.linha(p_contrato uuid) returns text language sql as $$
  select string_agg(extra_nome || '|' || total, ';') from public.contrato_extras
   where contrato_id = p_contrato and extra_nome like 'Combustível em falta%';
$$;
create function pg_temp.debito(p_contrato uuid) returns text language sql as $$
  select string_agg(concat_ws('|', motorista_id, tipo, status, valor), ';') from public.motorista_financeiro
   where referencia = 'combustivel_fecho:' || p_contrato;
$$;

select ok(not has_function_privilege('authenticated', 'public.fn_combustivel_cobrar_fecho()', 'EXECUTE'),
  'a função que lança não está exposta à API');
select throws_ok(
  $$ update public.org_definicoes set combustivel_preco_oitavo = 0
      where org_id = '00000000-0000-0000-0000-0000000ea000' $$,
  '23514', null, 'preço 0 é recusado: para não cobrar deixa-se vazio');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ea101', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ea101","role":"authenticated"}', true);

-- ── Sem preço ──────────────────────────────────────────────
update public.contratos_renting set estado_operacional = 'fechado' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'sem preço definido não se cobra');

update public.org_definicoes set combustivel_preco_oitavo = 12.50
 where org_id = '00000000-0000-0000-0000-0000000ea000';
update public.contratos_renting set combustivel_entrada = '1/2' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'e definir o preço depois não cobra um fecho antigo');

-- ── Rent-a-car: linha nos extras ───────────────────────────
update public.contratos_renting set estado_operacional = 'em_curso', combustivel_entrada = '5/8' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'antes de fechar não se lança nada');
update public.contratos_renting set estado_operacional = 'fechado' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (3/8 × 12,50 €)|37.50',
  'rent-a-car fechado: linha nos extras');
select ok((select combustivel_avaliado_em is not null and combustivel_preco_oitavo = 12.50
             from public.contratos_renting where id = '00000000-0000-0000-0000-0000000ec001'), 'o fecho guarda quando avaliou e a que preço');

update public.org_definicoes set combustivel_preco_oitavo = 20
 where org_id = '00000000-0000-0000-0000-0000000ea000';
update public.contratos_renting set combustivel_entrada = '3/4' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 12,50 €)|25.00',
  'corrigir o nível recalcula, ao preço que valia no fecho');

create temp table antes on commit drop as
  select combustivel_avaliado_em as em from public.contratos_renting where id = '00000000-0000-0000-0000-0000000ec001';
update public.contratos_renting set combustivel_entrada = combustivel_entrada where id = '00000000-0000-0000-0000-0000000ec001';
select is((select combustivel_avaliado_em from public.contratos_renting where id = '00000000-0000-0000-0000-0000000ec001'), (select em from antes),
  'gravar o contrato sem mudar o nível não reavalia');

update public.contratos_renting set cobrar_combustivel = false where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'não cobrar retira a linha');
update public.contratos_renting set cobrar_combustivel = true where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 12,50 €)|25.00', 'e voltar a cobrar repõe-na');

update public.contratos_renting set combustivel_entrada = 'uns dois dedos' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'nível que não se lê em oitavos não cobra');

update public.contratos_renting set combustivel_entrada = '3/4' where id = '00000000-0000-0000-0000-0000000ec001';
update public.contratos_renting set estado_operacional = 'em_curso' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), null, 'reverter o fecho retira a linha');

-- ── Já faturado ────────────────────────────────────────────
update public.contratos_renting set estado_financeiro = 'facturado' where id = '00000000-0000-0000-0000-0000000ec001';
update public.contratos_renting set estado_operacional = 'fechado' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'fechar um contrato já faturado lança a linha, para faturar à parte');
update public.contratos_renting set combustivel_entrada = 'Reserva' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (8/8 × 20,00 €)|160.00',
  'ainda sem fatura, corrigir o nível recalcula');
update public.contratos_renting set combustivel_entrada = '3/4' where id = '00000000-0000-0000-0000-0000000ec001';
insert into public.contrato_cobrancas
  (id, org_id, contrato_id, periodo_de, periodo_ate, descricao, destinatario_id, destinatario_papel, destinatario_nome,
   valor_sem_iva, estado, created_at)
values
  ('00000000-0000-0000-0000-0000000ecb01', '00000000-0000-0000-0000-0000000ea000', '00000000-0000-0000-0000-0000000ec001',
   '2026-10-31', '2026-10-31', 'Factura · Diferenças do fecho (combustível)', '00000000-0000-0000-0000-0000000ef001', 'cliente', 'Cliente Comb A',
   40, 'emitida', clock_timestamp());
update public.contratos_renting set combustivel_entrada = 'Reserva' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'com fatura emitida depois do fecho não se mexe');
update public.contrato_cobrancas set estado = 'anulada' where id = '00000000-0000-0000-0000-0000000ecb01';
update public.contratos_renting set combustivel_entrada = '1/2' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (4/8 × 20,00 €)|80.00',
  'anulada essa fatura, volta a corrigir-se');
update public.contratos_renting set combustivel_entrada = '3/4' where id = '00000000-0000-0000-0000-0000000ec001';

-- ── Escrita directa nas colunas do fecho ───────────────────
update public.contratos_renting set combustivel_avaliado_em = null where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'apagar a avaliação à mão não retira a linha');
update public.contratos_renting set combustivel_preco_oitavo = 9999, combustivel_entrada = '5/8' where id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (3/8 × 20,00 €)|60.00',
  'nem se muda o preço do fecho à boleia de uma correcção');
update public.contratos_renting set combustivel_entrada = '3/4' where id = '00000000-0000-0000-0000-0000000ec001';

-- ── TVDE ───────────────────────────────────────────────────
update public.contratos_renting set estado_operacional = 'fechado', data_fim = now() where id = '00000000-0000-0000-0000-0000000ec002';
select is(pg_temp.debito('00000000-0000-0000-0000-0000000ec002'), '00000000-0000-0000-0000-0000000e1101|debito|pendente|40.00',
  'TVDE fechado: débito pendente ao motorista');
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec002'), null, 'e nenhuma linha no contrato');
update public.contratos_renting set combustivel_entrada = '1/2' where id = '00000000-0000-0000-0000-0000000ec002';
select is(pg_temp.debito('00000000-0000-0000-0000-0000000ec002'), '00000000-0000-0000-0000-0000000e1101|debito|pendente|80.00',
  'corrigir o nível troca o débito, não soma outro');
update public.motorista_financeiro set status = 'pago', data_pagamento = current_date
 where referencia = 'combustivel_fecho:' || '00000000-0000-0000-0000-0000000ec002';
update public.contratos_renting set combustivel_entrada = 'Reserva' where id = '00000000-0000-0000-0000-0000000ec002';
select is(pg_temp.debito('00000000-0000-0000-0000-0000000ec002'), '00000000-0000-0000-0000-0000000e1101|debito|pago|80.00',
  'débito já pago não é mexido nem duplicado');
update public.contratos_renting set combustivel_avaliado_em = null where id = '00000000-0000-0000-0000-0000000ec002';
update public.contratos_renting set combustivel_avaliado_em = now(), combustivel_preco_oitavo = 9999 where id = '00000000-0000-0000-0000-0000000ec002';
select is(pg_temp.debito('00000000-0000-0000-0000-0000000ec002'), '00000000-0000-0000-0000-0000000e1101|debito|pago|80.00',
  'nem escrevendo directamente nas colunas do fecho');

update public.contratos_renting set estado_operacional = 'fechado', data_fim = now() where id = '00000000-0000-0000-0000-0000000ec003';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec003'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'TVDE sem motorista: fica a linha no contrato, para não se perder');
-- O contrato pode voltar a pendente com a fatura ainda válida.
insert into public.contrato_cobrancas
  (id, org_id, contrato_id, periodo_de, periodo_ate, descricao, destinatario_id, destinatario_papel, destinatario_nome,
   valor_sem_iva, estado, created_at)
values
  ('00000000-0000-0000-0000-0000000ecb03', '00000000-0000-0000-0000-0000000ea000', '00000000-0000-0000-0000-0000000ec003',
   '2026-10-31', '2026-10-31', 'Factura', '00000000-0000-0000-0000-0000000ef001', 'cliente', 'Cliente Comb A',
   40, 'emitida', clock_timestamp());
update public.contratos_renting set combustivel_entrada = 'Reserva' where id = '00000000-0000-0000-0000-0000000ec003';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec003'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'contrato pendente mas com fatura emitida: a linha não se mexe');

-- ── O que não cobra ────────────────────────────────────────
update public.contratos_renting set estado_operacional = 'fechado' where id = '00000000-0000-0000-0000-0000000ec004';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec004'), null, 'voltou com mais combustível: nada a cobrar');
update public.contratos_renting set combustivel_entrada = '1/4' where id = '00000000-0000-0000-0000-0000000ec005';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec005'), null, 'contrato fechado antes desta regra não é cobrado, mesmo mexendo no nível');
update public.contratos_renting set combustivel_avaliado_em = now(), combustivel_preco_oitavo = 50 where id = '00000000-0000-0000-0000-0000000ec005';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec005'), null, 'nem marcando-o à mão como avaliado');
update public.contratos_renting set estado_operacional = 'fechado', substituido_em = now() where id = '00000000-0000-0000-0000-0000000ec006';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec006'), null, 'versão substituída não leva a cobrança do fecho');
update public.contratos_renting set estado_operacional = 'fechado' where id = '00000000-0000-0000-0000-0000000ec0b1';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec0b1'), null, 'o preço de uma organização não se aplica a outra');

-- ── Versão nova ────────────────────────────────────────────
insert into public.reservas (id, org_id, codigo, data_inicio, viatura_id, cliente_id, estado) values
  ('00000000-0000-0000-0000-0000000ec407', '00000000-0000-0000-0000-0000000ea000', 980007,
   '2026-11-01T10:00:00Z', '00000000-0000-0000-0000-0000000ee006', '00000000-0000-0000-0000-0000000ef001', 'concluida');
insert into public.contratos_renting
  (id, org_id, reserva_id, cliente_id, viatura_id, matricula, data_inicio, data_fim,
   estado_operacional, estado_financeiro, regime, taxa_iva, is_longa_duracao,
   cobrar_combustivel, combustivel_preco_oitavo, combustivel_avaliado_em, created_by)
values
  ('00000000-0000-0000-0000-0000000ec007', '00000000-0000-0000-0000-0000000ea000',
   '00000000-0000-0000-0000-0000000ec407', '00000000-0000-0000-0000-0000000ef001',
   '00000000-0000-0000-0000-0000000ee006', 'CB-06-AA', '2026-11-01T10:00:00Z', '2026-11-30T10:00:00Z',
   'em_curso', 'pendente', 'rent_a_car', 23, false,
   false, 99, now(), '00000000-0000-0000-0000-0000000ea101');
select results_eq(
  $$ select cobrar_combustivel, combustivel_preco_oitavo, combustivel_avaliado_em
       from public.contratos_renting where id = '00000000-0000-0000-0000-0000000ec007' $$,
  $$ values (true, null::numeric, null::timestamptz) $$,
  'contrato novo começa a cobrar e por avaliar');

-- Como a troca de viatura faz: copia os extras todos da versão antiga.
insert into public.contrato_extras (org_id, contrato_id, extra_id, extra_nome, preco_unidade, tipo_calculo, quantidade, total)
select org_id, '00000000-0000-0000-0000-0000000ec007', extra_id, extra_nome, preco_unidade, tipo_calculo, quantidade, total
  from public.contrato_extras where contrato_id = '00000000-0000-0000-0000-0000000ec001';
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec007'), null, 'a linha do fecho não passa para a versão nova');

-- Como o formulário faz ao gravar: apaga e volta a inserir.
create temp table copia on commit drop as select * from public.contrato_extras where contrato_id = '00000000-0000-0000-0000-0000000ec001';
delete from public.contrato_extras where contrato_id = '00000000-0000-0000-0000-0000000ec001';
insert into public.contrato_extras select * from copia;
select is(pg_temp.linha('00000000-0000-0000-0000-0000000ec001'), 'Combustível em falta no fecho (2/8 × 20,00 €)|40.00',
  'mas gravar o contrato fechado mantém-na');

select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '', true);

select * from finish();
rollback;
