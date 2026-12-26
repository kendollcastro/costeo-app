-- ============================================================
-- SiwaFood — Simulación transaccional: conteo de inventario (migración 017)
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

create or replace function pg_temp.run_inv_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; k1 uuid; k2 uuid; b1 uuid; b2 uuid; ck uuid; cb uuid; x record; rol text;
  l text := 'select public.save_count_lines(%L, %L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ia','A'), ('test_ib','B');
    insert into public.count_products (client_id, area, name, count_unit, invu_code, invu_name, invu_unit, factor, min_qty, max_qty, shared) values
      ('test_ia','Cocina','Limón','kg','P1','Limón','Kilogramo',1,5,10,true), ('test_ia','Cocina','Perejil','rollo','P2','Perejil','Kilogramo',0.06,null,null,false),
      ('test_ia','Bar','Limón','kg','P1','Limón','Kilogramo',1,null,null,true), ('test_ia','Bar','Ron','botella','P3','Ron','Litros',0.75,null,null,false);
    select id into k1 from public.count_products where client_id='test_ia' and area='Cocina' and invu_code='P1';
    select id into k2 from public.count_products where client_id='test_ia' and invu_code='P2';
    select id into b1 from public.count_products where client_id='test_ia' and area='Bar' and invu_code='P1';
    select id into b2 from public.count_products where client_id='test_ia' and invu_code='P3';
    insert into public.invu_catalog (client_id, kind, invu_id, code, name, unit, unit_cost) values ('test_ia','ingredient',1,'P3','Ron','ml',10);

    perform pg_temp.w_as(a, 'kitchen_lead', 'test_ia');
    ck := public.start_stock_count('test_ia','Cocina');
    if public.start_stock_count('test_ia','Cocina') <> ck then f := f || 'abre dos conteos'::text; end if;
    if (select count(*) from public.count_products) <> 2 then f := f || 'cocina ve el bar'::text; end if;
    f := f || array[
      pg_temp.w_is('cocina abre bar', 'select public.start_stock_count(''test_ia'',''Bar'')', '42501%'),
      pg_temp.w_is('vacío no se envía', format('select public.submit_stock_count(%L)', ck), '%COUNT_EMPTY'),
      pg_temp.w_is('producto de otra área', format(l, ck, json_build_array(json_build_object('product_id',b2,'qty',1))), '%COUNT_LINES'),
      pg_temp.w_is('negativo', format(l, ck, json_build_array(json_build_object('product_id',k1,'qty',-1))), '%COUNT_LINES'),
      pg_temp.w_is('repetido', format(l, ck, json_build_array(json_build_object('product_id',k1,'qty',1),json_build_object('product_id',k1,'qty',2))), '%COUNT_LINES'),
      pg_temp.w_is('guarda', format(l, ck, json_build_array(json_build_object('product_id',k1,'qty',3,'counted_at','2020-01-01T00:00:00Z'))), 'ok:1'),
      pg_temp.w_is('avisa faltantes', format('select public.submit_stock_count(%L)', ck), '%COUNT_MISSING:1'),
      pg_temp.w_is('escribe directo', format('insert into public.stock_count_lines (count_id, product_id, qty, factor) values (%L,%L,1,1)', ck, k2), '42501%'),
      pg_temp.w_is('cocina cambia factor', 'update public.count_products set factor = 9', 'ok:0'),
      pg_temp.w_is('producto nuevo', format('select public.save_count_extra(%L, ''Nuevo'', ''kg'', 1)', ck), 'ok:1'),
      pg_temp.w_is('guarda 2', format(l, ck, json_build_array(json_build_object('product_id',k2,'qty',2))), 'ok:1'),
      pg_temp.w_is('quita', format(l, ck, json_build_array(json_build_object('product_id',k2,'qty',null))), 'ok:1'),
      pg_temp.w_is('vuelve a poner', format(l, ck, json_build_array(json_build_object('product_id',k2,'qty',2))), 'ok:1')];
    if (select invu_qty from public.stock_count_lines where product_id = k2) <> 0.12 then f := f || 'conversión'::text; end if;
    if (select counted_at < started_at from public.stock_count_lines s join public.stock_counts c on c.id = s.count_id where product_id = k1) then f := f || 'hora falsa'::text; end if;
    f := f || array[
      pg_temp.w_is('envía', format('select public.submit_stock_count(%L)', ck), 'ok:1'),
      pg_temp.w_is('cocina corrige enviado', format(l, ck, json_build_array(json_build_object('product_id',k1,'qty',9))), '%COUNT_CLOSED'),
      pg_temp.w_is('cocina revisa', format('select public.review_stock_count(%L, ''revisar'')', ck), '42501%'),
      pg_temp.w_is('cocina ve totales', format('select * from public.stock_count_totals(array[%L]::uuid[])', ck), '42501%')];
    select * into x from public.stock_order_list(ck);
    if x.to_order is distinct from 7 then f := f || 'lista de pedido'::text; end if;

    perform pg_temp.w_as(a, 'manager', 'test_ia');
    f := f || pg_temp.w_is('revisa lo que envió', format('select public.review_stock_count(%L, ''revisar'')', ck), '%COUNT_OWN');
    perform pg_temp.w_as(b, 'manager', 'test_ia');
    select * into x from public.stock_count_totals(array[ck]) t where t.invu_code = 'P1';
    if not x.incomplete then f := f || 'compartido incompleto sin aviso'::text; end if;
    f := f || pg_temp.w_is('revisa', format('select public.review_stock_count(%L, ''revisar'')', ck), 'ok:1');
    f := f || pg_temp.w_is('reabre sin motivo', format('select public.review_stock_count(%L, ''reabrir'')', ck), '%COUNT_REASON');

    perform pg_temp.w_as(a, 'floor_lead', 'test_ia');
    cb := public.start_stock_count('test_ia','Bar');
    perform public.save_count_lines(cb, json_build_array(json_build_object('product_id',b1,'qty',4), json_build_object('product_id',b2,'qty',2))::jsonb);
    perform public.submit_stock_count(cb);
    if (select count(*) from public.stock_counts) <> 1 then f := f || 'salón ve conteo de cocina'::text; end if;
    f := f || pg_temp.w_is('salón anula', format('select public.review_stock_count(%L, ''anular'', ''x'')', cb), '42501%');

    perform pg_temp.w_as(b, 'owner', 'test_ia');
    select * into x from public.stock_count_totals(array[ck, cb]) t where t.invu_code = 'P1';
    if x.invu_qty <> 7 or x.incomplete or x.areas <> 'Bar + Cocina' then f := f || 'suma de áreas'::text; end if;
    select * into x from public.stock_count_totals(array[ck, cb]) t where t.invu_code = 'P3';
    if x.invu_qty <> 1.5 or x.value <> 15000 then f := f || ('valor: ' || x.value); end if;
    update public.count_products set factor = 1 where id = b2;
    if (select invu_qty from public.stock_count_lines where product_id = b2) <> 1.5 then f := f || 'cambiar factor altera lo viejo'::text; end if;

    foreach rol in array array['staff','accountant','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_ib'); else perform pg_temp.w_as(b, rol, 'test_ia'); end if;
      if (select count(*) from public.count_products)+(select count(*) from public.stock_counts)+(select count(*) from public.stock_count_lines)
        +(select count(*) from public.stock_count_extras) <> 0 then f := f || (rol || ' ve inventario'); end if;
      f := f || array[pg_temp.w_is(rol || ' abre', 'select public.start_stock_count(''test_ia'',''Bar'')', '42501%'),
        pg_temp.w_is(rol || ' guarda', format(l, cb, json_build_array(json_build_object('product_id',b1,'qty',1))), '42501%'),
        pg_temp.w_is(rol || ' anula', format('select public.review_stock_count(%L, ''anular'', ''x'')', cb), '42501%'),
        pg_temp.w_is(rol || ' totales', format('select * from public.stock_count_totals(array[%L]::uuid[])', cb), '42501%')];
    end loop;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_inv_simulation() as result;
