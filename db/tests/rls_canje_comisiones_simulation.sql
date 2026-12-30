-- ============================================================
-- SiwaFood — Simulación transaccional: canje de comisiones por comida (migración 029)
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

create or replace function pg_temp.w_eq(p_name text, a anyelement, b anyelement) returns text language sql as $$ select case when a is not distinct from b then null else p_name || ': ' || coalesce(a::text,'null') || ' <> ' || coalesce(b::text,'null') end $$;

create or replace function pg_temp.run_credit_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; p uuid; q uuid; r jsonb; d date; u uuid; rol text; c uuid[];
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name, pos_provider) values ('test_ca','A','invu'), ('test_cb','B','invu');
    d := public.client_today('test_ca');
    insert into public.commission_providers (client_id, name) values ('test_ca','Uno') returning id into p;
    insert into public.commission_providers (client_id, name) values ('test_ca','Dos') returning id into q;
    -- comisiones de 50, 100 y 150
    insert into public.invu_orders (client_id, order_id, num_cita, kind, day, total, net) select 'test_ca', g::text, 'C'||g, 'closed', d-9+g, 1130*g, 1000*g from generate_series(1,3) g;
    insert into public.invu_orders (client_id, order_id, num_cita, original_num_cita, kind, day, total, net, payments) values
      ('test_ca','k1','K1','','closed',d-2,200,170,'[{"name":"Canje Comisión","amount":120},{"name":"Efectivo","amount":80}]'),
      ('test_ca','k2','K2','','closed',d-1,100,85,'[{"name":"CANJE COMISIÓN","amount":100}]'),
      ('test_ca','n2','N2','K2','credit',d-1,-40,-34,'[{"name":"Canje Comisión","amount":-40}]'),
      ('test_ca','k3','K3','','closed',d,500,425,'[{"name":"Canje Comisión","amount":500}]'),
      ('test_ca','e1','E1','','closed',d,50,40,'[{"name":"Efectivo","amount":50}]');
    perform pg_temp.w_as(a, 'manager', 'test_ca');
    perform public.register_commission(p,'1'); perform public.register_commission(p,'2'); perform public.register_commission(p,'3');
    select array_agg(id order by order_id) into c from public.commissions where client_id = 'test_ca';
    f := f || array[pg_temp.w_is('sin acumular', format('select public.use_commission_credit(%L,''k1'')', p), '%COMMISSION_NOT_ACCUMULATING')];
    perform public.set_provider_accumulates(p, true);
    r := public.get_commission_credits('test_ca');
    f := f || array[pg_temp.w_eq('saldo inicial', (r->'providers'->0->>'balance')::numeric, 300::numeric), pg_temp.w_eq('por asignar', jsonb_array_length(r->'unassigned'), 3),
      pg_temp.w_eq('nota de crédito resta', (select (x->>'amount')::numeric from jsonb_array_elements(r->'unassigned') x where x->>'order_id' = 'k2'), 60::numeric),
      pg_temp.w_is('no se paga con plata', format('select public.pay_commissions(%L,%L,''sinpe'')', array[c[1]], d), '%COMMISSION_ACCUMULATES'),
      pg_temp.w_is('orden sin canje', format('select public.use_commission_credit(%L,''e1'')', p), '%COMMISSION_ORDER_NOT_FOUND'),
      pg_temp.w_is('canje de 120', format('select public.use_commission_credit(%L,''k1'')', p), 'ok:1'),
      pg_temp.w_is('dos veces', format('select public.use_commission_credit(%L,''k1'')', p), '%COMMISSION_CREDIT_USED')];
    r := public.get_commission_credits('test_ca');
    f := f || array[pg_temp.w_eq('saldo 180', (r->'providers'->0->>'balance')::numeric, 180::numeric), pg_temp.w_eq('quedan por asignar', jsonb_array_length(r->'unassigned'), 2),
      pg_temp.w_eq('cubrió la primera', (select string_agg(status, ',' order by order_id) from public.commissions where client_id = 'test_ca'), 'pagada,pendiente,pendiente'),
      pg_temp.w_eq('forma canje', (select paid_method || paid_reference from public.commissions where id = c[1]), 'canjeCanje orden K1'),
      pg_temp.w_is('no se apaga a medias', format('select public.set_provider_accumulates(%L,false)', p), '%COMMISSION_CREDIT_OPEN')];
    perform public.use_commission_credit(p, 'k2');
    r := public.get_commission_credits('test_ca');
    f := f || array[pg_temp.w_eq('saldo 120', (r->'providers'->0->>'balance')::numeric, 120::numeric),
      pg_temp.w_eq('cubrió dos', (select string_agg(status, ',' order by order_id) from public.commissions where client_id = 'test_ca'), 'pagada,pagada,pendiente')];
    -- desmarcar un pago por canje no regala ni quita saldo
    perform public.unmark_commission_paid(c[2], 'prueba');
    f := f || pg_temp.w_eq('desmarcar no cambia el saldo', (public.get_commission_credits('test_ca')->'providers'->0->>'balance')::numeric, 120::numeric);
    -- se pasa del saldo: queda en rojo, no se pierde
    perform public.use_commission_credit(p, 'k3');
    r := public.get_commission_credits('test_ca');
    f := f || array[pg_temp.w_eq('queda debiendo', (r->'providers'->0->>'balance')::numeric, -380::numeric), pg_temp.w_eq('usado', (r->'providers'->0->>'used')::numeric, 680::numeric)];
    u := (select (x->>'id')::uuid from jsonb_array_elements(r->'providers'->0->'uses') x where (x->>'amount')::numeric = 500);
    f := f || array[pg_temp.w_is('quita sin motivo', format('select public.void_commission_credit(%L,'' '')', u), '%COMMISSION_REASON_REQUIRED'), pg_temp.w_is('quita', format('select public.void_commission_credit(%L,''era de otro'')', u), 'ok:1')];
    r := public.get_commission_credits('test_ca');
    f := f || array[pg_temp.w_eq('vuelve el saldo', (r->'providers'->0->>'balance')::numeric, 120::numeric), pg_temp.w_eq('vuelve a salir', jsonb_array_length(r->'unassigned'), 1),
      pg_temp.w_eq('dos cubiertas', (select string_agg(status, ',' order by order_id) from public.commissions where client_id = 'test_ca'), 'pagada,pagada,pendiente'),
      pg_temp.w_is('tabla directa', 'select * from public.commission_credit_uses', '42501%'), pg_temp.w_is('interna', format('select public.settle_provider_credit(%L,%L,''x'')', p, d), '42501%'),
      pg_temp.w_is('columna directa', format('update public.commission_providers set accumulates = false where id = %L', p), '42501%')];
    -- lo que comió de más se cubre solo con la comisión siguiente
    perform public.use_commission_credit(p, 'k3');
    reset role;
    insert into public.invu_orders (client_id, order_id, num_cita, kind, day, total, net) values ('test_ca','9','C9','closed',d,8600,7600);
    perform pg_temp.w_as(a, 'manager', 'test_ca');
    perform public.register_commission(p,'9');
    f := f || array[pg_temp.w_eq('se compensa', (public.get_commission_credits('test_ca')->'providers'->0->>'balance')::numeric, 0::numeric),
      pg_temp.w_is('ya se puede apagar', format('select public.set_provider_accumulates(%L,false)', p), 'ok:1')];
    f := f || array[pg_temp.w_eq('todo cubierto', (select count(*) from public.commissions where client_id = 'test_ca' and status = 'pendiente'), 0::bigint)];
    perform public.set_provider_accumulates(p, true);
    reset role;
    update public.invu_orders set payments = '[{"name":"Canje Comisión","amount":90}]' where client_id = 'test_ca' and order_id = 'k1';
    perform pg_temp.w_as(a, 'manager', 'test_ca');
    f := f || pg_temp.w_eq('avisa si cambió', (select (x->>'changed')::boolean from jsonb_array_elements(public.get_commission_credits('test_ca')->'providers'->0->'uses') x where (x->>'amount')::numeric = 120), true);

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_cb'); else perform pg_temp.w_as(b, rol, 'test_ca'); end if;
      f := f || array[pg_temp.w_is(rol || ' lee', 'select public.get_commission_credits(''test_ca'')', '42501%'), pg_temp.w_is(rol || ' marca', format('select public.set_provider_accumulates(%L,true)', q), '42501%'),
        pg_temp.w_is(rol || ' canjea', format('select public.use_commission_credit(%L,''k3'')', p), '42501%'), pg_temp.w_is(rol || ' quita', format('select public.void_commission_credit(%L,''x'')', u), '42501%')];
    end loop;
    reset role;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;
select pg_temp.run_credit_simulation() as result;
