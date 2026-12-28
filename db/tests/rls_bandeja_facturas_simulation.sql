-- ============================================================
-- SiwaFood — Simulación transaccional: bandeja de facturas (migración 023)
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

create or replace function pg_temp.run_inbox_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; va uuid; n integer; ids uuid[]; rol text; k text := repeat('5',21); docs jsonb; r record;
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ia','A'), ('test_ib','B');
    insert into public.vendors (client_id, name, tax_id, credit_days) values ('test_ia','Verdulera','3-101-000001',7) returning id into va;
    insert into public.vendor_bills (client_id, vendor_id, hacienda_key, invoice_number, issue_date, due_date, total) values ('test_ia', va, k||lpad('9',29,'0'), 'vieja', current_date, current_date, 500);
    docs := jsonb_build_array(
      jsonb_build_object('key',k||lpad('1',29,'0'),'type','factura','date',current_date-1,'tax_id','3101000001','vendor','VERDULERA SA','on_credit',false,'days',0,'currency','CRC','total',1000.456),
      jsonb_build_object('key',k||lpad('2',29,'0'),'type','factura','date',current_date-1,'tax_id','3101000002','vendor','Nueva SA','on_credit',true,'days',15,'currency','CRC','total',2000),
      jsonb_build_object('key',k||lpad('3',29,'0'),'type','factura','date',current_date-1,'tax_id','3101000003','vendor','Super SA','on_credit',false,'days',90,'currency','CRC','total',300),
      jsonb_build_object('key',k||lpad('4',29,'0'),'type','nota_credito','date',current_date,'tax_id','3101000001','vendor','VERDULERA SA','on_credit',false,'days',0,'currency','CRC','total',50),
      jsonb_build_object('key',k||lpad('9',29,'0'),'type','factura','date',current_date,'tax_id','3101000001','vendor','VERDULERA SA','on_credit',true,'days',7,'currency','CRC','total',500));
    n := public.load_vendor_inbox('test_ia', docs);
    if n <> 4 then f := f || ('carga ' || n); end if;
    n := public.load_vendor_inbox('test_ia', docs);
    if n <> 0 then f := f || 'duplica'::text; end if;

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_ib'); else perform pg_temp.w_as(b, rol, 'test_ia'); end if;
      f := f || array[pg_temp.w_is(rol || ' lista', 'select * from public.list_vendor_inbox(''test_ia'')', '42501%'),
        pg_temp.w_is(rol || ' agrega', 'select public.accept_vendor_inbox(''test_ia'', ''{}'')', '42501%'),
        pg_temp.w_is(rol || ' descarta', 'select public.discard_vendor_inbox(''test_ia'', ''{}'')', '42501%')];
    end loop;

    perform pg_temp.w_as(a, 'manager', 'test_ia');
    f := f || array[pg_temp.w_is('carga desde el navegador', 'select public.load_vendor_inbox(''test_ia'', ''[]'')', '42501%'),
      pg_temp.w_is('lee directo', 'select * from public.vendor_inbox', '42501%')];
    select string_agg(vendor_name || ':' || suggested || ':' || (due_date - issue_date) || ':' || (vendor_id is not null), ' ' order by total) as x into r from public.list_vendor_inbox('test_ia');
    if r.x <> 'Verdulera:true:7:true Super SA:false:0:false Verdulera:true:7:true Nueva SA:true:15:false' then f := f || ('lista ' || r.x); end if;
    select array_agg(id) into ids from public.list_vendor_inbox('test_ia') where suggested;
    n := public.accept_vendor_inbox('test_ia', ids);
    if n <> 3 then f := f || ('agrega ' || n); end if;
    n := public.accept_vendor_inbox('test_ia', ids);
    if n <> 0 then f := f || 'agrega dos veces'::text; end if;
    if (select count(*) from public.vendor_bills where client_id = 'test_ia' and source = 'correo' and created_by = a) <> 2
      or (select count(*) from public.vendor_credits where client_id = 'test_ia' and bill_id is null) <> 1
      or (select credit_days from public.vendors where client_id = 'test_ia' and tax_id = '3101000002') <> 15
      or (select total from public.vendor_bills where vendor_id = va and source = 'correo') <> 1000.46 then f := f || 'facturas creadas'::text; end if;
    select array_agg(id) into ids from public.list_vendor_inbox('test_ia');
    n := public.discard_vendor_inbox('test_ia', ids);
    if n <> 1 or (select count(*) from public.list_vendor_inbox('test_ia')) <> 0 then f := f || 'descarta'::text; end if;
    n := public.restore_vendor_inbox('test_ia', ids);
    if n <> 1 then f := f || 'restaura'::text; end if;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_inbox_simulation() as result;
