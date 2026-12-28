-- ============================================================
-- SiwaFood — Simulación transaccional: pagos y comprobantes de comisiones (migración 022)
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

create or replace function pg_temp.run_cpay_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; p1 uuid; p2 uuid; pay uuid; payb uuid; ruta text; ajena text; rid uuid; rol text; d date; c uuid[]; otro uuid;
  up text := 'insert into storage.objects (bucket_id, name) values (''comprobantes-comisiones'', %L)'; ad text := 'select public.add_commission_receipt(%L,%L,''x'',''image/jpeg'')'; qu text := 'select public.remove_commission_receipt(%L,%L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name, pos_provider) values ('test_ca','A','invu'), ('test_cb','B','invu');
    d := public.client_today('test_ca');
    insert into public.commission_providers (client_id, name) values ('test_ca','Uno') returning id into p1;
    insert into public.commission_providers (client_id, name) values ('test_ca','Dos') returning id into p2;
    insert into public.invu_orders (client_id, order_id, num_cita, kind, day, total, net) select 'test_ca', g::text, 'C'||g, 'closed', d-3, 1130*g, 1000*g from generate_series(1,4) g;
    perform pg_temp.w_as(a, 'manager', 'test_ca');
    perform public.register_commission(p1,'1'); perform public.register_commission(p1,'2'); perform public.register_commission(p1,'3'); perform public.register_commission(p2,'4');
    select array_agg(id order by order_id) into c from public.commissions where client_id = 'test_ca';
    f := f || array[
      pg_temp.w_is('paga a dos', format('select public.pay_commissions(%L,%L,''sinpe'')', array[c[1],c[4]], d), '%COMMISSION_ONE_PROVIDER'),
      pg_temp.w_is('fecha futura', format('select public.pay_commissions(%L,%L,''sinpe'')', array[c[1]], d+1), '%COMMISSION_PAY_DATE')];
    pay := public.pay_commissions(array[c[1],c[2]], d, 'sinpe', ' 77 ');
    if (select (amount, reference)::text from public.commission_payments where id = pay) <> '(150.00,77)' then f := f || 'monto del pago'::text; end if;
    if (select count(*) from public.commissions where payment_id = pay and status = 'pagada') <> 2 then f := f || 'liga'::text; end if;
    -- la versión vieja también crea el pago
    if public.mark_commissions_paid(array[c[4]], d, 'efectivo') <> 1 then f := f || 'cuenta vieja'::text; end if;
    select payment_id into payb from public.commissions where id = c[4];
    if payb is null then f := f || 'compatibilidad'::text; end if;
    ruta := 'test_ca/' || pay || '/' || gen_random_uuid() || '.jpg'; ajena := 'test_cb/' || pay || '/' || gen_random_uuid() || '.jpg';
    f := f || array[
      pg_temp.w_is('registra sin archivo', format(ad, pay, ruta), '%RECEIPT_FILE'),
      pg_temp.w_is('sube', format(up, ruta), 'ok:1'),
      pg_temp.w_is('sube a otro restaurante', format(up, ajena), '42501%'),
      pg_temp.w_is('sube html', format(up, 'test_ca/' || pay || '/' || gen_random_uuid() || '.html'), '42501%'),
      pg_temp.w_is('mezcla pagos', format(ad, payb, ruta), '%RECEIPT_FILE'),
      pg_temp.w_is('escribe pago directo', format('insert into public.commission_payments (client_id,provider_id,paid_date,method,amount) values (''test_ca'',%L,%L,''sinpe'',1)', p1, d), '42501%')];
    rid := public.add_commission_receipt(pay, ruta, 'captura.jpg', 'image/jpeg');
    f := f || array[pg_temp.w_is('repite archivo', format(ad, pay, ruta), '23505%'), pg_temp.w_is('quita sin motivo', format(qu, rid, ' '), '%COMMISSION_REASON_REQUIRED')];

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_cb'); else perform pg_temp.w_as(b, rol, 'test_ca'); end if;
      if (select count(*) from public.commission_payments where client_id = 'test_ca') + (select count(*) from public.commission_payment_receipts where client_id = 'test_ca')
        + (select count(*) from storage.objects where name = ruta) <> 0 then f := f || ('lectura ' || rol); end if;
      f := f || array[pg_temp.w_is(rol || ' sube', format(up, 'test_ca/' || pay || '/' || gen_random_uuid() || '.jpg'), '42501%'),
        pg_temp.w_is(rol || ' quita', format(qu, rid, 'x'), '42501%'),
        pg_temp.w_is(rol || ' paga', format('select public.pay_commissions(%L,%L,''sinpe'')', array[c[3]], d), '42501%'),
        pg_temp.w_is(rol || ' corrige', format('select public.refresh_commission(%L)', c[3]), '42501%')];
    end loop;

    -- la orden cambió en Invu: no se paga hasta corregir, y se conserva el martes
    reset role;
    update public.commissions set due_date = d - 5 where id = c[3];
    update public.invu_orders set net = 2000, total = 2260 where client_id = 'test_ca' and order_id = '3';
    perform pg_temp.w_as(a, 'owner', 'test_ca');
    f := f || pg_temp.w_is('paga cambiada', format('select public.pay_commissions(%L,%L,''sinpe'')', array[c[3]], d), '%COMMISSION_ORDER_CHANGED');
    perform public.refresh_commission(c[3]);
    if (select (amount, base, total, due_date)::text from public.commissions where id = c[3]) <> ('(100.00,2000.00,2260.00,' || (d-5) || ')') then f := f || 'corrige monto'::text; end if;
    -- desmarcar devuelve el pago completo
    perform public.unmark_commission_paid(c[1], 'no salió');
    if (select count(*) from public.commissions where id = any(c[1:2]) and status = 'pendiente' and payment_id is null) <> 2
      or (select voided_at from public.commission_payments where id = pay) is null then f := f || 'desmarca pago'::text; end if;
    f := f || array[pg_temp.w_is('sube a pago anulado', format(up, 'test_ca/' || pay || '/' || gen_random_uuid() || '.jpg'), '42501%'),
      pg_temp.w_is('corrige pagada', format('select public.refresh_commission(%L)', c[4]), '%COMMISSION_NOT_PENDING')];
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_cpay_simulation() as result;
