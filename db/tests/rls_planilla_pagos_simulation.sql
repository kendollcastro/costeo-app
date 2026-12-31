-- Simulación de la 030 con reversa. Necesita un restaurante con dueña, consultor, jefa de cocina y personal.
begin;
do $$
declare v_c text; v_owner uuid; v_cons uuid; v_lead uuid; v_emp uuid[]; v_p uuid; v_l uuid[]; v_path text; v_r uuid; n int;
begin
  select client_id, id into v_c, v_owner from public.profiles where role = 'owner' limit 1;
  select id into v_cons from public.profiles where role = 'consultant' limit 1;
  select id into v_lead from public.profiles where role = 'kitchen_lead' and client_id = v_c limit 1;
  delete from public.payroll_approval_delegates where client_id = v_c;
  select array_agg(id) into v_emp from (select id from public.employees where client_id = v_c limit 2) e;
  insert into public.payroll_periods (client_id, start_date, end_date, pay_date) values (v_c, '2031-01-01', '2031-01-15', '2031-01-15') returning id into v_p;
  with x as (insert into public.payroll_lines (client_id, period_id, employee_id, gross, net) select v_c, v_p, e, 100000, 100000 from unnest(v_emp) e returning id)
    select array_agg(id) into v_l from x;
  execute 'set local role authenticated';

  -- 1. El consultor no aprueba sin delegación; con ella sí, y queda a su nombre.
  perform set_config('request.jwt.claims', json_build_object('sub', v_cons, 'role', 'authenticated')::text, true);
  if public.can_approve_payroll(v_c) then raise exception 'F1'; end if;
  begin perform public.approve_payroll_period(v_p); raise exception 'F2'; exception when others then if sqlerrm = 'F2' then raise; end if; end;
  begin insert into public.payroll_approval_delegates (client_id, user_id) values (v_c, v_cons); raise exception 'F3'; exception when insufficient_privilege then null; end;
  execute 'reset role';
  insert into public.payroll_approval_delegates (client_id, user_id, note) values (v_c, v_cons, 'prueba');
  execute 'set local role authenticated';
  -- 2. Nadie se la quita salvo la dueña.
  delete from public.payroll_approval_delegates where user_id = v_cons; get diagnostics n = row_count; if n <> 0 then raise exception 'F4'; end if;
  begin perform public.register_payroll_line_payment(v_l[1], 'transfer', 1000); raise exception 'F5'; exception when others then if sqlerrm = 'F5' then raise; end if; end;
  perform public.approve_payroll_period(v_p);
  if (select approved_by from public.payroll_periods where id = v_p) <> v_cons then raise exception 'F6'; end if;

  -- 3. Pago dividido.
  begin perform public.register_payroll_line_payment(v_l[1], 'transfer', 100000); raise exception 'F7'; exception when others then if sqlerrm = 'F7' then raise; end if; end;
  begin perform public.register_payroll_line_payment(v_l[1], 'cash', 10); raise exception 'F8'; exception when others then if sqlerrm = 'F8' then raise; end if; end;
  begin update public.payroll_lines set cash_amount = 5 where id = v_l[1]; raise exception 'F9'; exception when others then if sqlerrm = 'F9' then raise; end if; end;
  v_path := v_c || '/' || v_l[1] || '/' || gen_random_uuid() || '.pdf';
  begin insert into storage.objects (bucket_id, name) values ('comprobantes-planilla', v_path); raise exception 'F10'; exception when insufficient_privilege then null; end;
  perform public.register_payroll_line_payment(v_l[1], 'transfer', 60000);
  if (select cash_amount from public.payroll_lines where id = v_l[1]) <> 60000 then raise exception 'F11'; end if;
  begin update public.payroll_lines set cash_amount = 1 where id = v_l[1]; raise exception 'F12'; exception when others then if sqlerrm = 'F12' then raise; end if; end;
  perform public.register_payroll_line_payment(v_l[2], 'cash');
  if (select status from public.payroll_periods where id = v_p) <> 'paid' then raise exception 'F13'; end if;

  -- 4. Comprobantes, también con la planilla ya pagada.
  begin perform public.add_payroll_receipt(v_l[1], v_path, 'x.pdf', 'application/pdf'); raise exception 'F14'; exception when others then if sqlerrm = 'F14' then raise; end if; end;
  insert into storage.objects (bucket_id, name) values ('comprobantes-planilla', v_path);
  v_r := public.add_payroll_receipt(v_l[1], v_path, 'x.pdf', 'application/pdf');
  if (select count(*) from public.payroll_line_receipts) < 1 then raise exception 'F15'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_lead, 'role', 'authenticated')::text, true);
  if (select count(*) from public.payroll_line_receipts) <> 0 or (select count(*) from storage.objects where bucket_id = 'comprobantes-planilla') <> 0 then raise exception 'F16'; end if;
  begin perform public.remove_payroll_receipt(v_r, 'x'); raise exception 'F17'; exception when insufficient_privilege then null; end;
  if public.can_approve_payroll(v_c) then raise exception 'F18'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  if not public.can_approve_payroll(v_c) then raise exception 'F19'; end if;
  begin perform public.remove_payroll_receipt(v_r, ' '); raise exception 'F20'; exception when others then if sqlerrm = 'F20' then raise; end if; end;
  perform public.remove_payroll_receipt(v_r, 'repetido');
  delete from public.payroll_approval_delegates where user_id = v_cons; get diagnostics n = row_count; if n <> 1 then raise exception 'F21'; end if;
  raise notice '030 OK';
end $$;
rollback;
