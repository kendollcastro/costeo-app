-- ============================================================
-- SiwaFood — Simulación transaccional: lista de compras (migraciones 020 y 021)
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

create or replace function pg_temp.run_buy_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; v uuid; vb uuid; pk uuid; pn uuid; pz uuid; pb uuid; c uuid; cb uuid; c2 uuid; l uuid; l2 uuid; it uuid; o uuid; rol text; n numeric;
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ba','A'), ('test_bb','B');
    insert into public.vendors (client_id, name) values ('test_ba','Prov') returning id into v;
    insert into public.vendor_payment_info (vendor_id, phone, sinpe) values (v, '80000000', '89999999');
    insert into public.vendors (client_id, name) values ('test_bb','Otro') returning id into vb;
    insert into public.count_products (client_id, area, section, sort_order, name, count_unit, invu_unit, factor, min_qty, max_qty) values
      ('test_ba','Cocina','Mariscos',1,'Paquete','paquete','Kilogramo',0.2,18,52) returning id into pk;
    insert into public.count_products (client_id, area, section, sort_order, name, count_unit, invu_unit, factor) values ('test_ba','Cocina','Mariscos',2,'Sin minimo','unidad','Unidad',1) returning id into pn;
    insert into public.count_products (client_id, area, section, sort_order, name, count_unit, invu_unit, factor, min_qty, max_qty) values ('test_ba','Cocina','Verduras',3,'Sobra','kg','Kilogramo',1,2,5) returning id into pz;
    insert into public.count_products (client_id, area, section, sort_order, name, count_unit, invu_unit, factor, min_qty, max_qty) values ('test_ba','Bar','Cervezas',1,'Cerveza','unidad','Unidad',1,6,18) returning id into pb;

    perform pg_temp.w_as(a, 'kitchen_lead', 'test_ba');
    f := f || array[
      pg_temp.w_is('ajusta su producto', format('select public.set_product_ordering(%L,%L,''kg'',5,true)', pk, v), 'ok:1'),
      pg_temp.w_is('proveedor ajeno', format('select public.set_product_ordering(%L,%L,''kg'',5,true)', pk, vb), '%PURCHASE_VENDOR'),
      pg_temp.w_is('unidad a medias', format('select public.set_product_ordering(%L,%L,''kg'',null,true)', pk, v), '%PURCHASE_UNIT'),
      pg_temp.w_is('producto de bar', format('select public.set_product_ordering(%L,%L,'''',null,true)', pb, v), '42501%'),
      pg_temp.w_is('banco cerrado', 'select sinpe from public.vendor_payment_info', 'ok:0')];
    if (select phone from public.order_vendors('test_ba')) <> '80000000' then f := f || 'telefono'::text; end if;
    c := public.start_stock_count('test_ba','Cocina');
    perform public.save_count_lines(c, json_build_array(json_build_object('product_id',pk,'qty',7),json_build_object('product_id',pn,'qty',0),json_build_object('product_id',pz,'qty',3))::jsonb);
    f := f || pg_temp.w_is('conteo sin enviar', format('select public.add_count_to_purchase_list(%L)', c), '%PURCHASE_COUNT');
    perform public.submit_stock_count(c, true);
    l := public.add_count_to_purchase_list(c);
    -- faltan 45 paquetes de 5 por kg = 9 kg; "Sobra" no entra; el que esta en cero sin minimo queda por decidir
    if (select count(*) from public.purchase_list_items where list_id = l) <> 2 then f := f || 'renglones'::text; end if;
    select qty into n from public.purchase_list_items where list_id = l and product_id = pk; if n is distinct from 9 then f := f || ('cantidad ' || coalesce(n::text,'null')); end if;
    if (select qty from public.purchase_list_items where list_id = l and product_id = pn) is not null then f := f || 'sin minimo'::text; end if;
    select id into it from public.purchase_list_items where list_id = l and product_id = pk;
    perform public.save_purchase_item(l, it, '', v, 8, 'kg', true);
    if public.add_count_to_purchase_list(c) <> l or (select qty from public.purchase_list_items where id = it) <> 8 then f := f || 'repetir pisa cambios'::text; end if;
    f := f || array[
      pg_temp.w_is('agrega a mano', format('select public.save_purchase_item(%L,null,''Servilletas'',null,2,''paquete'')', l), 'ok:1'),
      pg_temp.w_is('escribe directo', format('update public.purchase_list_items set qty = 1 where id = %L', it), '42501%'),
      pg_temp.w_is('lider aprueba', format('select public.review_purchase_list(%L,''aprobar'')', l), '42501%'),
      pg_temp.w_is('llama interna', format('select public.purchase_list_for_edit(%L)', l), '42501%')];

    -- 021: retomar el conteo enviado, completar y volver a enviar
    perform public.continue_stock_count(c);
    f := f || array[pg_temp.w_is('retomar dos veces', format('select public.continue_stock_count(%L)', c), '%COUNT_CLOSED'),
      pg_temp.w_is('lista con conteo abierto', format('select public.add_count_to_purchase_list(%L)', c), '%PURCHASE_COUNT')];
    perform public.save_count_lines(c, json_build_array(json_build_object('product_id',pz,'qty',1))::jsonb);
    perform public.submit_stock_count(c, true);
    l2 := public.add_count_to_purchase_list(c);
    if l2 <> l or (select qty from public.purchase_list_items where id = it) is distinct from 8
      or (select qty from public.purchase_list_items where list_id = l and product_id = pz) is distinct from 4 then f := f || 'lista al retomar'::text; end if;

    perform pg_temp.w_as(b, 'floor_lead', 'test_ba');
    cb := public.start_stock_count('test_ba','Bar');
    perform public.save_count_lines(cb, json_build_array(json_build_object('product_id',pb,'qty',2))::jsonb);
    perform public.submit_stock_count(cb, true);
    if public.add_count_to_purchase_list(cb) <> l then f := f || 'bar en otra lista'::text; end if;
    f := f || pg_temp.w_is('bar suma conteo de cocina', format('select public.add_count_to_purchase_list(%L)', c), '42501%');

    foreach rol in array array['staff','accountant','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_bb'); else perform pg_temp.w_as(b, rol, 'test_ba'); end if;
      if (select count(*) from public.purchase_lists where client_id = 'test_ba') + (select count(*) from public.purchase_list_items where client_id = 'test_ba') + (select count(*) from public.purchase_list_counts x where x.list_id = l) <> 0 then f := f || ('lectura ' || rol); end if;
      f := f || array[pg_temp.w_is(rol || ' proveedores', 'select * from public.order_vendors(''test_ba'')', '42501%'),
        pg_temp.w_is(rol || ' edita', format('select public.remove_purchase_item(%L)', it), '42501%'),
        pg_temp.w_is(rol || ' aprueba', format('select public.review_purchase_list(%L,''aprobar'')', l), '42501%')];
    end loop;

    perform pg_temp.w_as(b, 'owner', 'test_ba');
    perform public.review_purchase_list(l, 'aprobar');
    if (select count(*) from public.purchase_orders where list_id = l) <> 2 then f := f || 'pedidos por proveedor'::text; end if;
    f := f || array[pg_temp.w_is('aprueba dos veces', format('select public.review_purchase_list(%L,''aprobar'')', l), '%PURCHASE_CLOSED'),
      pg_temp.w_is('edita aprobada', format('select public.save_purchase_item(%L,%L,'''',null,1,''kg'')', l, it), '%PURCHASE_CLOSED')];
    select id into o from public.purchase_orders where list_id = l and vendor_id = v;

    perform public.review_stock_count(c, 'revisar');
    perform pg_temp.w_as(b, 'floor_lead', 'test_ba');
    f := f || pg_temp.w_is('bar retoma cocina', format('select public.continue_stock_count(%L)', c), '42501%');
    perform pg_temp.w_as(a, 'kitchen_lead', 'test_ba');
    f := f || pg_temp.w_is('retomar revisado', format('select public.continue_stock_count(%L)', c), '%COUNT_CLOSED');
    f := f || array[pg_temp.w_is('llega sin mandar', format('select public.mark_purchase_order(%L,''llego'')', o), '%PURCHASE_CLOSED'),
      pg_temp.w_is('lider manda', format('select public.mark_purchase_order(%L,''mandado'')', o), 'ok:1')];
    c2 := public.start_stock_count('test_ba','Cocina');
    perform public.save_count_lines(c2, json_build_array(json_build_object('product_id',pk,'qty',0))::jsonb);
    perform public.submit_stock_count(c2, true);
    l2 := public.add_count_to_purchase_list(c2);
    -- faltan 52 = 11 kg; ya vienen 8 → 3
    if l2 = l or (select qty from public.purchase_list_items where list_id = l2 and product_id = pk) is distinct from 3 then f := f || 'en camino'::text; end if;

    perform pg_temp.w_as(b, 'owner', 'test_ba');
    f := f || array[pg_temp.w_is('reabre lo mandado', format('select public.review_purchase_list(%L,''reabrir'')', l), '%PURCHASE_SENT'),
      pg_temp.w_is('recibe', format('select public.mark_purchase_order(%L,''llego'',''falto 1 kg'')', o), 'ok:1'),
      pg_temp.w_is('anula borrador', format('select public.review_purchase_list(%L,''anular'')', l2), 'ok:1')];
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_buy_simulation() as result;
