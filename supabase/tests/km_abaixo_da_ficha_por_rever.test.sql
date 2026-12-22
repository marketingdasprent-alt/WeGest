-- ============================================================
-- Km do motorista abaixo da ficha: fica por rever e só a equipa corrige a
-- viatura — pgTAP. Ver a migração 20261222150000.
-- ============================================================

begin;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000004d01ff', 'bootstrap@km-rever.pt');
insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000004d0000', 'Org Km Rever', 'km-rever');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000004d0101', 'edita@km-rever.pt'),
  ('00000000-0000-0000-0000-0000004d0102', 'semperm@km-rever.pt');
insert into public.user_org_ativa (user_id, org_id) values
  ('00000000-0000-0000-0000-0000004d0101', '00000000-0000-0000-0000-0000004d0000'),
  ('00000000-0000-0000-0000-0000004d0102', '00000000-0000-0000-0000-0000004d0000');
insert into public.user_organizacoes (user_id, org_id, is_admin) values
  ('00000000-0000-0000-0000-0000004d0101', '00000000-0000-0000-0000-0000004d0000', true),
  ('00000000-0000-0000-0000-0000004d0102', '00000000-0000-0000-0000-0000004d0000', false);

insert into public.organizacoes (id, nome, codigo) values
  ('00000000-0000-0000-0000-0000004d0009', 'Org Km Outra', 'km-outra');
insert into public.viatura_marcas (id, org_id, nome) values
  ('00000000-0000-0000-0000-0000004d0a01', '00000000-0000-0000-0000-0000004d0000', 'Opel');
insert into public.viatura_modelos (id, org_id, marca_id, nome) values
  ('00000000-0000-0000-0000-0000004d0b01', '00000000-0000-0000-0000-0000004d0000', '00000000-0000-0000-0000-0000004d0a01', 'Astra');
insert into public.viaturas (id, org_id, matricula, marca_id, modelo_id, km_atual) values
  ('00000000-0000-0000-0000-0000004d0201', '00000000-0000-0000-0000-0000004d0000', 'KM-01-RV', '00000000-0000-0000-0000-0000004d0a01', '00000000-0000-0000-0000-0000004d0b01', 194220),
  ('00000000-0000-0000-0000-0000004d0202', '00000000-0000-0000-0000-0000004d0000', 'KM-02-RV', '00000000-0000-0000-0000-0000004d0a01', '00000000-0000-0000-0000-0000004d0b01', 50000);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000004d0103', 'motorista@km-rever.pt');
insert into public.motoristas_ativos (id, org_id, nome, user_id) values
  ('00000000-0000-0000-0000-0000004d0401', '00000000-0000-0000-0000-0000004d0000', 'Motorista Km', '00000000-0000-0000-0000-0000004d0103');
insert into public.motorista_viaturas (motorista_id, viatura_id, data_inicio, status, org_id) values
  ('00000000-0000-0000-0000-0000004d0401', '00000000-0000-0000-0000-0000004d0201', current_date, 'ativo', '00000000-0000-0000-0000-0000004d0000');

select throws_ok(
  $$insert into public.viatura_km_leituras (org_id, viatura_id, km_confirmado, foto_url)
    values ('00000000-0000-0000-0000-0000004d0009', '00000000-0000-0000-0000-0000004d0201', 200000, 'x/0.jpg')$$,
  '42501', null, 'viatura de outra organização é recusada');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000004d0103","role":"authenticated"}', true);
select throws_ok(
  $$insert into public.viatura_km_leituras (org_id, viatura_id, motorista_id, km_confirmado, foto_url)
    values ('00000000-0000-0000-0000-0000004d0000', '00000000-0000-0000-0000-0000004d0202', '00000000-0000-0000-0000-0000004d0401', 51000, 'x/0.jpg')$$,
  '42501', null, 'o motorista não regista numa viatura que não é a dele');
select throws_ok(
  $$insert into public.viatura_km_leituras (org_id, viatura_id, motorista_id, km_confirmado, origem)
    values ('00000000-0000-0000-0000-0000004d0000', '00000000-0000-0000-0000-0000004d0201', '00000000-0000-0000-0000-0000004d0401', 124581, 'backoffice')$$,
  '23514', null, 'dizer que veio do backoffice não dispensa a foto');
select set_config('request.jwt.claims', '', true);

select throws_ok(
  $$insert into public.viatura_km_leituras (org_id, viatura_id, km_confirmado)
    values ('00000000-0000-0000-0000-0000004d0000', '00000000-0000-0000-0000-0000004d0201', 124581)$$,
  '23514', null, 'abaixo da ficha sem fotografia é recusado');

insert into public.viatura_km_leituras (id, org_id, viatura_id, km_confirmado, km_anterior, foto_url, estado_revisao)
values ('00000000-0000-0000-0000-0000004d0301', '00000000-0000-0000-0000-0000004d0000',
        '00000000-0000-0000-0000-0000004d0201', 123695, 1, 'x/1.jpg', 'aceite');

select is((select estado_revisao from public.viatura_km_leituras where id = '00000000-0000-0000-0000-0000004d0301'),
  'por_rever', 'a base decide o estado, mesmo que o cliente diga aceite');
select is((select km_anterior from public.viatura_km_leituras where id = '00000000-0000-0000-0000-0000004d0301'),
  194220, 'o km anterior é o da ficha, não o enviado');
select is((select km_atual::int from public.viaturas where id = '00000000-0000-0000-0000-0000004d0201'),
  194220, 'a ficha não muda enquanto ninguém revê');

insert into public.viatura_km_leituras (id, org_id, viatura_id, km_confirmado, foto_url)
values ('00000000-0000-0000-0000-0000004d0302', '00000000-0000-0000-0000-0000004d0000',
        '00000000-0000-0000-0000-0000004d0201', 124581, 'x/2.jpg');
select is((select estado_revisao from public.viatura_km_leituras where id = '00000000-0000-0000-0000-0000004d0301'),
  'substituida', 'a leitura nova substitui a que estava por rever');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000004d0102","role":"authenticated"}', true);
select throws_ok(
  $$select public.rever_leitura_km('00000000-0000-0000-0000-0000004d0302', true, 194220)$$,
  '42501', null, 'sem permissão não revê');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000004d0101","role":"authenticated"}', true);
select throws_ok(
  $$select public.rever_leitura_km('00000000-0000-0000-0000-0000004d0302', true, 100)$$,
  'P0001', null, 'se a ficha mudou entretanto, não aceita às cegas');
select throws_ok(
  $$update public.viatura_km_leituras set estado_revisao = 'aceite'$$,
  '42501', null, 'ninguém muda o estado por fora da função');
select lives_ok(
  $$select public.rever_leitura_km('00000000-0000-0000-0000-0000004d0302', true, 194220)$$,
  'quem pode editar viaturas aceita');
select throws_ok(
  $$select public.rever_leitura_km('00000000-0000-0000-0000-0000004d0302', true, 194220)$$,
  'P0001', null, 'não se revê duas vezes');
reset role;

select is((select km_atual::int from public.viaturas where id = '00000000-0000-0000-0000-0000004d0201'),
  124581, 'aceitar corrige a ficha');
select is((select revisto_por from public.viatura_km_leituras where id = '00000000-0000-0000-0000-0000004d0302'),
  '00000000-0000-0000-0000-0000004d0101'::uuid, 'fica registado quem reviu');

insert into public.viatura_km_leituras (id, org_id, viatura_id, km_confirmado, foto_url)
values ('00000000-0000-0000-0000-0000004d0303', '00000000-0000-0000-0000-0000004d0000',
        '00000000-0000-0000-0000-0000004d0201', 1245, 'x/3.jpg');
set local role authenticated;
select public.rever_leitura_km('00000000-0000-0000-0000-0000004d0303', false, null);
reset role;
select is((select km_atual::int from public.viaturas where id = '00000000-0000-0000-0000-0000004d0201'),
  124581, 'recusar não mexe na ficha');

insert into public.viatura_km_leituras (id, org_id, viatura_id, km_confirmado)
values ('00000000-0000-0000-0000-0000004d0304', '00000000-0000-0000-0000-0000004d0000',
        '00000000-0000-0000-0000-0000004d0201', 125000);
select is((select estado_revisao from public.viatura_km_leituras where id = '00000000-0000-0000-0000-0000004d0304'),
  'aceite', 'acima da ficha continua a ser aceite');
select is((select km_atual::int from public.viaturas where id = '00000000-0000-0000-0000-0000004d0201'),
  125000, 'e continua a atualizar a ficha');

select * from finish();
rollback;
