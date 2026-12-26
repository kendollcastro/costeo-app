-- ============================================================
-- SiwaFood — Simulación transaccional: presentaciones y ajustes (migración 018)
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

create or replace function pg_temp.run_pres_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; fil uuid; carp uuid; mix uuid; bar uuid; nuevo uuid; ck uuid; x record; rol text;
  adj text := 'select public.adjust_count_product(%L, %L, %s, %s, %L, %L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_pa','A'), ('test_pb','B');
    insert into public.count_products (client_id, area, section, name, count_unit, invu_code, invu_name, invu_unit, factor) values
      ('test_pa','Cocina','Pescados','Filete','porción','P1','Pescado','Kilogramo',0.2), ('test_pa','Cocina','Pescados','Carpaccio','kg','P1','Pescado','Kilogramo',1),
      ('test_pa','Bar','Licores','Ron','botella','P3','Ron','Litros',0.75);
    insert into public.count_products (client_id, area, section, name, count_unit, invu_unit, factor, parts) values
      ('test_pa','Cocina','Pescados','Mezcla','paquete','Unidad',1,'[{"code":"P1","name":"Pescado","unit":"Kilogramo","qty":0.06},{"code":"P2","name":"Calamar","unit":"Kilogramo","qty":0.05}]');
    select id into fil from public.count_products where client_id='test_pa' and name='Filete';
    select id into carp from public.count_products where client_id='test_pa' and name='Carpaccio';
    select id into mix from public.count_products where client_id='test_pa' and name='Mezcla';
    select id into bar from public.count_products where client_id='test_pa' and name='Ron';
    begin
      update public.count_products set parts = '[{"code":"P1","name":"x","unit":"Kilogramo","qty":0}]' where id = mix;
      f := f || 'acepta parte en cero'::text;
    exception when check_violation then null; end;

    perform pg_temp.w_as(a, 'kitchen_lead', 'test_pa');
    ck := public.start_stock_count('test_pa','Cocina');
    perform public.save_count_lines(ck, json_build_array(json_build_object('product_id',fil,'qty',10), json_build_object('product_id',mix,'qty',5))::jsonb);
    f := f || array[
      pg_temp.w_is('ajusta', format(adj, fil, true, 6, 17, 'Porción de 200 g', 'temporada'), 'ok:1'),
      pg_temp.w_is('máximo menor', format(adj, fil, true, 6, 2, '', ''), '%COUNT_LIMITS'),
      pg_temp.w_is('ajusta el bar', format(adj, bar, false, 'null', 'null', '', ''), '42501%'),
      pg_temp.w_is('cambia factor directo', format('update public.count_products set factor = 9 where id = %L', fil), 'ok:0'),
      pg_temp.w_is('cambia partes directo', format('update public.count_products set parts = null where id = %L', mix), '42501%'),
      pg_temp.w_is('agrega repetido', 'select public.add_count_product(''test_pa'',''Cocina'',''Pescados'',''filete'',''kg'')', '%COUNT_DUPLICATE'),
      pg_temp.w_is('agrega en bar', 'select public.add_count_product(''test_pa'',''Bar'',''Licores'',''Nuevo'',''botella'')', '42501%'),
      pg_temp.w_is('agrega sin nombre', 'select public.add_count_product(''test_pa'',''Cocina'',''Pescados'','' '',''kg'')', '%COUNT_PRODUCT'),
      pg_temp.w_is('comenta', format('select public.save_count_note(%L,%L,''2 abiertos'')', ck, carp), 'ok:1'),
      pg_temp.w_is('comenta producto del bar', format('select public.save_count_note(%L,%L,''x'')', ck, bar), '%COUNT_LINES'),
      pg_temp.w_is('escribe bitácora', 'delete from public.count_product_log', '42501%')];
    nuevo := public.add_count_product('test_pa','Cocina','Pescados','Limón mandarino','unidad','');
    perform public.save_count_lines(ck, json_build_array(json_build_object('product_id',nuevo,'qty',30))::jsonb);
    if (select count(*) from public.count_product_log) <> 2 then f := f || 'bitácora'::text; end if;
    if (select reason || detail from public.count_product_log order by id limit 1) not like 'temporada%mínimo: — → 6%' then f := f || 'detalle de bitácora'::text; end if;
    if (select count(*) from public.stock_count_notes) <> 1 then f := f || 'nota'::text; end if;
    perform public.submit_stock_count(ck, true);
    f := f || pg_temp.w_is('comenta enviado', format('select public.save_count_note(%L,%L,''x'')', ck, fil), '%COUNT_CLOSED');

    perform pg_temp.w_as(b, 'owner', 'test_pa');
    select * into x from public.stock_count_totals(array[ck]) t where t.invu_code = 'P1';
    if x.invu_qty <> 2.3 then f := f || ('suma de presentaciones: ' || x.invu_qty); end if;
    if not x.incomplete or x.missing_presentations <> 1 then f := f || 'no avisa presentación sin contar'::text; end if;
    select * into x from public.stock_count_totals(array[ck]) t where t.invu_code = 'P2';
    if x.invu_qty <> 0.25 or x.incomplete then f := f || 'reparto de mezcla'::text; end if;
    select * into x from public.stock_count_totals(array[ck]) t where t.invu_code = '';
    if x.invu_qty <> 30 or x.invu_name <> 'Limón mandarino' then f := f || 'producto sin código'::text; end if;
    reset role;
    update public.count_products set parts = '[{"code":"P2","name":"Calamar","unit":"Kilogramo","qty":9}]' where id = mix;
    perform pg_temp.w_as(b, 'owner', 'test_pa');
    if (select t.invu_qty from public.stock_count_totals(array[ck]) t where t.invu_code = 'P2') <> 0.25 then f := f || 'cambiar receta altera lo viejo'::text; end if;
    perform public.save_count_lines(ck, json_build_array(json_build_object('product_id',carp,'qty',1))::jsonb);
    if (select t.incomplete from public.stock_count_totals(array[ck]) t where t.invu_code = 'P1') then f := f || 'sigue incompleto'::text; end if;

    perform public.review_stock_count(ck, 'reabrir', 'prueba');
    perform pg_temp.w_as(a, 'kitchen_lead', 'test_pa');
    perform public.adjust_count_product(fil, false, null, null, '', 'ya no se usa');
    if exists (select 1 from public.stock_count_lines where product_id = fil) then f := f || 'ocultar deja la línea sumando'::text; end if;
    f := f || pg_temp.w_is('vuelve a mostrar', format(adj, fil, true, 'null', 'null', '', ''), 'ok:1');

    foreach rol in array array['floor_lead','staff','accountant','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_pb'); else perform pg_temp.w_as(b, rol, 'test_pa'); end if;
      if (select count(*) from public.stock_count_notes) + (select count(*) from public.count_product_log) <> 0 then f := f || (rol || ' ve cocina'); end if;
      f := f || array[pg_temp.w_is(rol || ' ajusta', format(adj, fil, false, 'null', 'null', '', ''), '42501%'),
        pg_temp.w_is(rol || ' agrega', 'select public.add_count_product(''test_pa'',''Cocina'',''x'',''y'',''kg'')', '42501%'),
        pg_temp.w_is(rol || ' comenta', format('select public.save_count_note(%L,%L,''x'')', ck, carp), '42501%')];
    end loop;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_pres_simulation() as result;
