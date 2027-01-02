-- Simulación de la 034 con reversa.
begin;
do $$
declare v_c text; v_owner uuid; v_cons uuid; r jsonb;
begin
  select client_id, id into v_c, v_owner from public.profiles where role = 'owner' limit 1;
  select id into v_cons from public.profiles where role = 'consultant' limit 1;
  delete from public.backup_runs;
  r := public.backup_dump();
  if (r->'counts'->>'profiles')::int <> (select count(*) from public.profiles) then raise exception 'F1'; end if;
  if (select count(*) from jsonb_object_keys(r->'tables')) <> (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r') then raise exception 'F2'; end if;
  if r::text like '%encrypted_password%' then raise exception 'F3'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_cons, 'role', 'authenticated')::text, true);
  if not exists (select 1 from jsonb_array_elements(public.pending_tasks(v_c)->'tasks') x where x->>'key' = 'backup_stale') then raise exception 'F4'; end if;
  perform public.backup_status();
  begin perform public.backup_dump(); raise exception 'F5'; exception when insufficient_privilege then null; end;
  begin perform public.backup_mark('{}'); raise exception 'F6'; exception when insufficient_privilege then null; end;
  begin perform count(*) from public.backup_runs; raise exception 'F7'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  if exists (select 1 from jsonb_array_elements(public.pending_tasks(v_c)->'tasks') x where x->>'key' = 'backup_stale') then raise exception 'F8'; end if;
  begin perform public.backup_status(); raise exception 'F9'; exception when insufficient_privilege then null; end;
  execute 'reset role';
  perform public.backup_mark(jsonb_build_object('made_at', now(), 'tables', 78, 'rows', 10, 'bytes', 5, 'files', 1));
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_cons, 'role', 'authenticated')::text, true);
  if exists (select 1 from jsonb_array_elements(public.pending_tasks(v_c)->'tasks') x where x->>'key' = 'backup_stale') then raise exception 'F10'; end if;
  raise notice '034 OK';
end $$;
rollback;
