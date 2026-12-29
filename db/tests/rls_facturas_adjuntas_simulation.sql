-- ============================================================
-- SiwaFood — Simulación transaccional: facturas adjuntas (migración 025)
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

create or replace function pg_temp.run_doc_simulation() returns json language plpgsql as $$
declare a uuid; b uuid; f text[] := '{}'; v uuid; vb uuid; ba uuid; bb uuid; ruta text; otra text; ajena text; rol text;
  up text := 'insert into storage.objects (bucket_id, name) values (%L, %L)'; ad text := 'select public.add_bill_document(%L,%L,%L,%L)';
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    insert into public.clients (id, name) values ('test_ra','A'), ('test_rb','B');
    insert into public.vendors (client_id, name) values ('test_ra','Prov') returning id into v;
    insert into public.vendors (client_id, name) values ('test_rb','Otro') returning id into vb;
    insert into public.vendor_bills (client_id, vendor_id, invoice_number, issue_date, due_date, total) values ('test_ra',v,'F1',current_date,current_date,1000) returning id into ba;
    insert into public.vendor_bills (client_id, vendor_id, invoice_number, issue_date, due_date, total) values ('test_rb',vb,'F2',current_date,current_date,1000) returning id into bb;
    ruta := 'test_ra/' || ba || '/' || gen_random_uuid() || '.pdf'; otra := 'test_ra/' || ba || '/' || gen_random_uuid() || '.jpg';
    ajena := 'test_rb/' || bb || '/' || gen_random_uuid() || '.pdf';

    perform pg_temp.w_as(a, 'manager', 'test_ra');
    f := f || array[
      pg_temp.w_is('registra sin archivo', format(ad, ba, ruta, 'x', 'application/pdf'), '%RECEIPT_FILE'),
      pg_temp.w_is('sube', format(up, 'facturas', ruta), 'ok:1'),
      pg_temp.w_is('sube la segunda', format(up, 'facturas', otra), 'ok:1'),
      pg_temp.w_is('sube a otro restaurante', format(up, 'facturas', ajena), '42501%'),
      pg_temp.w_is('sube xml a mano', format(up, 'facturas', 'test_ra/' || ba || '/' || gen_random_uuid() || '.xml'), '42501%'),
      pg_temp.w_is('mezcla facturas', format(ad, bb, ruta, 'x', 'application/pdf'), '42501%'),
      pg_temp.w_is('escribe directo', format('insert into public.vendor_bill_documents (client_id,bill_id,kind,source,path,mime) values (''test_ra'',%L,''doc'',''correo'',''x'',''image/jpeg'')', ba), '42501%'),
      pg_temp.w_is('registra', format(ad, ba, ruta, 'factura.pdf', 'application/pdf'), 'ok:1'),
      pg_temp.w_is('reemplaza', format(ad, ba, otra, 'foto.jpg', 'image/jpeg'), 'ok:1'),
      pg_temp.w_is('borra archivo', 'delete from storage.objects where bucket_id = ''facturas''', 'ok:0'),
      pg_temp.w_is('borra registro', 'delete from public.vendor_bill_documents', '42501%')];
    if (select count(*) from public.vendor_bill_documents where client_id = 'test_ra') <> 2 then f := f || 'se perdió la anterior'::text; end if;
    if (select path from public.vendor_bill_documents where bill_id = ba and replaced_at is null) <> otra then f := f || 'vigente equivocada'::text; end if;

    foreach rol in array array['accountant','kitchen_lead','floor_lead','staff','otro restaurante'] loop
      if rol = 'otro restaurante' then perform pg_temp.w_as(b, 'owner', 'test_rb'); else perform pg_temp.w_as(b, rol, 'test_ra'); end if;
      if (select count(*) from public.vendor_bill_documents where client_id = 'test_ra') <> 2 * (rol = 'accountant')::integer
        or (select count(*) from storage.objects where name in (ruta, otra)) <> 2 * (rol = 'accountant')::integer then f := f || ('lectura ' || rol); end if;
      f := f || array[pg_temp.w_is(rol || ' sube', format(up, 'facturas', 'test_ra/' || ba || '/' || gen_random_uuid() || '.jpg'), '42501%'),
        pg_temp.w_is(rol || ' registra', format(ad, ba, ruta, 'x', 'application/pdf'), '42501%')];
    end loop;

    perform pg_temp.w_as(a, 'owner', 'test_ra');
    perform public.void_vendor_bill(ba, 'prueba');
    f := f || pg_temp.w_is('sube a factura anulada', format(up, 'facturas', 'test_ra/' || ba || '/' || gen_random_uuid() || '.jpg'), '42501%');
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  f := array_remove(f, null);
  return json_build_object('ok', cardinality(f) = 0, 'failures', to_json(f));
end $$;

select pg_temp.run_doc_simulation() as result;
