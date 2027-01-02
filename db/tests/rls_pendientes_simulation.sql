-- Simulación de la 033 con reversa.
begin;
do $$
declare v_c text; v_owner uuid; v_id uuid; r jsonb; v_role text;
begin
  select client_id, id into v_c, v_owner from public.profiles where role = 'owner' limit 1;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  r := public.pending_tasks(v_c);
  if jsonb_typeof(r->'tasks') <> 'array' or r->>'today' is null then raise exception 'F1'; end if;
  if exists (select 1 from jsonb_array_elements(r->'tasks') x where x->>'key' like 'payroll%' and jsonb_typeof(x->'crc') <> 'null') then raise exception 'F2'; end if;
  begin perform public.pending_tasks('otro-restaurante'); raise exception 'F3'; exception when insufficient_privilege then null; end;
  foreach v_role in array array['kitchen_lead','floor_lead'] loop
    execute 'reset role';
    select id into v_id from public.profiles where role = v_role and client_id = v_c limit 1;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', v_id, 'role', 'authenticated')::text, true);
    begin perform public.pending_tasks(v_c); raise exception 'F4'; exception when insufficient_privilege then null; end;
  end loop;
  raise notice '033 OK';
end $$;
rollback;
