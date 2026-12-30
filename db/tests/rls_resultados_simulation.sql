-- ============================================================
-- SiwaFood — Simulación transaccional: resultados (migraciones 026 y 027)
-- Datos ficticios, ROLLBACK total. Necesita dos perfiles.
-- Resultado esperado: {"ok": true, "failures": []}
-- ============================================================
create or replace function pg_temp.w_try(p_sql text) returns text language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return 'ok:' || n;
exception when others then
  return sqlstate || ':' || sqlerrm;
end $$;

create or replace function pg_temp.w_as(p_user uuid, p_role text, p_client text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  update public.profiles set role = p_role, client_id = p_client where id = p_user;
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function pg_temp.w_is(p_name text, p_sql text, p_like text) returns text language plpgsql as $$
declare r text := pg_temp.w_try(p_sql);
begin return case when r like p_like then null else p_name || ': ' || r end; end $$;

create or replace function pg_temp.run_results_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; mk text; f text[] := '{}'; v uuid; e uuid; eb uuid; r jsonb; rol text; k text := repeat('5',21) || '00100001010000000009' || repeat('7',9); k2 text := repeat('6',50); k3 text := repeat('8',50);
  leer text := 'select public.get_results(''test_ra'', ''2026-01-01'', ''2026-02-28'')'; costo text := 'select public.set_month_costs(''test_ra'', ''2026-01-01'', %L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ra','A'), ('test_rb','B');
    insert into public.invu_orders (client_id, order_id, num_cita, kind, day, closed_time, invoice, table_name, waiter, cashier, guests, total, net, payments)
    select 'test_ra', n::text, n::text, kind, d::date, '', '', '', '', '', 0, total, net, p::jsonb from (values
      (1,'closed','2026-01-05',1130,1000,'[{"name":"Efectivo","amount":1230}]'),
      (2,'closed','2026-01-06',2260,2000,'[{"name":"Pago Gerencia","amount":600},{"name":"Efectivo","amount":1800}]'),
      (3,'closed','2026-01-07',113,100,'[{"name":"Cuenta Personal","amount":123}]'),
      (4,'closed','2026-01-08',0,0,'[]'),
      (5,'credit','2026-01-09',-113,-100,'[{"name":"Efectivo","amount":-123}]')) q(n,kind,d,total,net,p);
    insert into public.vendors (client_id, name, tax_id) values ('test_ra','Prov','3-101-000001') returning id into v;
    insert into public.vendor_bills (client_id, vendor_id, hacienda_key, invoice_number, issue_date, due_date, total) values
      ('test_ra',v,k,'F1','2026-01-10','2026-01-20',500), ('test_ra',v,null,'F2','2026-01-11','2026-01-20',70);
    update public.vendor_bills set voided_at = now(), void_reason = 'x' where invoice_number = 'F2' and client_id = 'test_ra';
    insert into public.vendor_credits (client_id, vendor_id, hacienda_key, credit_number, issue_date, amount) values ('test_ra',v,k3,'N1','2026-01-12',50);
    insert into public.vendor_inbox (client_id, hacienda_key, doc_type, issue_date, vendor_tax_id, vendor_name, total, status) values
      ('test_ra',k,'factura','2026-01-10','3101000001','PROV SA',500,'agregada'), ('test_ra',k2,'tiquete','2026-01-13','3101000001','PROV SA',30,'descartada'),
      ('test_ra',k3,'nota_credito','2026-01-12','3101000001','PROV SA',50,'agregada');
    insert into public.fixed_expenses (client_id, concept) values ('test_ra','Luz') returning id into e;
    insert into public.fixed_expenses (client_id, concept) values ('test_rb','Luz') returning id into eb;

    perform pg_temp.w_as(a, 'manager', 'test_ra');
    f := f || array[
      pg_temp.w_is('categoría', 'select public.set_purchase_category(''test_ra'',''vendor'',''3101000001'',''comida'')', 'ok:1'),
      pg_temp.w_is('categoría de factura', format('select public.set_purchase_category(''test_ra'',''doc'',%L,''limpieza'')', k2), 'ok:1'),
      pg_temp.w_is('categoría rara', 'select public.set_purchase_category(''test_ra'',''vendor'',''1'',''x'')', '23514%'),
      pg_temp.w_is('categoría ajena', 'select public.set_purchase_category(''test_rb'',''vendor'',''1'',''comida'')', '42501%'),
      pg_temp.w_is('costos', format(costo, json_build_array(json_build_object('key','planilla','amount',900), json_build_object('key',e,'amount',0), json_build_object('key','dolar','amount',500))), 'ok:1'),
      pg_temp.w_is('borra un costo', format(costo, '[{"key":"planilla","amount":null}]'), 'ok:1'),
      pg_temp.w_is('gasto de otro', format(costo, json_build_array(json_build_object('key',eb,'amount',1))), '22023%'),
      pg_temp.w_is('negativo', format(costo, '[{"key":"planilla","amount":-1}]'), '22023%'),
      pg_temp.w_is('dólar absurdo', format(costo, '[{"key":"dolar","amount":5}]'), '22023%'),
      pg_temp.w_is('sin llave', format(costo, '[{"amount":5}]'), '22023%'),
      pg_temp.w_is('lee tabla directo', 'select * from public.month_costs', '42501%'),
      pg_temp.w_is('lee categorías directo', 'select * from public.purchase_categories', '42501%'),
      pg_temp.w_is('compra a mano', 'select public.add_manual_purchase(''test_ra'',''2026-02-10'','' Feria '',25.555,''comida'')', 'ok:1'),
      pg_temp.w_is('compra futura', 'select public.add_manual_purchase(''test_ra'',''2099-01-01'',''Feria'',5,''comida'')', '22023%'),
      pg_temp.w_is('compra en cero', 'select public.add_manual_purchase(''test_ra'',''2026-02-10'',''Feria'',0,''comida'')', '22023%'),
      pg_temp.w_is('compra sin comercio', 'select public.add_manual_purchase(''test_ra'',''2026-02-10'','' '',5,''comida'')', '22023%'),
      pg_temp.w_is('compra sin categoría', 'select public.add_manual_purchase(''test_ra'',''2026-02-10'',''Feria'',5,null)', '22023%'),
      pg_temp.w_is('compra ajena', 'select public.add_manual_purchase(''test_rb'',''2026-02-10'',''Feria'',5,''comida'')', '42501%'),
      pg_temp.w_is('lee compras directo', 'select * from public.manual_purchases', '42501%'),
      pg_temp.w_is('lee revisiones directo', 'select * from public.inbox_checks', '42501%'),
      pg_temp.w_is('marca revisión', 'select public.mark_inbox_check(''test_ra'','''')', '42501%'),
      pg_temp.w_is('dispara correo', 'select public.trigger_facturas_sync()', '42501%'),
      pg_temp.w_is('rango', 'select public.get_results(''test_ra'', ''2020-01-01'', ''2026-02-28'')', '22023%')];
    r := public.get_results('test_ra', '2026-01-01', '2026-02-28');
    if (r->'sales'->0->>'net')::numeric <> 3000 or (r->'sales'->0->>'internal')::numeric <> 600 then f := f || ('ventas ' || (r->'sales')::text); end if;
    select (x->>'key') into mk from jsonb_array_elements(r->'docs') x where x->>'kind' = 'manual' and x->>'vendor' = 'Feria' and x->>'doc_category' = 'comida' and (x->>'total')::numeric = 25.56;
    if mk is null then f := f || ('compra a mano no sale ' || (r->'docs')::text); end if;
    if (r->'mail_checked') <> 'null'::jsonb then f := f || 'revisión inventada'::text; end if;
    f := f || array[pg_temp.w_is('quita compra ajena', format('select public.void_manual_purchase(''test_rb'',%L)', substr(mk,3)), '42501%'),
      pg_temp.w_is('quita compra', format('select public.void_manual_purchase(''test_ra'',%L)', substr(mk,3)), 'ok:1'),
      pg_temp.w_is('quita dos veces', format('select public.void_manual_purchase(''test_ra'',%L)', substr(mk,3)), '22023%')];
    reset role;
    perform public.mark_inbox_check('test_ra', ''); perform public.mark_inbox_check('test_ra', 'INBOX_SOURCE');
    perform pg_temp.w_as(a, 'manager', 'test_ra');
    r := public.get_results('test_ra', '2026-01-01', '2026-02-28');
    if (r->'mail_checked'->>'at') is null or (r->'mail_checked'->>'failing')::boolean is not true then f := f || ('revisión ' || (r->'mail_checked')::text); end if;
    if jsonb_array_length(r->'docs') <> 3 or (select sum((x->>'total')::numeric) from jsonb_array_elements(r->'docs') x) <> 480 then f := f || ('facturas ' || (r->'docs')::text); end if;
    if (select count(distinct x->>'vendor') from jsonb_array_elements(r->'docs') x) <> 1 then f := f || 'proveedor partido'::text; end if;
    if (select x->>'doc_category' from jsonb_array_elements(r->'docs') x where x->>'key' = k2) <> 'limpieza' then f := f || 'categoría perdida'::text; end if;
    if jsonb_array_length(r->'costs') <> 2 then f := f || ('costos ' || (r->'costs')::text); end if;

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_rb'); else perform pg_temp.w_as(b, rol, 'test_ra'); end if;
      f := f || array[pg_temp.w_is(rol || ' lee', leer, case when rol = 'accountant' then 'ok:1' else '42501%' end),
        pg_temp.w_is(rol || ' escribe', format(costo, '[{"key":"planilla","amount":1}]'), '42501%'),
        pg_temp.w_is(rol || ' anota compra', 'select public.add_manual_purchase(''test_ra'',''2026-02-10'',''Feria'',5,''comida'')', '42501%'),
        pg_temp.w_is(rol || ' clasifica', 'select public.set_purchase_category(''test_ra'',''vendor'',''1'',''comida'')', '42501%')];
    end loop;
    reset role;
    insert into public.section_access (client_id, role, section, allowed) values ('test_ra','manager','results',false);
    perform pg_temp.w_as(a, 'manager', 'test_ra');
    f := f || pg_temp.w_is('sección apagada', leer, '42501%');
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_results_simulation() as result;
