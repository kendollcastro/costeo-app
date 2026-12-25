-- ============================================================
-- SiwaFood — Simulación transaccional: mermas (migración 011)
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

create or replace function pg_temp.run_waste_simulation() returns json language plpgsql as $$
declare
  a uuid; b uuid; f text[] := '{}'; total integer := 0; r text; v uuid; v2 uuid; n numeric; t date;
  ins text := $q$insert into public.waste_entries (client_id, day, area, kind, invu_id, quantity, reason, notes)
                 values (%L, %L, %L, 'ingredient', 1, 500, %L, %L)$q$;
begin
  begin
    select id into a from public.profiles order by created_at, id limit 1;
    select id into b from public.profiles where id <> a order by created_at, id limit 1;
    if b is null then raise exception 'Hacen falta dos perfiles'; end if;
    t := (now() at time zone 'America/Costa_Rica')::date;
    insert into public.clients (id, name) values ('test_wa','Test A'), ('test_wb','Test B');
    perform public.replace_invu_catalog('test_wa',
      '[{"kind":"ingredient","invu_id":1,"code":"X1","name":"Pescado","unit":"g","unit_cost":10},
        {"kind":"menu_item","invu_id":1,"code":"P1","name":"Plato","unit":"u","unit_cost":4000}]');
    perform public.replace_invu_catalog('test_wb',
      '[{"kind":"ingredient","invu_id":1,"code":"X1","name":"Otro","unit":"g","unit_cost":99}]');

    -- Cocina
    perform pg_temp.w_as(a, 'kitchen_lead', 'test_wa');
    r := pg_temp.w_try(format(ins, 'test_wa', t, 'Cocina', 'vencido', ''));
    total := total + 1; if r <> 'ok:1' then f := f || ('cocina registra: ' || r); end if;
    select id, cost into v, n from public.waste_entries where client_id = 'test_wa';
    total := total + 1; if n is distinct from 5000 then f := f || ('costo del servidor: ' || coalesce(n::text,'nulo')); end if;
    r := pg_temp.w_try(format(ins, 'test_wa', t, 'Bar', 'vencido', ''));
    total := total + 1; if r not like '42501%' then f := f || ('cocina registra en bar: ' || r); end if;
    r := pg_temp.w_try(format(ins, 'test_wb', t, 'Cocina', 'vencido', ''));
    total := total + 1; if r not like '42501%' then f := f || ('cocina registra en otro restaurante: ' || r); end if;
    r := pg_temp.w_try(format(ins, 'test_wa', t + 1, 'Cocina', 'vencido', ''));
    total := total + 1; if r not like '%WASTE_DAY_RANGE' then f := f || ('acepta fecha futura: ' || r); end if;
    r := pg_temp.w_try(format(ins, 'test_wa', t - 8, 'Cocina', 'vencido', ''));
    total := total + 1; if r not like '%WASTE_DAY_RANGE' then f := f || ('acepta fecha vieja: ' || r); end if;
    r := pg_temp.w_try(format(ins, 'test_wa', t, 'Cocina', 'otro', ''));
    total := total + 1; if r not like '%WASTE_NOTE_REQUIRED' then f := f || ('otro sin nota: ' || r); end if;
    r := pg_temp.w_try($q$update public.waste_entries set cost = 1$q$);
    total := total + 1; if r not like '42501%' then f := f || ('cambia el costo: ' || r); end if;
    r := pg_temp.w_try($q$update public.waste_entries set status = 'aprobada'$q$);
    total := total + 1; if r not like '42501%' then f := f || ('se cambia el estado: ' || r); end if;
    r := pg_temp.w_try($q$insert into public.waste_entries (client_id, day, area, kind, invu_id, quantity, reason, unit_cost)
      values ('test_wa', current_date, 'Cocina', 'ingredient', 1, 1, 'vencido', 0)$q$);
    total := total + 1; if r not like '42501%' then f := f || ('escribe unit_cost: ' || r); end if;
    r := pg_temp.w_try('update public.waste_entries set quantity = 200');
    select cost into n from public.waste_entries where id = v;
    total := total + 1; if r <> 'ok:1' or n is distinct from 2000 then f := f || ('corrige la cantidad: ' || r); end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], true)', v));
    total := total + 1; if r not like '42501%' then f := f || ('cocina aprueba: ' || r); end if;
    r := pg_temp.w_try('update public.invu_catalog set unit_cost = 0');
    total := total + 1; if r not like '42501%' then f := f || ('cambia el catálogo: ' || r); end if;
    r := pg_temp.w_try($q$select public.replace_invu_catalog('test_wa', '[]')$q$);
    total := total + 1; if r not like '42501%' then f := f || ('reemplaza el catálogo: ' || r); end if;

    -- Salón/bar no ve cocina; colaborador y contadora no ven nada
    perform pg_temp.w_as(b, 'floor_lead', 'test_wa');
    total := total + 1; if (select count(*) from public.waste_entries) <> 0 then f := f || 'bar ve cocina'::text; end if;
    perform pg_temp.w_as(b, 'staff', 'test_wa');
    total := total + 1; if (select count(*) from public.waste_entries) + (select count(*) from public.invu_catalog) <> 0 then f := f || 'staff ve mermas'::text; end if;
    perform pg_temp.w_as(b, 'accountant', 'test_wa');
    total := total + 1; if (select count(*) from public.waste_entries) <> 0 then f := f || 'contadora ve mermas'::text; end if;

    -- Dueña de otro restaurante
    perform pg_temp.w_as(b, 'owner', 'test_wb');
    total := total + 1; if (select count(*) from public.waste_entries) <> 0 then f := f || 'otra dueña ve mermas'::text; end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], true)', v));
    total := total + 1; if r not like '%WASTE_FORBIDDEN' then f := f || ('otra dueña aprueba: ' || r); end if;

    -- Dueña: rechaza solo con nota, no aprueba lo propio, aprueba lo ajeno
    perform pg_temp.w_as(b, 'owner', 'test_wa');
    r := pg_temp.w_try(format(ins, 'test_wa', t, 'Bar', 'caida_rotura', ''));
    select id into v2 from public.waste_entries where area = 'Bar';
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], true)', v2));
    total := total + 1; if r not like '%WASTE_OWN_ENTRY' then f := f || ('aprueba lo propio: ' || r); end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L,%L]::uuid[], true)', v, v2));
    total := total + 1; if r not like '%WASTE_OWN_ENTRY' or (select status from public.waste_entries where id = v) <> 'registrada'
      then f := f || ('aprobación a medias: ' || r); end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], false)', v));
    total := total + 1; if r not like '%WASTE_NOTE_REQUIRED' then f := f || ('rechaza sin nota: ' || r); end if;
    r := pg_temp.w_try(format('select public.mark_waste_loaded(array[%L]::uuid[], 5)', v));
    total := total + 1; if r not like '%WASTE_FORBIDDEN' then f := f || ('dueña marca cargada: ' || r); end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], true)', v));
    total := total + 1; if (select status from public.waste_entries where id = v) <> 'aprobada' then f := f || ('dueña no puede aprobar: ' || r); end if;
    r := pg_temp.w_try(format('select public.review_waste(array[%L]::uuid[], false, ''x'')', v));
    total := total + 1; if r not like '%WASTE_ALREADY_REVIEWED' then f := f || ('revisa dos veces: ' || r); end if;

    -- Lo aprobado ya no se edita ni se borra
    perform pg_temp.w_as(a, 'kitchen_lead', 'test_wa');
    r := pg_temp.w_try('update public.waste_entries set quantity = 1');
    total := total + 1; if r <> 'ok:0' then f := f || ('edita lo aprobado: ' || r); end if;
    r := pg_temp.w_try('delete from public.waste_entries');
    total := total + 1; if r <> 'ok:0' then f := f || ('borra lo aprobado: ' || r); end if;

    -- Consultor marca cargada, solo lo aprobado
    perform pg_temp.w_as(a, 'consultant', null);
    r := pg_temp.w_try(format('select public.mark_waste_loaded(array[%L,%L]::uuid[], 5)', v, v2));
    total := total + 1; if r not like '%WASTE_NOT_APPROVED' then f := f || ('carga sin aprobar: ' || r); end if;
    r := pg_temp.w_try(format('select public.mark_waste_loaded(array[%L]::uuid[], 5)', v));
    total := total + 1; if (select status || invu_shrinkage_id from public.waste_entries where id = v) <> 'cargada5' then f := f || ('no marca cargada: ' || r); end if;

    -- Un ingrediente que ya no viene queda inactivo y el costo histórico no cambia
    reset role;
    perform public.replace_invu_catalog('test_wa', '[{"kind":"ingredient","invu_id":2,"code":"X2","name":"Nuevo","unit":"u","unit_cost":1}]');
    total := total + 1;
    if (select active from public.invu_catalog where client_id = 'test_wa' and kind = 'ingredient' and invu_id = 1)
       or (select cost from public.waste_entries where id = v) <> 2000 then f := f || 'el catálogo cambia el historial'::text; end if;
    raise exception 'W_ROLLBACK';
  exception when others then
    reset role;
    if sqlerrm <> 'W_ROLLBACK' then raise; end if;
  end;
  return json_build_object('ok', cardinality(f) = 0, 'checks', total, 'failures', to_json(f));
end $$;

select pg_temp.run_waste_simulation() as result;
