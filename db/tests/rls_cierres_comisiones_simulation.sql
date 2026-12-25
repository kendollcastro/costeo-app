-- ============================================================
-- SiwaFood — Simulación transaccional: cierres y comisiones (migración 012)
-- Usa datos ficticios y hace ROLLBACK total. No deja nada guardado.
-- Necesita al menos dos perfiles existentes.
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

create or replace function pg_temp.run_cc_simulation() returns json language plpgsql as $$
declare
  a uuid; b uuid; f text[] := '{}'; total integer := 0; r text; t date; d date; prov uuid; prov2 uuid; cid uuid; c1 uuid;
  x record; rol text;
  save text := $q$select public.save_cash_closing(%L, %L, 'Persona', %s, %L, %s, %L, %s, %s, null, '', %L, %L)$q$;
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ca','Test A'), ('test_cb','Test B');
    t := public.client_today('test_ca'); d := t - 1;
    insert into public.invu_daily_sales (client_id, day, orders, net, synced_at)
      values ('test_ca', d, 3, 100000, now()), ('test_ca', d - 1, 1, 10000, now() - interval '5 days'), ('test_ca', d - 2, 0, 0, now());
    insert into public.invu_daily_payments (client_id, day, payment_type_id, name, orders, amount) values
      ('test_ca', d, '7', 'Efectivo', 1, 60000), ('test_ca', d, '9', 'Tarjeta Colones', 1, 200000),
      ('test_ca', d, '8', 'Tarjeta Dólares', 1, 100000), ('test_ca', d, '6', 'Cuenta Personal', 1, 5000);
    perform public.replace_invu_orders('test_ca', d - 2, t, format('[
      {"order_id":"1","num_cita":"A-1","kind":"closed","day":"%1$s","closed_time":"20:00","invoice":"F1","total":113000,"net":100000,"payments":[]},
      {"order_id":"2","num_cita":"A-2","kind":"closed","day":"%1$s","closed_time":"21:00","invoice":"F2","total":56500,"net":50000,"payments":[]},
      {"order_id":"3","num_cita":"NC-/A-2","original_num_cita":"A-2","kind":"credit","day":"%1$s","total":-22600,"net":-20000,"payments":[]}
      ]', d)::jsonb);
    perform public.replace_invu_orders('test_cb', d, d, format('[{"order_id":"1","num_cita":"B-1","kind":"closed","day":"%s","total":113,"net":100}]', d)::jsonb);

    -- CIERRES: consultor configura y registra
    perform pg_temp.w_as(a, 'consultant', null);
    r := pg_temp.w_try($q$insert into public.cash_settings (client_id, opening_float) values ('test_ca', 50000)$q$);
    total := total + 1; if r <> 'ok:1' then f := f || ('config: ' || r); end if;
    select state into r from public.cash_closing_days('test_ca', d, d);
    total := total + 1; if r <> 'falta' then f := f || ('estado falta: ' || r); end if;
    select state into r from public.cash_closing_days('test_ca', d-1, d-1);
    total := total + 1; if r <> 'sin_actualizar' then f := f || ('estado sin_actualizar: ' || r); end if;
    select state into r from public.cash_closing_days('test_ca', d-2, d-2);
    total := total + 1; if r <> 'sin_ventas' then f := f || ('estado sin_ventas: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d, 100000, true, 10000, '', 200000, 230, true, ''));
    total := total + 1; if r not like '%CLOSING_WITHDRAWAL_NOTE' then f := f || ('retiro sin motivo: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d, 'null', true, 0, '', 200000, 230, true, ''));
    total := total + 1; if r not like '%CLOSING_MISSING_AMOUNT' then f := f || ('sin contar: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d, -1, true, 0, '', 200000, 230, true, ''));
    total := total + 1; if r not like '%CLOSING_INVALID_AMOUNT' then f := f || ('negativo: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', t + 1, 1, true, 0, '', 0, 0, false, ''));
    total := total + 1; if r not like '%CLOSING_DAY_RANGE' then f := f || ('futuro: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d - 1, 50000, true, 0, '', 0, 0, true, 'x'));
    total := total + 1; if r not like '%CLOSING_SYNC_NEEDED' then f := f || ('confirma sin Invu al día: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d, 90000, true, 10000, 'Hielo', 200000, 230, true, ''));
    total := total + 1; if r not like '%CLOSING_EXPLANATION_REQUIRED' then f := f || ('diferencia sin explicar: ' || r); end if;
    -- 100.000 − 50.000 de fondo + 10.000 de retiro = 60.000
    r := pg_temp.w_try(format(save, 'test_ca', d, 100000, true, 10000, 'Hielo', 200000, 230, true, ''));
    total := total + 1; if r <> 'ok:1' then f := f || ('confirma: ' || r); end if;
    select * into x from public.cash_closings where client_id = 'test_ca' and day = d;
    total := total + 1; if x.result <> 'cuadra' or x.diff_cash <> 0 or x.invu_card_usd <> 230 or x.diff_card_usd <> 0
      then f := f || ('cálculo: ' || to_jsonb(x)::text); end if;
    cid := x.id;
    r := pg_temp.w_try(format(save, 'test_ca', d, 1, true, 0, '', 0, 0, false, ''));
    total := total + 1; if r not like '%CLOSING_CONFIRMED' then f := f || ('pisa confirmado: ' || r); end if;
    r := pg_temp.w_try('update public.cash_closings set cash_counted = 1');
    total := total + 1; if r not like '42501%' then f := f || ('edita directo: ' || r); end if;
    -- Invu cambia después: avisa y no altera lo confirmado
    reset role; update public.invu_daily_payments set amount = 70000 where client_id = 'test_ca' and day = d and payment_type_id = '7';
    perform pg_temp.w_as(a, 'consultant', null);
    select invu_changed, state into x from public.cash_closing_days('test_ca', d, d);
    total := total + 1; if not x.invu_changed or x.state <> 'cuadra' then f := f || 'no avisa cambio de Invu'::text; end if;
    r := pg_temp.w_try(format('select public.reopen_cash_closing(%L, '''')', cid));
    total := total + 1; if r not like '%CLOSING_REASON_REQUIRED' then f := f || ('reabre sin motivo: ' || r); end if;
    r := pg_temp.w_try(format('select public.reopen_cash_closing(%L, ''Cambió Invu'')', cid));
    total := total + 1; if r <> 'ok:1' then f := f || ('reabre: ' || r); end if;
    r := pg_temp.w_try(format(save, 'test_ca', d, 50000, false, 10000, 'Hielo', 200000, 230, true, 'Falta un pago'));
    select * into x from public.cash_closings where id = cid;
    total := total + 1; if r <> 'ok:1' or x.result <> 'revisar' or x.diff_cash <> -10000 then f := f || ('sin fondo: ' || r || to_jsonb(x)::text); end if;
    total := total + 1; if (select count(*) from public.cash_closing_events where closing_id = cid) <> 3 then f := f || 'rastro incompleto'::text; end if;

    -- Fondo del día y billetes en dólares (016): 40.000 + $100 × 400 − 20.000 = 60.000; faltan 10.000 contra 70.000
    r := pg_temp.w_try(format('select public.reopen_cash_closing(%L, ''Prueba'')', cid));
    r := pg_temp.w_try(format($q$select public.save_cash_closing('test_ca', %L, 'P', 40000, true, 0, '', 200000, 230, null, '', true, 'Falta', 20000, 100, 400)$q$, d));
    select * into x from public.cash_closings where id = cid;
    total := total + 1; if r <> 'ok:1' or x.diff_cash <> -10000 or x.opening_float <> 20000 or x.cash_usd <> 100 then f := f || ('fondo y dólares: ' || r || to_jsonb(x)::text); end if;
    r := pg_temp.w_try($q$select public.save_cash_closing('test_ca', public.client_today('test_ca'), 'P', 1, true, 0, '', 0, 0, null, '', false, '', -5)$q$);
    total := total + 1; if r not like '%CLOSING_INVALID_AMOUNT' and r not like '42501%' then f := f || ('fondo negativo: ' || r); end if;
    r := pg_temp.w_try(format($q$select public.save_cash_closing('test_ca', %L, 'P', 1, true, 0, '', 0, 0, null, '', false, '', -5)$q$, d - 2));
    total := total + 1; if r not like '%CLOSING_INVALID_AMOUNT' then f := f || ('fondo negativo 2: ' || r); end if;

    -- Quién ve y quién registra cierres
    perform pg_temp.w_as(a, 'manager', 'test_ca');
    total := total + 1; if (select count(*) from public.cash_closings) <> 1 then f := f || 'administración no ve cierres'::text; end if;
    r := pg_temp.w_try(format(save, 'test_ca', t, 1, true, 0, '', 0, 0, false, ''));
    total := total + 1; if r not like '42501%' then f := f || ('administración registra cierre: ' || r); end if;
    foreach rol in array array['floor_lead','kitchen_lead','staff','accountant'] loop
      perform pg_temp.w_as(a, rol, 'test_ca');
      total := total + 1; if (select count(*) from public.cash_closings) + (select count(*) from public.cash_settings)
        + (select count(*) from public.cash_closing_events) <> 0 then f := f || (rol || ' ve cierres'); end if;
      r := pg_temp.w_try(format('select * from public.cash_closing_days(''test_ca'', %L, %L)', d, d));
      total := total + 1; if r not like '42501%' then f := f || (rol || ' lee días: ' || r); end if;
      r := pg_temp.w_try(format('select * from public.cash_day_orders(''test_ca'', %L)', d));
      total := total + 1; if r not like '42501%' then f := f || (rol || ' lee órdenes: ' || r); end if;
      r := pg_temp.w_try('select * from public.invu_orders');
      total := total + 1; if r not like '42501%' then f := f || (rol || ' lee invu_orders: ' || r); end if;
    end loop;
    perform pg_temp.w_as(a, 'owner', 'test_cb');
    total := total + 1; if (select count(*) from public.cash_closings) <> 0 then f := f || 'otro restaurante ve cierres'::text; end if;
    r := pg_temp.w_try(format(save, 'test_ca', t, 1, true, 0, '', 0, 0, false, ''));
    total := total + 1; if r not like '42501%' then f := f || ('otro restaurante registra cierre: ' || r); end if;
    r := pg_temp.w_try('select public.replace_invu_orders(''test_cb'', current_date, current_date, ''[]'')');
    total := total + 1; if r not like '42501%' then f := f || ('navegador reemplaza órdenes: ' || r); end if;

    -- COMISIONES: el salón registra
    perform pg_temp.w_as(a, 'floor_lead', 'test_ca');
    r := pg_temp.w_try($q$insert into public.commission_providers (client_id, name, pct) values ('test_ca', 'Guía Uno', 25)$q$);
    select id, pct into x from public.commission_providers where name = 'Guía Uno';
    prov := x.id;
    total := total + 1; if r <> 'ok:1' or x.pct <> 5 then f := f || ('salón decide porcentaje: ' || r || coalesce(x.pct::text,'')); end if;
    r := pg_temp.w_try('update public.commission_providers set pct = 20');
    total := total + 1; if r <> 'ok:0' then f := f || ('salón cambia porcentaje: ' || r); end if;
    r := pg_temp.w_try(format('insert into public.commission_provider_payment (provider_id, sinpe) values (%L, ''1'')', prov));
    total := total + 1; if r not like '42501%' then f := f || ('salón escribe datos de pago: ' || r); end if;
    select base into x from public.find_commission_orders('test_ca', d) where order_id = '2';
    total := total + 1; if x.base <> 30000 then f := f || ('base menos nota de crédito: ' || x.base); end if;
    r := pg_temp.w_try(format('select public.register_commission(%L, ''1'', ''Grupo'', 4)', prov));
    select * into x from public.commissions where order_id = '1' and client_id = 'test_ca';
    c1 := x.id;
    total := total + 1; if r <> 'ok:1' or x.amount <> 5000 or x.base <> 100000 or extract(isodow from x.due_date) <> 2
      or x.due_date < t or x.due_date > t + 6 or x.created_by <> a then f := f || ('registra: ' || r || to_jsonb(x)::text); end if;
    r := pg_temp.w_try(format('select public.register_commission(%L, ''1'')', prov));
    total := total + 1; if r not like '%COMMISSION_DUPLICATE' then f := f || ('duplica: ' || r); end if;
    r := pg_temp.w_try(format('select public.register_commission(%L, ''3'')', prov));
    total := total + 1; if r not like '%COMMISSION_ORDER_NOT_FOUND' then f := f || ('comisión sobre nota de crédito: ' || r); end if;
    r := pg_temp.w_try('update public.commissions set amount = 999999');
    total := total + 1; if r not like '42501%' then f := f || ('edita monto: ' || r); end if;
    r := pg_temp.w_try(format('select public.mark_commissions_paid(array[%L]::uuid[], %L, ''sinpe'')', c1, t));
    total := total + 1; if r not like '42501%' then f := f || ('salón paga: ' || r); end if;

    -- Administración paga
    perform pg_temp.w_as(b, 'manager', 'test_ca');
    r := pg_temp.w_try(format('insert into public.commission_provider_payment (provider_id, method, iban) values (%L, ''transferencia'', ''CR123'')', prov));
    total := total + 1; if r not like '23514%' then f := f || ('IBAN inválido: ' || r); end if;
    r := pg_temp.w_try(format('insert into public.commission_provider_payment (provider_id, sinpe) values (%L, ''00000000'')', prov));
    total := total + 1; if r <> 'ok:1' then f := f || ('datos de pago: ' || r); end if;
    insert into public.commission_providers (client_id, name, pct) values ('test_ca', 'Guía Dos', 10) returning id into prov2;
    perform public.register_commission(prov2, '2');
    total := total + 1; if (select amount from public.commissions where order_id = '2' and client_id = 'test_ca') <> 3000 then f := f || 'porcentaje propio'::text; end if;
    r := pg_temp.w_try(format('select public.mark_commissions_paid((select array_agg(id) from public.commissions), %L, ''sinpe'')', t));
    total := total + 1; if r not like '%COMMISSION_ONE_PROVIDER' then f := f || ('mezcla proveedores: ' || r); end if;
    r := pg_temp.w_try(format('select public.mark_commissions_paid(array[%L]::uuid[], %L, ''sinpe'')', c1, t + 1));
    total := total + 1; if r not like '%COMMISSION_PAY_DATE' then f := f || ('paga a futuro: ' || r); end if;
    r := pg_temp.w_try(format('select public.mark_commissions_paid(array[%L]::uuid[], %L, null)', c1, t));
    total := total + 1; if r not like '%COMMISSION_PAY_METHOD' then f := f || ('sin medio: ' || r); end if;
    -- La orden cambia en Invu: bloquea el pago
    reset role; update public.invu_orders set net = 90000 where client_id = 'test_ca' and order_id = '1';
    perform pg_temp.w_as(b, 'manager', 'test_ca');
    total := total + 1; if (select count(*) from public.changed_commissions('test_ca')) <> 1 then f := f || 'no avisa orden cambiada'::text; end if;
    r := pg_temp.w_try(format('select public.mark_commissions_paid(array[%L]::uuid[], %L, ''sinpe'')', c1, t));
    total := total + 1; if r not like '%COMMISSION_ORDER_CHANGED' then f := f || ('paga orden cambiada: ' || r); end if;
    reset role; update public.invu_orders set net = 100000 where client_id = 'test_ca' and order_id = '1';
    perform pg_temp.w_as(b, 'manager', 'test_ca');
    r := pg_temp.w_try(format('select public.mark_commissions_paid(array[%L]::uuid[], %L, ''sinpe'', ''123'')', c1, t));
    total := total + 1; if r <> 'ok:1' or (select status from public.commissions where id = c1) <> 'pagada' then f := f || ('paga: ' || r); end if;
    r := pg_temp.w_try(format('select public.void_commission(%L, ''x'')', c1));
    total := total + 1; if r not like '%COMMISSION_NOT_PENDING' then f := f || ('anula pagada: ' || r); end if;
    r := pg_temp.w_try(format('select public.unmark_commission_paid(%L, ''Error'')', c1));
    total := total + 1; if r <> 'ok:1' or (select status from public.commissions where id = c1) <> 'pendiente' then f := f || ('desmarca: ' || r); end if;

    -- El salón no ve los datos de pago ni anula lo de otro; anulada libera la orden
    perform pg_temp.w_as(a, 'floor_lead', 'test_ca');
    total := total + 1; if (select count(*) from public.commission_provider_payment) <> 0 then f := f || 'salón ve datos de pago'::text; end if;
    r := pg_temp.w_try('select public.void_commission(id, ''x'') from public.commissions where order_id = ''2''');
    total := total + 1; if r not like '42501%' then f := f || ('salón anula ajena: ' || r); end if;
    r := pg_temp.w_try(format('select public.void_commission(%L, ''Error'')', c1));
    total := total + 1; if r <> 'ok:1' then f := f || ('anula propia: ' || r); end if;
    r := pg_temp.w_try(format('select public.register_commission(%L, ''1'')', prov));
    total := total + 1; if r <> 'ok:1' then f := f || ('registra tras anular: ' || r); end if;

    foreach rol in array array['kitchen_lead','staff','accountant'] loop
      perform pg_temp.w_as(a, rol, 'test_ca');
      total := total + 1; if (select count(*) from public.commissions) + (select count(*) from public.commission_providers)
        + (select count(*) from public.commission_provider_payment) <> 0 then f := f || (rol || ' ve comisiones'); end if;
      r := pg_temp.w_try(format('select * from public.find_commission_orders(''test_ca'', %L)', d));
      total := total + 1; if r not like '42501%' then f := f || (rol || ' busca órdenes: ' || r); end if;
    end loop;
    perform pg_temp.w_as(a, 'owner', 'test_cb');
    total := total + 1; if (select count(*) from public.commissions) + (select count(*) from public.commission_provider_payment) <> 0 then f := f || 'otro restaurante ve comisiones'::text; end if;
    r := pg_temp.w_try(format('select public.register_commission(%L, ''2'')', prov));
    total := total + 1; if r not like '42501%' then f := f || ('otro restaurante registra: ' || r); end if;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  return json_build_object('ok', cardinality(f) = 0, 'checks', total, 'failures', to_json(f));
end $$;

select pg_temp.run_cc_simulation() as result;
