-- Simulación de la 032 con reversa.
begin;
do $$
declare v_c text; v_owner uuid; v_lead uuid; r record; n int;
begin
  select client_id, id into v_c, v_owner from public.profiles where role = 'owner' limit 1;
  select id into v_lead from public.profiles where role = 'kitchen_lead' and client_id = v_c limit 1;
  perform public.replace_invu_orders(v_c, '2026-01-05', '2026-01-05', '[
    {"order_id":"T1","kind":"closed","day":"2026-01-05","closed_time":"20:00","table_name":"Mesa 1","waiter":"Ana","total":1130,"net":1000,"payments":[{"name":"Tarjeta Colones","amount":1730}]},
    {"order_id":"T2","kind":"closed","day":"2026-01-05","closed_time":"21:00","table_name":"Mesa 2","waiter":"Ana","total":1130,"net":1000,"payments":[{"name":"Efectivo","amount":1230}]},
    {"order_id":"T3","kind":"closed","day":"2026-01-05","closed_time":"22:00","table_name":"Mesa 3","waiter":"Ana","total":1130,"net":1000,"payments":[{"name":"Efectivo","amount":1000},{"name":"Tarjeta Colones","amount":330}]},
    {"order_id":"T4","kind":"closed","day":"2026-01-05","closed_time":"22:30","table_name":"Mesa 4","waiter":"Ana","total":1130,"net":1000,"payments":[{"name":"Efectivo","amount":1130}]}]');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  select count(*) into n from public.cash_day_tips(v_c, '2026-01-05') where order_id is not null;
  if n <> 2 then raise exception 'F1 %', n; end if;
  select * into r from public.cash_day_tips(v_c, '2026-01-05') where order_id = 'T1';
  if r.amount <> 500 or r.bucket <> 'card_crc' then raise exception 'F2'; end if;
  select * into r from public.cash_day_tips(v_c, '2026-01-05') where order_id = 'T3';
  if r.amount <> 100 or r.bucket <> 'mixed' then raise exception 'F3'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_lead, 'role', 'authenticated')::text, true);
  begin perform public.cash_day_tips(v_c, '2026-01-05'); raise exception 'F4'; exception when insufficient_privilege then null; end;
  raise notice '032 OK';
end $$;
rollback;
