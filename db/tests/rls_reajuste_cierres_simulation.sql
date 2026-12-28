-- ============================================================
-- SiwaFood — Simulación transaccional: reajuste de cierres (migración 024)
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

create or replace function pg_temp.run_adj_simulation() returns json language plpgsql as $$
declare
  a uuid; b uuid; f text[] := '{}'; total integer := 0; r text; d date; cid uuid; x record; rol text; k record;
  good text := '[{"order_id":"1","from":"cash","to":"card_crc","amount":1,"amount_usd":1},{"order_id":"2","from":"cash","to":"card_usd"}]';
  setq text := $q$select public.set_cash_closing_adjustments(%L, %L)$q$;
  save text := $q$select public.save_cash_closing('test_ca', %L, 'Persona', 30000, false, 0, '', 163000, 110.01, null, '', %L, '')$q$;
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ca','Test A'), ('test_cb','Test B');
    d := public.client_today('test_ca') - 1;
    insert into public.cash_settings (client_id, opening_float, tolerance_crc, tolerance_usd, usd_factor) values ('test_ca', 0, 2000, 2, 0.0022);
    insert into public.invu_daily_sales (client_id, day, orders, net, synced_at) values ('test_ca', d, 4, 100000, now());
    insert into public.invu_daily_payments (client_id, day, payment_type_id, name, orders, amount) values
      ('test_ca', d, '7', 'Efectivo', 2, 93000), ('test_ca', d, '54', 'Efectivo Dólares', 1, 50000), ('test_ca', d, '9', 'Tarjeta Colones', 1, 100000);
    perform public.replace_invu_orders('test_ca', d, d, format('[
      {"order_id":"1","num_cita":"A-1","kind":"closed","day":"%1$s","table_name":"Mesa 1","invoice":"F1","total":63000,"net":1,"payments":[{"name":"Efectivo","amount":63000}]},
      {"order_id":"2","num_cita":"A-2","kind":"closed","day":"%1$s","table_name":"Mesa 2","invoice":"F2","total":50000,"net":1,"payments":[{"name":"Efectivo Dólares","amount":50000}]},
      {"order_id":"3","num_cita":"A-3","kind":"closed","day":"%1$s","table_name":"Mesa 3","invoice":"F3","total":130000,"net":1,"payments":[{"name":"Efectivo","amount":30000},{"name":"Tarjeta Colones","amount":100000}]},
      {"order_id":"4","num_cita":"NC-/A-3","kind":"credit","day":"%1$s","total":-100,"net":-1,"payments":[{"name":"Efectivo","amount":100}]}
      ]', d)::jsonb);
    perform public.replace_invu_orders('test_cb', d, d, format('[{"order_id":"9","num_cita":"B-1","kind":"closed","day":"%s","total":113,"net":100,"payments":[{"name":"Efectivo","amount":113}]}]', d)::jsonb);

    perform pg_temp.w_as(a, 'consultant', null);
    r := pg_temp.w_try(format(save, d, false)); total := total + 1; if r <> 'ok:1' then f := f || ('borrador: ' || r); end if;
    select id into cid from public.cash_closings where client_id = 'test_ca' and day = d;
    r := pg_temp.w_try(format(save, d, true)); total := total + 1;
    if r not like '%CLOSING_EXPLANATION_REQUIRED' then f := f || ('sin reajuste debe pedir explicación: ' || r); end if;

    for k in select * from (values
      ('de otro restaurante', '[{"order_id":"9","from":"cash","to":"card_crc"}]', 'STALE'),
      ('nota de crédito', '[{"order_id":"4","from":"cash","to":"card_crc"}]', 'STALE'),
      ('forma que no tiene', '[{"order_id":"1","from":"card_crc","to":"cash"}]', 'STALE'),
      ('misma forma', '[{"order_id":"1","from":"cash","to":"cash"}]', 'INVALID'),
      ('forma inventada', '[{"order_id":"1","from":"cash","to":"internal"}]', 'INVALID'),
      ('repetida', '[{"order_id":"1","from":"cash","to":"card_crc"},{"order_id":"1","from":"cash","to":"card_usd"}]', 'INVALID'),
      ('no es lista', '{"order_id":"1"}', 'INVALID'), ('elemento suelto', '[1]', 'INVALID')) q(n, j, e)
    loop
      r := pg_temp.w_try(format(setq, cid, k.j)); total := total + 1;
      if r not like '%CLOSING_ADJUSTMENT_' || k.e then f := f || (k.n || ': ' || r); end if;
    end loop;

    r := pg_temp.w_try(format(setq, cid, good)); total := total + 1; if r <> 'ok:1' then f := f || ('reajustar: ' || r); end if;
    select * into x from public.cash_closings where id = cid; total := total + 2;
    if (x.adjustments->0->>'amount')::numeric <> 63000 or (x.adjustments->1->>'amount_usd')::numeric <> 110 then
      f := f || ('los montos deben salir de Invu: ' || x.adjustments::text); end if;
    if x.adjusted_at is null or x.adjustments->0->>'table_name' <> 'Mesa 1' then f := f || 'falta quién/cuándo o la mesa'::text; end if;

    r := pg_temp.w_try(format(save, d, false)); select * into x from public.cash_closings where id = cid; total := total + 1;
    if jsonb_array_length(x.adjustments) <> 2 then f := f || 'guardar otra vez no debe borrar el reajuste'::text; end if;

    r := pg_temp.w_try(format(save, d, true)); select * into x from public.cash_closings where id = cid; total := total + 3;
    if r <> 'ok:1' or x.result <> 'cuadra' then f := f || ('con reajuste debe cuadrar: ' || r); end if;
    if (x.diff_cash, x.diff_card_crc, x.diff_card_usd) is distinct from (0.00, 0.00, 0.01) then
      f := f || format('diferencias: %s %s %s', x.diff_cash, x.diff_card_crc, x.diff_card_usd); end if;
    if x.invu_cash <> 143000 or x.invu_card_crc <> 100000 then f := f || 'invu_* debe quedar como en Invu'::text; end if;
    select invu_changed::text into r from public.cash_closing_days('test_ca', d, d); total := total + 1;
    if r <> 'false' then f := f || 'el reajuste no es un cambio de Invu'::text; end if;
    r := pg_temp.w_try(format(setq, cid, '[]')); total := total + 1; if r not like '%CLOSING_CONFIRMED' then f := f || ('confirmado no se toca: ' || r); end if;

    perform public.reopen_cash_closing(cid, 'prueba');
    reset role;
    update public.invu_orders set payments = '[{"name":"Tarjeta Colones","amount":63000}]' where client_id = 'test_ca' and order_id = '1';
    perform pg_temp.w_as(a, 'consultant', null);
    r := pg_temp.w_try(format(save, d, true)); total := total + 1;
    if r not like '%CLOSING_ADJUSTMENT_STALE' then f := f || ('corregida en Invu: ' || r); end if;
    r := pg_temp.w_try(format(setq, cid, '[]')); select * into x from public.cash_closings where id = cid; total := total + 1;
    if r <> 'ok:1' or x.adjusted_at is not null or x.adjusted_by_name <> '' then f := f || ('quitar: ' || r); end if;

    foreach rol in array array['kitchen_lead','floor_lead','staff','accountant'] loop
      perform pg_temp.w_as(b, rol, 'test_ca');
      r := pg_temp.w_try(format(setq, cid, '[]')); total := total + 1;
      if r not like '42501:CLOSING_FORBIDDEN' then f := f || (rol || ' no reajusta: ' || r); end if;
    end loop;
    perform pg_temp.w_as(b, 'owner', 'test_cb');
    r := pg_temp.w_try(format(setq, cid, '[]')); total := total + 1; if r not like '42501:%' then f := f || ('dueña de otro: ' || r); end if;
    r := pg_temp.w_try(format($q$select public.cash_build_adjustments('test_ca', %L, '[]')$q$, d)); total := total + 1;
    if r not like '42501:%' then f := f || ('función interna abierta: ' || r); end if;
    r := pg_temp.w_try(format($q$update public.cash_closings set adjustments = '[]' where id = %L$q$, cid)); total := total + 1;
    if r not like '42501:%' then f := f || ('escritura directa: ' || r); end if;
    reset role;
    raise exception 'ROLLBACK_SIM';
  exception when others then
    reset role;
    if sqlerrm <> 'ROLLBACK_SIM' then f := f || ('error: ' || sqlerrm); end if;
  end;
  return json_build_object('ok', array_length(f, 1) is null, 'failures', f, 'total', total);
end $$;
select pg_temp.run_adj_simulation();
