-- ============================================================
-- SiwaFood — Simulación transaccional de RLS: planilla
--
-- Prueba, sin usuarios reales, tablas, RLS, triggers y RPCs de:
--   payroll_config, payroll_periods, payroll_lines,
--   personal_accounts, advances, aguinaldo_runs, aguinaldo_lines,
--   settlements.
--
-- Crea datos ficticios en clientes temporales test_pa / test_pb,
-- cambia el primer profile de rol/client_id, ejecuta como
-- `authenticated` y hace ROLLBACK total.
--
-- Resultado esperado: {"ok": true, "failures": [], "checks": {...}}
-- Seguro de re-ejecutar: no deja datos ni cambios en profiles.
-- ============================================================

create or replace function pg_temp.try_sql(p_sql text) returns jsonb
language plpgsql
as $$
declare
  v_count integer := 0;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'count', v_count);
exception when others then
  return jsonb_build_object(
    'ok', false,
    'count', 0,
    'sqlstate', sqlstate,
    'message', sqlerrm
  );
end $$;

create or replace function pg_temp.run_planilla_rls_simulation() returns json
language plpgsql
as $$
declare
  v_profile uuid;
  v_role text;
  v_c integer;
  v_exp integer;
  v_failures text[] := array[]::text[];
  v_checks jsonb := '{}'::jsonb;
  v_res jsonb;
  v_roles text[] := array[
    'owner','manager','kitchen_lead','floor_lead','staff','accountant','consultant'
  ];

  v_e_a1 uuid;
  v_e_a2 uuid;
  v_e_b1 uuid;

  v_draft_a uuid;
  v_review_a uuid;
  v_draft_b uuid;

  v_line_a1 uuid;
  v_line_a2 uuid;
  v_line_review_a2 uuid;
  v_line_b uuid;

  v_acc_a1 uuid;
  v_acc_a2 uuid;
  v_acc_a1_extra uuid;
  v_acc_a1_gerencia uuid;
  v_acc_b1 uuid;

  v_adv_a1 uuid;
  v_adv_a2 uuid;
  v_adv_b1 uuid;

  v_run_a uuid;
  v_run_b uuid;
  v_ag_a1 uuid;
  v_ag_a2 uuid;
  v_ag_b1 uuid;

  v_set_a1 uuid;
  v_set_a2 uuid;
  v_set_b1 uuid;

  v_tmp_period uuid;
  v_tmp_run uuid;
  v_tmp_set uuid;
  v_tmp_id uuid;

  v_status text;
  v_text text;
  v_approved_by uuid;
  v_approved_at timestamptz;
  v_paid_at timestamptz;
  v_estado text;
  v_line_id uuid;

  v_key text;
  v_val jsonb;
begin
  begin
    select id into v_profile
    from public.profiles
    order by created_at
    limit 1;

    if v_profile is null then
      raise exception 'No hay ningún profile para usar en la simulación';
    end if;

    -- ---------- 1. Datos ficticios de prueba ----------
    insert into public.clients (id, name, location, currency, language, pos_provider, modules, timezone)
    values
      ('test_pa', 'Test Planilla A', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica'),
      ('test_pb', 'Test Planilla B', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica');

    insert into public.payroll_config (client_id, valid_from)
    values
      ('test_pa', '2026-01-01'),
      ('test_pb', '2026-01-01');

    insert into public.employees (client_id, user_id, full_name, area, receives_service_charge)
    values ('test_pa', v_profile, 'Ficticio Planilla A1', 'Salón', false)
    returning id into v_e_a1;

    insert into public.employees (client_id, full_name, area, receives_service_charge)
    values ('test_pa', 'Ficticio Planilla A2', 'Cocina', false)
    returning id into v_e_a2;

    insert into public.employees (client_id, full_name, area, receives_service_charge)
    values ('test_pb', 'Ficticio Planilla B1', 'Cocina', false)
    returning id into v_e_b1;

    -- Cuentas personales: 4 en A (2 ligadas a planilla, 1 extra pendiente,
    -- 1 gerencia) y 1 en B con el mismo external_id que una de A.
    insert into public.personal_accounts
      (client_id, employee_id, fecha, descripcion, monto, estado, source, external_id)
    values ('test_pa', v_e_a1, '2030-01-02', 'Consumo A1', 30000, 'pendiente', 'invu', 'invu:ord-1')
    returning id into v_acc_a1;

    insert into public.personal_accounts
      (client_id, employee_id, fecha, descripcion, monto, estado, source, external_id)
    values ('test_pa', v_e_a2, '2030-01-02', 'Consumo A2', 40000, 'pendiente', 'manual', null)
    returning id into v_acc_a2;

    insert into public.personal_accounts
      (client_id, employee_id, fecha, descripcion, monto, estado, source, external_id)
    values ('test_pa', v_e_a1, '2030-01-03', 'Consumo extra A1', 5000, 'pendiente', 'manual', null)
    returning id into v_acc_a1_extra;

    insert into public.personal_accounts
      (client_id, employee_id, fecha, descripcion, monto, estado, source, external_id)
    values ('test_pa', v_e_a1, '2030-01-04', 'Consumo gerencia A1', 7000, 'gerencia', 'manual', null)
    returning id into v_acc_a1_gerencia;

    insert into public.personal_accounts
      (client_id, employee_id, fecha, descripcion, monto, estado, source, external_id)
    values ('test_pb', v_e_b1, '2030-01-02', 'Consumo B1', 10000, 'pendiente', 'invu', 'invu:ord-1')
    returning id into v_acc_b1;

    -- Vales: 2 en A (uno por empleado) y 1 en B.
    insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
    values ('test_pa', v_e_a1, '2030-01-05', 'Vale A1', 20000)
    returning id into v_adv_a1;

    insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
    values ('test_pa', v_e_a2, '2030-01-05', 'Vale A2', 30000)
    returning id into v_adv_a2;

    insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
    values ('test_pb', v_e_b1, '2030-01-05', 'Vale B1', 10000)
    returning id into v_adv_b1;

    -- Periodos: A borrador (con 2 líneas), A revisión (1 línea), B borrador (1 línea).
    insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
    values ('test_pa', '2030-01-01', '2030-01-15', '2030-01-15')
    returning id into v_draft_a;

    insert into public.payroll_periods (client_id, start_date, end_date, pay_date, status)
    values ('test_pa', '2030-01-16', '2030-01-31', '2030-01-31', 'review')
    returning id into v_review_a;

    insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
    values ('test_pb', '2030-01-01', '2030-01-15', '2030-01-15')
    returning id into v_draft_b;

    insert into public.payroll_lines
      (client_id, period_id, employee_id, regular_pay, gross, ccss, meal,
       personal_accounts, advances, net, personal_account_ids, advance_ids, employee_name)
    values
      ('test_pa', v_draft_a, v_e_a1, 120000, 120000, 12000, 5000,
       30000, 20000, 53000, array[v_acc_a1], array[v_adv_a1], 'Ficticio A1')
    returning id into v_line_a1;

    insert into public.payroll_lines
      (client_id, period_id, employee_id, regular_pay, gross, ccss, meal,
       personal_accounts, advances, net, personal_account_ids, advance_ids, employee_name)
    values
      ('test_pa', v_draft_a, v_e_a2, 240000, 240000, 24000, 5000,
       40000, 30000, 141000, array[v_acc_a2], array[v_adv_a2], 'Ficticio A2')
    returning id into v_line_a2;

    insert into public.payroll_lines
      (client_id, period_id, employee_id, regular_pay, gross, ccss, meal,
       personal_accounts, advances, net, personal_account_ids, advance_ids, employee_name)
    values
      ('test_pa', v_review_a, v_e_a2, 70000, 70000, 7000, 5000,
       0, 0, 58000, '{}'::uuid[], '{}'::uuid[], 'Ficticio A2')
    returning id into v_line_review_a2;

    insert into public.payroll_lines
      (client_id, period_id, employee_id, regular_pay, gross, ccss, meal,
       personal_accounts, advances, net, personal_account_ids, advance_ids, employee_name)
    values
      ('test_pb', v_draft_b, v_e_b1, 50000, 50000, 5000, 0,
       0, 0, 45000, '{}'::uuid[], '{}'::uuid[], 'Ficticio B1')
    returning id into v_line_b;

    -- Aguinaldo: corrida A con 2 líneas, corrida B con 1 línea.
    insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
    values ('test_pa', 2030, '2029-12-01', '2030-11-30')
    returning id into v_run_a;

    insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
    values ('test_pb', 2030, '2029-12-01', '2030-11-30')
    returning id into v_run_b;

    insert into public.aguinaldo_lines
      (client_id, run_id, employee_id, gross_total, amount, detail, employee_name)
    values
      ('test_pa', v_run_a, v_e_a1, 600000, 50000, '[]'::jsonb, 'Ficticio A1')
    returning id into v_ag_a1;

    insert into public.aguinaldo_lines
      (client_id, run_id, employee_id, gross_total, amount, detail, employee_name)
    values
      ('test_pa', v_run_a, v_e_a2, 720000, 60000, '[]'::jsonb, 'Ficticio A2')
    returning id into v_ag_a2;

    insert into public.aguinaldo_lines
      (client_id, run_id, employee_id, gross_total, amount, detail, employee_name)
    values
      ('test_pb', v_run_b, v_e_b1, 480000, 40000, '[]'::jsonb, 'Ficticio B1')
    returning id into v_ag_b1;

    -- Liquidaciones: 2 en A y 1 en B, todas borrador.
    insert into public.settlements
      (client_id, employee_id, termination_date, reason, monthly_salary, gross, net)
    values ('test_pa', v_e_a1, '2030-02-01', 'renuncia', 300000, 150000, 150000)
    returning id into v_set_a1;

    insert into public.settlements
      (client_id, employee_id, termination_date, reason, monthly_salary, gross, net)
    values ('test_pa', v_e_a2, '2030-02-01', 'renuncia', 250000, 90000, 90000)
    returning id into v_set_a2;

    insert into public.settlements
      (client_id, employee_id, termination_date, reason, monthly_salary, gross, net)
    values ('test_pb', v_e_b1, '2030-02-01', 'renuncia', 200000, 80000, 80000)
    returning id into v_set_b1;

    -- ---------- 2. Matriz SELECT antes de aprobar ----------
    foreach v_role in array v_roles loop
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      update public.profiles set role = v_role, client_id = 'test_pa' where id = v_profile;
      perform set_config('request.jwt.claim.sub', v_profile::text, true);
      execute 'set local role authenticated';

      select count(*) into v_c from public.payroll_config where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 2
        when 'owner' then 1
        when 'manager' then 1
        when 'floor_lead' then 1
        when 'accountant' then 1
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_config', v_role), v_c = v_exp);

      select count(*) into v_c from public.payroll_periods where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'accountant' then 2
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_periods', v_role), v_c = v_exp);

      select count(*) into v_c from public.payroll_lines where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 4
        when 'owner' then 3
        when 'manager' then 3
        when 'accountant' then 3
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_lines', v_role), v_c = v_exp);

      select count(*) into v_c from public.personal_accounts where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 5
        when 'owner' then 4
        when 'manager' then 4
        when 'floor_lead' then 4
        when 'accountant' then 4
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_accounts', v_role), v_c = v_exp);

      select count(*) into v_c from public.advances where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'floor_lead' then 2
        when 'accountant' then 2
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_advances', v_role), v_c = v_exp);

      select count(*) into v_c from public.aguinaldo_runs where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 2
        when 'owner' then 1
        when 'manager' then 1
        when 'accountant' then 1
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_aguinaldo_runs', v_role), v_c = v_exp);

      select count(*) into v_c from public.aguinaldo_lines where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'accountant' then 2
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_aguinaldo_lines', v_role), v_c = v_exp);

      select count(*) into v_c from public.settlements where client_id in ('test_pa', 'test_pb');
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'accountant' then 2
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_settlements', v_role), v_c = v_exp);
    end loop;

    -- ---------- 3. Escrituras antes de aprobar ----------
    -- 3.1 staff: sin lecturas admin ni escrituras; no aprueba ni paga.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-03-01', '2030-03-15', '2030-03-15')$q$);
    v_checks := v_checks || jsonb_build_object('staff_insert_period_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_periods set status = 'approved' where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_period_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines (client_id, period_id, employee_id, net)
         values ('test_pa', %L, %L, 1)$q$, v_review_a, v_e_a1));
    v_checks := v_checks || jsonb_build_object('staff_insert_line_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'x', 1)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('staff_insert_account_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'x', 1)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('staff_insert_advance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
         values ('test_pa', 2031, '2030-12-01', '2031-11-30')$q$);
    v_checks := v_checks || jsonb_build_object('staff_insert_aguinaldo_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements (client_id, employee_id, termination_date)
         values ('test_pa', %L, '2030-03-01')$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('staff_insert_settlement_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('staff_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('staff_payroll_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('staff_aguinaldo_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('staff_settlement_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a1))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_lines set net = 1 where id = %L$q$, v_line_a1));
    v_checks := v_checks || jsonb_build_object('staff_update_line_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_delete_accounts_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    -- 3.2 kitchen_lead: mismas restricciones que staff.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'kitchen_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'x', 1)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('kitchen_insert_account_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('kitchen_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('kitchen_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.settlements set net = net where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('kitchen_update_settlements_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    -- 3.3 floor_lead: gestiona cuentas/vales de su cliente; no planilla.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.payroll_config where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('floor_config_select_1', v_c = 1);

    select count(*) into v_c from public.payroll_periods where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('floor_periods_select_0', v_c = 0);

    select count(*) into v_c from public.payroll_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('floor_lines_select_0', v_c = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-03', 'Floor test', 1000)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('floor_insert_account_own', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.personal_accounts set descripcion = 'Floor test editada'
         where client_id = 'test_pa' and descripcion = 'Floor test'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_account_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts
         where client_id = 'test_pa' and descripcion = 'Floor test editada'$q$);
    v_checks := v_checks || jsonb_build_object('floor_delete_account_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-03', 'x', 1)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('floor_insert_account_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-03', 'Floor vale', 1000)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('floor_insert_advance_own', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.advances set monto = 1500
         where client_id = 'test_pa' and descripcion = 'Floor vale'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_advance_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$delete from public.advances
         where client_id = 'test_pa' and descripcion = 'Floor vale'$q$);
    v_checks := v_checks || jsonb_build_object('floor_delete_advance_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-03', 'x', 1)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('floor_insert_advance_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-03-01', '2030-03-15', '2030-03-15')$q$);
    v_checks := v_checks || jsonb_build_object('floor_insert_period_denied', not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('floor_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('floor_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements (client_id, employee_id, termination_date)
         values ('test_pa', %L, '2030-03-01')$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('floor_insert_settlement_denied',
      not (v_res->>'ok')::boolean);

    -- 3.4 accountant: solo lectura.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_config (client_id, valid_from) values ('test_pa', '2028-01-01')$q$);
    v_checks := v_checks || jsonb_build_object('accountant_insert_config_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.payroll_config where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_delete_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-03-01', '2030-03-15', '2030-03-15')$q$);
    v_checks := v_checks || jsonb_build_object('accountant_insert_period_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_periods set pay_date = pay_date where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_period_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines (client_id, period_id, employee_id, net)
         values ('test_pa', %L, %L, 1)$q$, v_review_a, v_e_a1));
    v_checks := v_checks || jsonb_build_object('accountant_insert_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'x', 1)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('accountant_insert_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.personal_accounts set descripcion = descripcion where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_accounts_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_delete_accounts_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'x', 1)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('accountant_insert_advance_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.advances set descripcion = descripcion where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_advances_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
         values ('test_pa', 2031, '2030-12-01', '2031-11-30')$q$);
    v_checks := v_checks || jsonb_build_object('accountant_insert_aguinaldo_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.aguinaldo_runs set year = year where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_aguinaldo_none',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements (client_id, employee_id, termination_date)
         values ('test_pa', %L, '2030-03-01')$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('accountant_insert_settlement_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.settlements set net = net where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_settlements_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('accountant_approve_payroll_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_payroll_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_approve_aguinaldo_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_aguinaldo_run(%L)$q$, v_run_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_aguinaldo_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_approve_settlement_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_settlement_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a1))->>'ok'
    )::boolean);

    -- 3.5 manager: gestiona y paga; no aprueba ni crea filas ya aprobadas.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pa'$q$);
    v_checks := v_checks || jsonb_build_object('manager_update_config_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pb'$q$);
    v_checks := v_checks || jsonb_build_object('manager_update_config_other_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_config (client_id, valid_from) values ('test_pb', '2028-01-01')$q$);
    v_checks := v_checks || jsonb_build_object('manager_insert_config_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-04-01', '2030-04-15', '2030-04-15')
         returning id$q$);
    v_checks := v_checks || jsonb_build_object('manager_create_period_own', (v_res->>'ok')::boolean);

    -- Obtener el id del periodo creado por manager.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select id into v_tmp_period from public.payroll_periods
    where client_id = 'test_pa' and start_date = '2030-04-01' and end_date = '2030-04-15';
    if v_tmp_period is null then
      -- Si el insert anterior falló, crear uno para continuar las pruebas.
      insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
      values ('test_pa', '2030-04-01', '2030-04-15', '2030-04-15')
      returning id into v_tmp_period;
    end if;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date, status, approved_by, approved_at)
         values ('test_pa', '2030-05-01', '2030-05-15', '2030-05-15', 'approved', auth.uid(), now())$q$);
    v_checks := v_checks || jsonb_build_object('manager_insert_approved_period_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date, approved_at)
         values ('test_pa', '2030-06-01', '2030-06-15', '2030-06-15', now())$q$);
    v_checks := v_checks || jsonb_build_object('manager_insert_period_with_approval_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pb', '2030-03-01', '2030-03-15', '2030-03-15')$q$);
    v_checks := v_checks || jsonb_build_object('manager_insert_period_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines
           (client_id, period_id, employee_id, payment_method, paid_at, net)
         values ('test_pa', %L, %L, 'cash', now(), 1)$q$, v_tmp_period, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_insert_line_paid_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines (client_id, period_id, employee_id, signed, net)
         values ('test_pa', %L, %L, true, 1)$q$, v_tmp_period, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_insert_line_signed_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines (client_id, period_id, employee_id, net)
         values ('test_pa', %L, %L, 1000)$q$, v_tmp_period, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_insert_line_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_periods where id = %L$q$, v_tmp_period));
    v_checks := v_checks || jsonb_build_object('manager_delete_draft_period_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
         where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('manager_direct_approve_period_denied',
      not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('manager_approve_payroll_rpc_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'Manager acc', 1000)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_insert_account_own', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts
         where client_id = 'test_pa' and descripcion = 'Manager acc'$q$);
    v_checks := v_checks || jsonb_build_object('manager_delete_account_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-06', 'x', 1000)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('manager_insert_account_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'Manager adv', 1000)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_insert_advance_own', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.advances
         where client_id = 'test_pa' and descripcion = 'Manager adv'$q$);
    v_checks := v_checks || jsonb_build_object('manager_delete_advance_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-06', 'x', 1000)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('manager_insert_advance_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs (client_id, year, start_date, end_date, status, approved_by, approved_at)
         values ('test_pa', 2031, '2030-12-01', '2031-11-30', 'approved', auth.uid(), now())$q$);
    v_checks := v_checks || jsonb_build_object('manager_create_aguinaldo_approved_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
         values ('test_pa', 2031, '2030-12-01', '2031-11-30')$q$);
    v_checks := v_checks || jsonb_build_object('manager_create_aguinaldo_draft_ok',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.aguinaldo_runs
         where client_id = 'test_pa' and year = 2031 and status = 'draft'$q$);
    v_checks := v_checks || jsonb_build_object('manager_delete_aguinaldo_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs (client_id, year, start_date, end_date)
         values ('test_pb', 2031, '2030-12-01', '2031-11-30')$q$);
    v_checks := v_checks || jsonb_build_object('manager_create_aguinaldo_other_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements
           (client_id, employee_id, termination_date, status, approved_by, approved_at)
         values ('test_pa', %L, '2030-03-01', 'approved', auth.uid(), now())$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_create_settlement_approved_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements (client_id, employee_id, termination_date)
         values ('test_pa', %L, '2030-03-01')$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_create_settlement_draft_ok',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.settlements
         where client_id = 'test_pa' and employee_id = %L and termination_date = '2030-03-01'$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('manager_delete_settlement_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements (client_id, employee_id, termination_date)
         values ('test_pb', %L, '2030-03-01')$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('manager_create_settlement_other_denied',
      not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_draft_payroll_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_draft_aguinaldo_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_draft_settlement_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a1))->>'ok'
    )::boolean);

    -- 3.6 owner: no puede crear filas ya aprobadas/pagadas; única aprobación válida.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods
           (client_id, start_date, end_date, pay_date, status, approved_by, approved_at)
         values ('test_pa', '2030-07-01', '2030-07-15', '2030-07-15', 'approved', auth.uid(), now())$q$);
    v_checks := v_checks || jsonb_build_object('owner_insert_approved_period_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.aguinaldo_runs
           (client_id, year, start_date, end_date, status, approved_by, approved_at)
         values ('test_pa', 2032, '2031-12-01', '2032-11-30', 'approved', auth.uid(), now())$q$);
    v_checks := v_checks || jsonb_build_object('owner_insert_approved_aguinaldo_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.settlements
           (client_id, employee_id, termination_date, status, approved_by, approved_at)
         values ('test_pa', %L, '2030-03-01', 'approved', auth.uid(), now())$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('owner_insert_approved_settlement_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines
           (client_id, period_id, employee_id, payment_method, paid_at)
         values ('test_pa', %L, %L, 'cash', now())$q$, v_draft_a, v_e_a1));
    v_checks := v_checks || jsonb_build_object('owner_insert_paid_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.aguinaldo_lines
           (client_id, run_id, employee_id, payment_method, paid_at, amount)
         values ('test_pa', %L, %L, 'cash', now(), 1)$q$, v_run_a, v_e_a1));
    v_checks := v_checks || jsonb_build_object('owner_insert_paid_aguinaldo_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-08-01', '2030-08-15', '2030-08-15')$q$);
    v_checks := v_checks || jsonb_build_object('owner_insert_empty_period_ok', (v_res->>'ok')::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select id into v_tmp_period from public.payroll_periods
    where client_id = 'test_pa' and start_date = '2030-08-01' and end_date = '2030-08-15';
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('owner_approve_empty_period_denied', v_tmp_period is not null and not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_tmp_period))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_periods where id = %L$q$, v_tmp_period));
    v_checks := v_checks || jsonb_build_object('owner_delete_empty_period_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pb'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_config_other_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('owner_approve_payroll_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, approved_by, approved_at into v_status, v_approved_by, v_approved_at
    from public.payroll_periods where id = v_draft_a;
    v_checks := v_checks || jsonb_build_object('owner_payroll_approved_state',
      v_status = 'approved' and v_approved_by = v_profile and v_approved_at is not null);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.personal_accounts where id = v_acc_a1;
    v_checks := v_checks || jsonb_build_object('owner_account_a1_rebajado_linked',
      v_estado = 'rebajado' and v_line_id = v_line_a1);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.personal_accounts where id = v_acc_a2;
    v_checks := v_checks || jsonb_build_object('owner_account_a2_rebajado_linked',
      v_estado = 'rebajado' and v_line_id = v_line_a2);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.personal_accounts where id = v_acc_a1_extra;
    v_checks := v_checks || jsonb_build_object('owner_account_extra_still_pending',
      v_estado = 'pendiente' and v_line_id is null);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.personal_accounts where id = v_acc_a1_gerencia;
    v_checks := v_checks || jsonb_build_object('owner_account_gerencia_untouched',
      v_estado = 'gerencia' and v_line_id is null);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.advances where id = v_adv_a1;
    v_checks := v_checks || jsonb_build_object('owner_advance_a1_rebajado_linked',
      v_estado = 'rebajado' and v_line_id = v_line_a1);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.advances where id = v_adv_a2;
    v_checks := v_checks || jsonb_build_object('owner_advance_a2_rebajado_linked',
      v_estado = 'rebajado' and v_line_id = v_line_a2);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.advances where id = v_adv_b1;
    v_checks := v_checks || jsonb_build_object('owner_advance_b_untouched',
      v_estado = 'pendiente' and v_line_id is null);

    select estado, payroll_line_id into v_estado, v_line_id
    from public.personal_accounts where id = v_acc_b1;
    v_checks := v_checks || jsonb_build_object('owner_account_b_untouched',
      v_estado = 'pendiente' and v_line_id is null);

    v_checks := v_checks || jsonb_build_object('owner_reapprove_payroll_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_approve_payroll_other_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_draft_b))->>'ok'
    )::boolean);

    -- 009: owner no puede aprobar con UPDATE directo.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
         where id = %L$q$, v_review_a));
    v_checks := v_checks || jsonb_build_object('owner_direct_approve_period_denied',
      not (v_res->>'ok')::boolean);

    -- 009: la misma cuenta personal no se rebaja/aprueba en dos planillas.
    v_res := pg_temp.try_sql(
      $q$insert into public.payroll_periods (client_id, start_date, end_date, pay_date)
         values ('test_pa', '2030-09-01', '2030-09-15', '2030-09-15')$q$);
    v_checks := v_checks || jsonb_build_object('owner_insert_duplicate_account_period_ok',
      (v_res->>'ok')::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select id into v_tmp_period from public.payroll_periods
    where client_id = 'test_pa' and start_date = '2030-09-01' and end_date = '2030-09-15';
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines
           (client_id, period_id, employee_id, regular_pay, gross, ccss, meal,
            personal_accounts, advances, net, personal_account_ids, advance_ids, employee_name)
         values ('test_pa', %L, %L, 30000, 30000, 0, 0,
                 30000, 0, 0, array[%L]::uuid[], '{}'::uuid[], 'Ficticio A1')$q$,
      v_tmp_period, v_e_a1, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('owner_insert_duplicate_account_line_ok',
      (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('owner_approve_duplicate_account_period_denied',
      v_tmp_period is not null and not (
        pg_temp.try_sql(format(
          $q$select public.approve_payroll_period(%L)$q$, v_tmp_period))->>'ok'
      )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_periods where id = %L$q$, v_tmp_period));
    v_checks := v_checks || jsonb_build_object('owner_delete_duplicate_account_period_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    -- ---------- 4. Visibilidad de staff tras aprobar ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.payroll_periods where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_periods_1', v_c = 1);

    select count(*) into v_c from public.payroll_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_lines_1_own', v_c = 1);

    select count(*) into v_c from public.payroll_lines where id = v_line_a2;
    v_checks := v_checks || jsonb_build_object('staff_after_no_a2_line', v_c = 0);

    select count(*) into v_c from public.personal_accounts where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_accounts_0', v_c = 0);

    select count(*) into v_c from public.advances where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_advances_0', v_c = 0);

    select count(*) into v_c from public.payroll_config where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_config_0', v_c = 0);

    select count(*) into v_c from public.aguinaldo_runs where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_aguinaldo_0', v_c = 0);

    select count(*) into v_c from public.settlements where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_after_settlements_0', v_c = 0);

    -- ---------- 5. Inmutabilidad de planilla aprobada ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_lines set net = 1 where id = %L$q$, v_line_a1));
    v_checks := v_checks || jsonb_build_object('owner_update_approved_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_lines set signed = true where id = %L$q$, v_line_a1));
    v_checks := v_checks || jsonb_build_object('owner_sign_line_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_lines where id = %L$q$, v_line_a1));
    v_checks := v_checks || jsonb_build_object('owner_delete_approved_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.payroll_lines (client_id, period_id, employee_id, net)
         values ('test_pa', %L, %L, 1)$q$, v_draft_a, v_e_a2));
    v_checks := v_checks || jsonb_build_object('owner_insert_approved_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods set start_date = start_date + 1 where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('owner_update_approved_period_dates_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods set status = 'draft' where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('owner_revert_approved_period_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods set status = 'paid', paid_at = now() where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('owner_mark_paid_pending_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_periods where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('owner_delete_approved_period_denied',
      not (v_res->>'ok')::boolean);

    -- Staff, accountant y floor_lead no pueden registrar pagos de planilla.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('staff_pay_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('accountant_pay_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('floor_pay_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    -- Manager paga por persona; al pagar todas las líneas el periodo pasa a paid.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_pay_line1_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select payment_method, paid_at into v_text, v_paid_at
    from public.payroll_lines where id = v_line_a1;
    select status into v_status from public.payroll_periods where id = v_draft_a;
    v_checks := v_checks || jsonb_build_object('manager_line1_paid_state',
      v_text = 'cash' and v_paid_at is not null and v_status = 'approved');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_repay_line1_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_invalid_method_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'bitcoin')$q$, v_line_a2))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_line2_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'transfer')$q$, v_line_a2))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, paid_at into v_status, v_paid_at
    from public.payroll_periods where id = v_draft_a;
    v_checks := v_checks || jsonb_build_object('manager_period_auto_paid',
      v_status = 'paid' and v_paid_at is not null);
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_repay_line2_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'cash')$q$, v_line_a2))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_lines set net = 1 where id = %L$q$, v_line_a1));
    v_checks := v_checks || jsonb_build_object('manager_update_paid_line_amount_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods set status = 'draft' where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('manager_revert_paid_period_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.payroll_periods where id = %L$q$, v_draft_a));
    v_checks := v_checks || jsonb_build_object('manager_delete_paid_period_denied',
      not (v_res->>'ok')::boolean);

    -- ---------- 6. Cuentas personales y vales rebajados quedan bloqueados ----------
    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set monto = 1 where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_update_rebajado_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set estado = 'pendiente' where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_revert_rebajado_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set payroll_line_id = null where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_unlink_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.personal_accounts where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_delete_rebajado_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set estado = 'pagado' where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_mark_account_pagado_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set estado = 'rebajado' where id = %L$q$, v_acc_a1));
    v_checks := v_checks || jsonb_build_object('manager_revert_pagado_account_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set descripcion = 'x' where id = %L$q$, v_acc_a2));
    v_checks := v_checks || jsonb_build_object('manager_update_rebajado_account_desc_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.personal_accounts set descripcion = 'Consumo extra editado' where id = %L$q$, v_acc_a1_extra));
    v_checks := v_checks || jsonb_build_object('manager_update_pending_account_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$update public.advances set monto = 1 where id = %L$q$, v_adv_a1));
    v_checks := v_checks || jsonb_build_object('manager_update_rebajado_advance_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.advances set estado = 'pendiente' where id = %L$q$, v_adv_a1));
    v_checks := v_checks || jsonb_build_object('manager_revert_rebajado_advance_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.advances set payroll_line_id = null where id = %L$q$, v_adv_a1));
    v_checks := v_checks || jsonb_build_object('manager_unlink_advance_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.advances where id = %L$q$, v_adv_a1));
    v_checks := v_checks || jsonb_build_object('manager_delete_rebajado_advance_denied',
      not (v_res->>'ok')::boolean);

    -- ---------- 7. Aguinaldo: aprobación, inmutabilidad, pago por persona ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('owner_approve_aguinaldo_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_aguinaldo_run(%L)$q$, v_run_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_reapprove_aguinaldo_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_aguinaldo_run(%L)$q$, v_run_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_approve_aguinaldo_other_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_aguinaldo_run(%L)$q$, v_run_b))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.aguinaldo_runs where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_aguinaldo_runs_1', v_c = 1);

    select count(*) into v_c from public.aguinaldo_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_aguinaldo_lines_1_own', v_c = 1);

    select count(*) into v_c from public.aguinaldo_lines where id = v_ag_a2;
    v_checks := v_checks || jsonb_build_object('staff_aguinaldo_no_a2', v_c = 0);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.aguinaldo_lines set amount = 1 where id = %L$q$, v_ag_a1));
    v_checks := v_checks || jsonb_build_object('owner_update_approved_aguinaldo_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.aguinaldo_lines where id = %L$q$, v_ag_a1));
    v_checks := v_checks || jsonb_build_object('owner_delete_approved_aguinaldo_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.aguinaldo_lines (client_id, run_id, employee_id, amount)
         values ('test_pa', %L, %L, 1)$q$, v_run_a, v_e_a2));
    v_checks := v_checks || jsonb_build_object('owner_insert_approved_aguinaldo_line_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.aguinaldo_runs set year = 2031 where id = %L$q$, v_run_a));
    v_checks := v_checks || jsonb_build_object('owner_update_approved_aguinaldo_run_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.aguinaldo_runs set status = 'draft' where id = %L$q$, v_run_a));
    v_checks := v_checks || jsonb_build_object('owner_revert_approved_aguinaldo_run_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.aguinaldo_runs where id = %L$q$, v_run_a));
    v_checks := v_checks || jsonb_build_object('owner_delete_approved_aguinaldo_run_denied',
      not (v_res->>'ok')::boolean);

    -- staff/accountant/floor_lead no registran pagos de aguinaldo.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('staff_pay_aguinaldo_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('accountant_pay_aguinaldo_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('floor_pay_aguinaldo_line_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_pay_aguinaldo_line1_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'transfer')$q$, v_ag_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status into v_status from public.aguinaldo_runs where id = v_run_a;
    v_checks := v_checks || jsonb_build_object('manager_aguinaldo_still_approved', v_status = 'approved');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_repay_aguinaldo_line1_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'transfer')$q$, v_ag_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_aguinaldo_line2_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_aguinaldo_line_payment(%L, 'cash')$q$, v_ag_a2))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, paid_at into v_status, v_paid_at
    from public.aguinaldo_runs where id = v_run_a;
    v_checks := v_checks || jsonb_build_object('manager_aguinaldo_auto_paid',
      v_status = 'paid' and v_paid_at is not null);

    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.aguinaldo_lines set signed = true where id = %L$q$, v_ag_a1));
    v_checks := v_checks || jsonb_build_object('owner_sign_aguinaldo_line_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$update public.aguinaldo_lines set amount = 1 where id = %L$q$, v_ag_a1));
    v_checks := v_checks || jsonb_build_object('owner_update_paid_aguinaldo_line_denied',
      not (v_res->>'ok')::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.aguinaldo_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_aguinaldo_paid_visible', v_c = 1);

    -- ---------- 8. Liquidaciones: aprobación, inmutabilidad y pago ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_pay_settlement_before_approval_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('owner_approve_settlement_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_reapprove_settlement_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_approve_settlement_other_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_b1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.settlements where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_settlements_own_approved_1', v_c = 1);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.settlements set net = 1 where id = %L$q$, v_set_a1));
    v_checks := v_checks || jsonb_build_object('manager_update_approved_settlement_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.settlements set employee_id = %L where id = %L$q$, v_e_a2, v_set_a1));
    v_checks := v_checks || jsonb_build_object('manager_change_settlement_employee_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.settlements where id = %L$q$, v_set_a1));
    v_checks := v_checks || jsonb_build_object('manager_delete_approved_settlement_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.settlements set status = 'draft' where id = %L$q$, v_set_a1));
    v_checks := v_checks || jsonb_build_object('manager_revert_approved_settlement_denied',
      not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('manager_settlement_invalid_method_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'bitcoin')$q$, v_set_a1))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_settlement_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'transfer')$q$, v_set_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, payment_method, paid_at into v_status, v_text, v_paid_at
    from public.settlements where id = v_set_a1;
    v_checks := v_checks || jsonb_build_object('manager_settlement_paid_state',
      v_status = 'paid' and v_text = 'transfer' and v_paid_at is not null);
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_repay_settlement_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a1))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.settlements set signed = true where id = %L$q$, v_set_a1));
    v_checks := v_checks || jsonb_build_object('owner_sign_settlement_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$update public.settlements set net = 1 where id = %L$q$, v_set_a1));
    v_checks := v_checks || jsonb_build_object('owner_update_paid_settlement_denied',
      not (v_res->>'ok')::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.settlements where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('staff_settlement_paid_visible', v_c = 1);

    -- ---------- 9. Consultant: ve y gestiona todos los clientes; no aprueba ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'consultant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    select count(*) into v_c from public.payroll_config where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_config_2', v_c = 2);

    select count(*) into v_c from public.payroll_periods where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_periods_3', v_c = 3);

    select count(*) into v_c from public.payroll_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_lines_4', v_c = 4);

    select count(*) into v_c from public.personal_accounts where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_accounts_5', v_c = 5);

    select count(*) into v_c from public.advances where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_advances_3', v_c = 3);

    select count(*) into v_c from public.aguinaldo_runs where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_aguinaldo_runs_2', v_c = 2);

    select count(*) into v_c from public.aguinaldo_lines where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_aguinaldo_lines_3', v_c = 3);

    select count(*) into v_c from public.settlements where client_id in ('test_pa', 'test_pb');
    v_checks := v_checks || jsonb_build_object('consultant_select_settlements_3', v_c = 3);

    v_res := pg_temp.try_sql(
      $q$update public.payroll_config set meal_amount = meal_amount where client_id = 'test_pb'$q$);
    v_checks := v_checks || jsonb_build_object('consultant_update_config_other_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-07', 'Consultant acc B', 1000)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('consultant_insert_account_other_ok',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts
         where client_id = 'test_pb' and descripcion = 'Consultant acc B'$q$);
    v_checks := v_checks || jsonb_build_object('consultant_delete_account_other_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.advances (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pb', %L, '2030-01-07', 'Consultant adv B', 1000)$q$, v_e_b1));
    v_checks := v_checks || jsonb_build_object('consultant_insert_advance_other_ok',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.advances
         where client_id = 'test_pb' and descripcion = 'Consultant adv B'$q$);
    v_checks := v_checks || jsonb_build_object('consultant_delete_advance_other_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_checks := v_checks || jsonb_build_object('consultant_approve_payroll_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_review_a))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.payroll_periods
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
         where id = %L$q$, v_review_a));
    v_checks := v_checks || jsonb_build_object('consultant_direct_approve_period_denied',
      not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('consultant_approve_aguinaldo_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_aguinaldo_run(%L)$q$, v_run_b))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('consultant_approve_settlement_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_a2))->>'ok'
    )::boolean);

    -- Owner aprueba revisión y liquidación A2; consultant registra ambos pagos.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('owner_approve_review_period_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_payroll_period(%L)$q$, v_review_a))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('owner_approve_settlement_a2_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_settlement(%L)$q$, v_set_a2))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'consultant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('consultant_pay_review_period_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_payroll_line_payment(%L, 'sinpe')$q$, v_line_review_a2))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status into v_status from public.payroll_periods where id = v_review_a;
    v_checks := v_checks || jsonb_build_object('consultant_review_period_paid', v_status = 'paid');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('consultant_pay_settlement_a2_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_settlement_payment(%L, 'cash')$q$, v_set_a2))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status into v_status from public.settlements where id = v_set_a2;
    v_checks := v_checks || jsonb_build_object('consultant_settlement_a2_paid', v_status = 'paid');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    -- ---------- 10. Importación Invu: idempotencia y bloqueo de cuentas aplicadas ----------
    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-05', 'Invu orden 2', 12000, 'invu', 'invu:ord-2')$q$,
      v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_insert_new_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-05', 'Invu orden 2', 12000, 'invu', 'invu:ord-2')$q$,
      v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_duplicate_plain_denied',
      not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-05', 'Invu orden 2', 12000, 'invu', 'invu:ord-2')
         on conflict (client_id, external_id) do nothing$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_upsert_do_nothing_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-05', 'Invu orden 2 actualizada', 12000, 'invu', 'invu:ord-2')
         on conflict (client_id, external_id) do update
         set descripcion = excluded.descripcion
         where public.personal_accounts.estado = 'pendiente'$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_upsert_update_pending_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select descripcion into v_text from public.personal_accounts
    where client_id = 'test_pa' and external_id = 'invu:ord-2';
    v_checks := v_checks || jsonb_build_object('invu_upsert_description_updated',
      v_text = 'Invu orden 2 actualizada');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'Manual null test', 500)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_manual_null_1_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts (client_id, employee_id, fecha, descripcion, monto)
         values ('test_pa', %L, '2030-01-06', 'Manual null test', 500)$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_manual_null_2_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.personal_accounts
         where client_id = 'test_pa' and descripcion = 'Manual null test'$q$);
    v_checks := v_checks || jsonb_build_object('invu_manual_nulls_deleted',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 2);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pb', %L, '2030-01-05', 'Invu orden 2 B', 9000, 'invu', 'invu:ord-2')$q$,
      v_e_b1));
    v_checks := v_checks || jsonb_build_object('invu_same_external_other_client_ok',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-02', 'Consumo A1 reimportado', 30000, 'invu', 'invu:ord-1')
         on conflict (client_id, external_id) do nothing$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_upsert_reimport_rebajado_noop',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select estado into v_estado from public.personal_accounts where id = v_acc_a1;
    v_checks := v_checks || jsonb_build_object('invu_reimport_applied_account_unchanged',
      v_estado = 'pagado');
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.personal_accounts
           (client_id, employee_id, fecha, descripcion, monto, source, external_id)
         values ('test_pa', %L, '2030-01-02', 'Reimport forzado', 30000, 'invu', 'invu:ord-1')
         on conflict (client_id, external_id) do update
         set descripcion = excluded.descripcion$q$, v_e_a1));
    v_checks := v_checks || jsonb_build_object('invu_reimport_applied_account_update_denied',
      not (v_res->>'ok')::boolean);

    -- ---------- 11. Resultado ----------
    for v_key, v_val in select key, value from jsonb_each(v_checks) loop
      if v_val is distinct from 'true'::jsonb then
        v_failures := array_append(v_failures, v_key);
      end if;
    end loop;

    reset role;
    raise exception 'ROLLBACK_SIMULATION';
  exception when others then
    reset role;
    if sqlerrm = 'ROLLBACK_SIMULATION' then
      return json_build_object(
        'ok', cardinality(v_failures) = 0,
        'failures', to_json(v_failures),
        'checks', v_checks
      );
    end if;
    raise;
  end;
end $$;

select pg_temp.run_planilla_rls_simulation() as result;
