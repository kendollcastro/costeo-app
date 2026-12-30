-- ============================================================
-- SiwaFood — Simulación transaccional: prospectos de aliados (migración 028)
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

create or replace function pg_temp.run_prospects_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; r jsonb; p uuid; q uuid; prov uuid; cod text; rol text; st text; dt date; hoy date := (now() at time zone 'America/Costa_Rica')::date;
  nuevo text := 'select public.save_prospect(''test_pa'', null, %L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_pa','A'), ('test_pb','B');
    r := public.load_prospects('test_pa', '[
      {"name":"Hotel Ejemplo S.A.","zone":"Jacó","whatsapp":"+506 8000-0001","email":"Info@Ejemplo.test","web":"https://www.ejemplo.test/inicio","kind":"hotel"},
      {"name":"Otro nombre","zone":"Quepos","phone":"80000001"},
      {"name":"Tercero","zone":"Quepos","email":"INFO@ejemplo.test"},
      {"name":"Cuarto","zone":"jaco","web":"http://ejemplo.test"},
      {"name":"EJEMPLO tours","zone":"Jaco"},
      {"name":"Ejemplo","zone":"Quepos"},
      {"name":"Renta Uno","zone":"Quepos","web":"ejemplo.test"},
      {"name":"Con Facebook","zone":"X","web":"facebook.com/uno"},
      {"name":"También Facebook","zone":"X","web":"facebook.com/dos"},
      {"name":"","zone":"X"}, {"name":"Mal tipo","kind":"zzz"}]');
    f := f || array[pg_temp.w_eq('entran', (r->>'added')::int, 5), pg_temp.w_eq('repetidos', jsonb_array_length(r->'duplicates'), 4),
      pg_temp.w_eq('inválidos', jsonb_array_length(r->'invalid'), 2), pg_temp.w_eq('dice con quién', r->'duplicates'->0->>'of', 'Hotel Ejemplo S.A.'),
      pg_temp.w_eq('parecido por nombre', (select count(*)::int from public.prospects where client_id = 'test_pa' and maybe_duplicate_of is not null), 2)];
    select id into p from public.prospects where client_id = 'test_pa' and name like 'Hotel Ejemplo%';

    perform pg_temp.w_as(a, 'manager', 'test_pa');
    f := f || array[
      pg_temp.w_is('repetido a mano', format(nuevo, '{"name":"Nuevo","zone":"Z","whatsapp":"8000 0001"}'), '22023:PROSPECT_DUPLICATE:Hotel Ejemplo S.A.'),
      pg_temp.w_is('sin nombre', format(nuevo, '{"name":" "}'), '22023:PROSPECT_NAME%'),
      pg_temp.w_is('ajeno', 'select public.save_prospect(''test_pb'', null, ''{"name":"x"}'')', '42501%'),
      pg_temp.w_is('nuevo', format(nuevo, '{"name":"Surf Demo","zone":"Z","phone":"8000 0002"}'), 'ok:1'),
      pg_temp.w_is('tabla directa', 'select * from public.prospects', '42501%'), pg_temp.w_is('eventos directo', 'select * from public.prospect_events', '42501%'),
      pg_temp.w_is('plantillas directo', 'select * from public.prospect_templates', '42501%'), pg_temp.w_is('carga directa', 'select public.load_prospects(''test_pa'',''[]'')', '42501%'),
      pg_temp.w_is('plantilla', 'select public.save_prospect_template(''test_pa'',''p1'',''whatsapp'',''es'','''',''Hola {{nombre}}'')', 'ok:1'),
      pg_temp.w_is('plantilla vacía', 'select public.save_prospect_template(''test_pa'',''p1'',''whatsapp'',''es'','''','' '')', '22023%'),
      pg_temp.w_is('aliado a mano', format('select public.set_prospect_status(%L,''aliado'')', p), '22023%')];
    r := public.get_prospects('test_pa');
    q := (select (x->>'id')::uuid from jsonb_array_elements(r->'prospects') x where x->>'name' = 'Surf Demo');
    f := f || array[pg_temp.w_is('edición que repite', format('select public.save_prospect(''test_pa'', %L, ''{"name":"Surf Demo","zone":"Z","phone":"8000-0001"}'')', q), '22023:PROSPECT_DUPLICATE%'),
      pg_temp.w_is('edición propia', format('select public.save_prospect(''test_pa'', %L, ''{"name":"Surf Demo","zone":"Z","phone":"8000-0002"}'')', q), 'ok:1')];

    perform public.log_prospect_event(q, 'whatsapp', 'salida', 'uno'); reset role; select status, next_step_date into st, dt from public.prospects where id = q;
    f := f || array[pg_temp.w_eq('paso 1', st, 'contactado'), pg_temp.w_eq('día 3', dt, hoy + 3)];
    perform pg_temp.w_as(a, 'manager', 'test_pa'); perform public.log_prospect_event(q, 'correo', 'salida', 'dos'); reset role; select status, next_step_date into st, dt from public.prospects where id = q;
    f := f || array[pg_temp.w_eq('paso 2', st, 'seguimiento'), pg_temp.w_eq('día 7', dt, hoy + 4)];
    perform pg_temp.w_as(a, 'manager', 'test_pa'); perform public.log_prospect_event(q, 'correo', 'salida', 'tres'); reset role; select status, next_step_date into st, dt from public.prospects where id = q;
    f := f || array[pg_temp.w_eq('sin más envíos', dt, null::date)];
    perform pg_temp.w_as(a, 'manager', 'test_pa'); perform public.log_prospect_event(q, 'whatsapp', 'entrada', 'sí'); reset role; select status into st from public.prospects where id = q;
    f := f || pg_temp.w_eq('respondió', st, 'respondio');
    perform pg_temp.w_as(a, 'manager', 'test_pa');
    perform public.set_prospect_status(p, 'no_contactar');
    f := f || array[pg_temp.w_is('no contactar', format('select public.log_prospect_event(%L,''whatsapp'',''salida'',''x'')', p), '22023:PROSPECT_OPT_OUT'),
      pg_temp.w_is('nota sí', format('select public.log_prospect_event(%L,''nota'',''salida'',''x'')', p), 'ok:1'),
      pg_temp.w_is('no se convierte', format('select public.convert_prospect(%L,null,''Ana'')', p), '22023%'),
      pg_temp.w_is('sin persona', format('select public.convert_prospect(%L,null,'' '')', q), '22023%'),
      pg_temp.w_is('proveedor ajeno', format('select public.convert_prospect(%L,%L,null)', q, gen_random_uuid()), '42501%')];
    cod := public.convert_prospect(q, null, 'Ana Ejemplo'); reset role;
    select v.id into prov from public.commission_providers v where v.client_id = 'test_pa' and v.referral_code = cod and v.name = 'Ana Ejemplo' and v.company = 'Surf Demo' and v.pct = 5;
    f := f || array[case when prov is null then 'proveedor no creado' end, case when cod !~ '^ORG-[A-Z0-9]{4}$' then 'código ' || cod end,
      pg_temp.w_eq('enlace', (select provider_id from public.prospects where id = q), prov)];
    r := public.load_prospects('test_pa', '[{"name":"Vuelve","zone":"Y","whatsapp":"80000001"}]');
    f := f || pg_temp.w_eq('no contactar no reaparece', r->'duplicates'->0->>'of', 'Hotel Ejemplo S.A. (no contactar)');

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_pb'); else perform pg_temp.w_as(b, rol, 'test_pa'); end if;
      f := f || array[pg_temp.w_is(rol || ' lee', 'select public.get_prospects(''test_pa'')', '42501%'), pg_temp.w_is(rol || ' eventos', format('select public.get_prospect_events(%L)', p), '42501%'),
        pg_temp.w_is(rol || ' escribe', format(nuevo, '{"name":"y"}'), '42501%'), pg_temp.w_is(rol || ' anota', format('select public.log_prospect_event(%L,''nota'',''salida'',''x'')', p), '42501%'),
        pg_temp.w_is(rol || ' estado', format('select public.set_prospect_status(%L,''nuevo'')', p), '42501%'), pg_temp.w_is(rol || ' aviso', format('select public.clear_prospect_warning(%L)', p), '42501%'),
        pg_temp.w_is(rol || ' convierte', format('select public.convert_prospect(%L,null,''x'')', p), '42501%'), pg_temp.w_is(rol || ' plantilla', 'select public.save_prospect_template(''test_pa'',''p1'',''correo'',''es'','''',''x'')', '42501%')];
    end loop;
    reset role;
    insert into public.section_access (client_id, role, section, allowed) values ('test_pa','manager','prospects',false);
    perform pg_temp.w_as(a, 'manager', 'test_pa');
    f := f || pg_temp.w_is('sección apagada', 'select public.get_prospects(''test_pa'')', '42501%');
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;
select pg_temp.run_prospects_simulation() as result;
