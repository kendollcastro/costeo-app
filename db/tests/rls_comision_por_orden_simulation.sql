-- Simulación de la 035 con reversa.
begin;
do $$
declare v_c text; u record; r record; n int;
begin
  select client_id into v_c from public.profiles where role = 'owner' limit 1;
  insert into public.invu_orders (client_id, order_id, num_cita, kind, day, closed_time, table_name, total, net)
    values (v_c, '99001', 'a-99001', 'closed', '2026-11-03', '20:00', 'Mesa 3', 1130, 1000), (v_c, '99002', 'b-99002', 'credit', '2026-11-03', '20:10', 'Mesa 3', 113, -100);
  for u in select distinct on (role) id, role from public.profiles loop
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    begin
      select * into r from public.find_commission_order(v_c, '99001');
      if u.role not in ('consultant','owner','manager','floor_lead') then raise exception 'F1 %', u.role; end if;
      if r.day is distinct from '2026-11-03'::date or r.base <> 1000 or r.order_id <> '99001' then raise exception 'F2 %', r; end if;
      select count(*) into n from public.find_commission_order(v_c, '99002'); if n <> 0 then raise exception 'F3 nota de crédito'; end if;
      select count(*) into n from public.find_commission_order(v_c, '9900'); if n <> 0 then raise exception 'F4 parcial'; end if;
      begin perform * from public.find_commission_order('otro_restaurante', '99001'); if u.role <> 'consultant' then raise exception 'F5 %', u.role; end if;
      exception when insufficient_privilege then null; end;
    exception when insufficient_privilege then
      if u.role in ('consultant','owner','manager','floor_lead') then raise exception 'F6 %', u.role; end if;
    end;
    execute 'reset role';
  end loop;
  if has_function_privilege('anon', 'public.find_commission_order(text,text)', 'execute') then raise exception 'F7'; end if;
  raise notice '035 OK';
end $$;
rollback;
