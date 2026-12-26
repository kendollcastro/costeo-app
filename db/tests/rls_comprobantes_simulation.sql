-- ============================================================
-- SiwaFood — Simulación transaccional: comprobantes de pago (migración 019)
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

create or replace function pg_temp.run_rec_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; v uuid; pa uuid := gen_random_uuid(); pb uuid := gen_random_uuid(); vb uuid; ruta text; ajena text; rid uuid; rol text;
  up text := 'insert into storage.objects (bucket_id, name) values (%L, %L)'; ad text := 'select public.add_payment_receipt(%L,%L,%L,%L)'; qu text := 'select public.remove_payment_receipt(%L,%L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ra','A'), ('test_rb','B');
    insert into public.vendors (client_id, name) values ('test_ra','Prov') returning id into v;
    insert into public.vendors (client_id, name) values ('test_rb','Otro') returning id into vb;
    insert into public.vendor_payments (id, client_id, vendor_id, paid_date, method, amount) values (pa,'test_ra',v,current_date,'transferencia',1000), (pb,'test_rb',vb,current_date,'transferencia',1000);
    ruta := 'test_ra/' || pa || '/' || gen_random_uuid() || '.jpg'; ajena := 'test_rb/' || pb || '/' || gen_random_uuid() || '.jpg';

    perform pg_temp.w_as(a, 'manager', 'test_ra');
    f := f || array[
      pg_temp.w_is('registra sin archivo', format(ad, pa, ruta, 'x', 'image/jpeg'), '%RECEIPT_FILE'),
      pg_temp.w_is('sube', format(up, 'comprobantes', ruta), 'ok:1'),
      pg_temp.w_is('sube a otro restaurante', format(up, 'comprobantes', ajena), '42501%'),
      pg_temp.w_is('sube ruta rara', format(up, 'comprobantes', 'test_ra/' || pa || '/../x.jpg'), '42501%'),
      pg_temp.w_is('sube html', format(up, 'comprobantes', 'test_ra/' || pa || '/' || gen_random_uuid() || '.html'), '42501%'),
      pg_temp.w_is('mezcla pagos', format(ad, pb, ruta, 'x', 'image/jpeg'), '42501%'),
      pg_temp.w_is('escribe directo', format('insert into public.vendor_payment_receipts (client_id,payment_id,path,mime) values (''test_ra'',%L,''x'',''image/jpeg'')', pa), '42501%')];
    rid := public.add_payment_receipt(pa, ruta, 'captura.jpg', 'image/jpeg');
    f := f || array[
      pg_temp.w_is('repite archivo', format(ad, pa, ruta, 'x', 'image/jpeg'), '23505%'),
      pg_temp.w_is('borra archivo', 'delete from storage.objects where bucket_id = ''comprobantes''', 'ok:0'),
      pg_temp.w_is('quita sin motivo', format(qu, rid, ' '), '%PAYABLE_REASON')];

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_rb'); else perform pg_temp.w_as(b, rol, 'test_ra'); end if;
      if (select count(*) from public.vendor_payment_receipts where client_id = 'test_ra') <> (rol = 'accountant')::integer
        or (select count(*) from storage.objects where name = ruta) <> (rol = 'accountant')::integer then f := f || ('lectura ' || rol); end if;
      f := f || array[pg_temp.w_is(rol || ' sube', format(up, 'comprobantes', 'test_ra/' || pa || '/' || gen_random_uuid() || '.jpg'), '42501%'),
        pg_temp.w_is(rol || ' quita', format(qu, rid, 'x'), '42501%')];
    end loop;

    perform pg_temp.w_as(a, 'owner', 'test_ra');
    perform public.remove_payment_receipt(rid, 'era de otro pago');
    f := f || pg_temp.w_is('quita dos veces', format(qu, rid, 'x'), '%PAYABLE_NOT_OPEN');
    perform public.void_vendor_payment(pa, 'prueba');
    f := f || pg_temp.w_is('sube a pago anulado', format(up, 'comprobantes', 'test_ra/' || pa || '/' || gen_random_uuid() || '.jpg'), '42501%');
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_rec_simulation() as result;
