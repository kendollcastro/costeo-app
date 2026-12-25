-- ============================================================
-- SiwaFood — Simulación transaccional: cuentas por pagar (migración 015)
-- Datos ficticios, ROLLBACK total. Necesita dos perfiles.
-- Resultado esperado: {"ok": true, "failures": [], ...}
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

create or replace function pg_temp.run_cxp_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; t date; v uuid; v2 uuid; b1 uuid; b2 uuid; b3 uuid; c uuid; p uuid; r text; rol text;
  ins text := 'insert into public.vendor_bills (client_id, vendor_id, invoice_number, issue_date, due_date, total) values (''test_pa'', %L, %L, %L, %L, %s)';
  pay text := 'select public.register_vendor_payment(''test_pa'', %L, %L, ''sinpe'', ''1'', '''', %L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_pa','A'), ('test_pb','B');
    t := public.client_today('test_pa');
    perform pg_temp.w_as(a, 'manager', 'test_pa');
    insert into public.vendors (client_id, name) values ('test_pa','Uno') returning id into v;
    insert into public.vendors (client_id, name) values ('test_pa','Dos') returning id into v2;
    execute format(ins, v, 'F1', t-20, t-5, 1000); execute format(ins, v, 'F2', t, t+3, 500); execute format(ins, v2, 'F1', t, t+30, 700);
    select id into b1 from public.vendor_bills where vendor_id = v and invoice_number = 'F1';
    select id into b2 from public.vendor_bills where invoice_number = 'F2';
    select id into b3 from public.vendor_bills where vendor_id = v2;
    insert into public.vendor_credits (client_id, vendor_id, credit_number, issue_date, amount) values ('test_pa', v, 'N1', t, 600) returning id into c;
    f := f || array[
      pg_temp.w_is('proveedor repetido', 'insert into public.vendors (client_id, name) values (''test_pa'','' uno '')', '23505%'),
      pg_temp.w_is('factura repetida', format(ins, v, 'f1', t, t, 5), '23505%'),
      pg_temp.w_is('nace aprobada', format('insert into public.vendor_bills (client_id, vendor_id, invoice_number, issue_date, due_date, total, approved_at) values (''test_pa'', %L, ''Z'', %L, %L, 5, now())', v, t, t), '42501%'),
      pg_temp.w_is('cambia el total', 'update public.vendor_bills set total = 1', '42501%'),
      pg_temp.w_is('administración aprueba', format('select public.approve_vendor_bills(array[%L]::uuid[], true)', b1), '42501%'),
      pg_temp.w_is('sobrepago', format(pay, v, t, json_build_array(json_build_object('bill_id',b1,'amount',1000.01))), '%PAYABLE_OVERPAID'),
      pg_temp.w_is('factura dos veces', format(pay, v, t, json_build_array(json_build_object('bill_id',b1,'amount',6), json_build_object('bill_id',b1,'amount',4))), '%PAYABLE_AMOUNT'),
      pg_temp.w_is('monto negativo', format(pay, v, t, json_build_array(json_build_object('bill_id',b1,'amount',-5))), '%PAYABLE_AMOUNT'),
      pg_temp.w_is('factura de otro proveedor', format(pay, v, t, json_build_array(json_build_object('bill_id',b3,'amount',5))), '%PAYABLE_BILL'),
      pg_temp.w_is('fecha futura', format(pay, v, t+1, json_build_array(json_build_object('bill_id',b1,'amount',5))), '%PAYABLE_DATE'),
      pg_temp.w_is('escribe pagos directo', format('insert into public.vendor_payments (client_id, vendor_id, method, amount) values (''test_pa'', %L, ''sinpe'', 5)', v), '42501%'),
      pg_temp.w_is('nota mayor al saldo', format('select public.apply_vendor_credit(%L, %L)', c, b2), '%PAYABLE_OVERPAID'),
      pg_temp.w_is('nota a otro proveedor', format('select public.apply_vendor_credit(%L, %L)', c, b3), '%PAYABLE_BILL'),
      pg_temp.w_is('IBAN inválido', format('insert into public.vendor_payment_info (vendor_id, iban_crc) values (%L, ''CR1'')', v2), '23514%'),
      pg_temp.w_is('guarda datos de pago', format('insert into public.vendor_payment_info (vendor_id, sinpe) values (%L, ''1'') on conflict (vendor_id) do update set vendor_id = excluded.vendor_id, sinpe = excluded.sinpe', v), 'ok:1')];
    select string_agg(state, ',' order by due_date) into r from public.list_vendor_bills('test_pa','open');
    if r is distinct from 'vencida,vence_pronto,por_vencer' then f := f || ('estados: ' || r); end if;
    if (select count(*) from public.vendor_payments) <> 0 then f := f || 'un pago fallido dejó rastro'::text; end if;

    p := public.register_vendor_payment('test_pa', v, t, 'sinpe', '1', '', json_build_array(json_build_object('bill_id',b1,'amount',1000), json_build_object('bill_id',b2,'amount',100))::jsonb);
    if (select amount from public.vendor_payments where id = p) <> 1100
       or (select state from public.list_vendor_bills('test_pa','all') l where l.id = b1) <> 'pagada'
       or (select balance from public.list_vendor_bills('test_pa','all') l where l.id = b2) <> 400 then f := f || 'saldo tras pagar'::text; end if;
    f := f || array[
      pg_temp.w_is('anula factura con pagos', format('select public.void_vendor_bill(%L, ''x'')', b2), '%PAYABLE_HAS_PAYMENTS'),
      pg_temp.w_is('anula pago sin motivo', format('select public.void_vendor_payment(%L, '''')', p), '%PAYABLE_REASON'),
      pg_temp.w_is('anula pago', format('select public.void_vendor_payment(%L, ''Error'')', p), 'ok:1'),
      pg_temp.w_is('anula dos veces', format('select public.void_vendor_payment(%L, ''Error'')', p), '%PAYABLE_NOT_OPEN'),
      pg_temp.w_is('aplica nota', format('select public.apply_vendor_credit(%L, %L)', c, b1), 'ok:1')];
    if (select balance from public.list_vendor_bills('test_pa','all') l where l.id = b1) <> 400 then f := f || 'saldo tras anular y nota'::text; end if;

    perform pg_temp.w_as(a, 'owner', 'test_pa');
    f := f || pg_temp.w_is('aprueba la propia', format('select public.approve_vendor_bills(array[%L]::uuid[], true)', b1), '%PAYABLE_OWN_BILL');
    perform pg_temp.w_as(b, 'owner', 'test_pa');
    f := f || pg_temp.w_is('dueña aprueba', format('select public.approve_vendor_bills(array[%L]::uuid[], true)', b1), 'ok:1');
    perform pg_temp.w_as(b, 'accountant', 'test_pa');
    if (select count(*) from public.vendor_bills) <> 3 or (select count(*) from public.vendor_payment_info) <> 0 then f := f || 'lectura del contador'::text; end if;
    f := f || pg_temp.w_is('contador paga', format(pay, v, t, json_build_array(json_build_object('bill_id',b1,'amount',5))), '42501%');
    foreach rol in array array['kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_pb'); else perform pg_temp.w_as(b, rol, 'test_pa'); end if;
      if (select count(*) from public.vendors)+(select count(*) from public.vendor_bills)+(select count(*) from public.vendor_payments)
        +(select count(*) from public.vendor_payment_allocations)+(select count(*) from public.vendor_payment_info)
        +(select count(*) from public.vendor_credits)+(select count(*) from public.fixed_expenses) <> 0 then f := f || (rol || ' ve cuentas'); end if;
      f := f || array[
        pg_temp.w_is(rol || ' lista', 'select * from public.list_vendor_bills(''test_pa'')', '42501%'),
        pg_temp.w_is(rol || ' paga', format(pay, v, t, json_build_array(json_build_object('bill_id',b1,'amount',5))), '42501%'),
        pg_temp.w_is(rol || ' anula', format('select public.void_vendor_bill(%L, ''x'')', b3), '42501%'),
        pg_temp.w_is(rol || ' registra', format(ins, v, 'X9', t, t, 5), '42501%')];
    end loop;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_cxp_simulation() as result;
