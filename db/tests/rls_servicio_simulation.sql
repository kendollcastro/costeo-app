-- ============================================================
-- SiwaFood — Simulación transaccional de RLS: 10% de servicio
--
-- Prueba, sin usuarios reales, las políticas y reglas de:
--   service_config, service_charge_daily, service_attendance,
--   service_periods, service_payouts y RPCs de aprobación/pago.
--
-- Crea datos ficticios en clientes temporales test_sa / test_sb,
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

create or replace function pg_temp.run_service_rls_simulation() returns json
language plpgsql
as $$
declare
  v_profile uuid;
  v_role text;
  v_c integer;
  v_exp integer;
  v_failures text[] := array[]::text[];
  v_checks jsonb := '{}'::jsonb;
  v_roles text[] := array[
    'owner','manager','kitchen_lead','floor_lead','staff','accountant','consultant'
  ];

  v_e_a_salon uuid;
  v_e_a_cocina uuid;
  v_e_a_apoyo uuid;
  v_e_b_salon uuid;

  v_period_id uuid;
  v_period2_id uuid;
  v_draft_period_a uuid;
  v_status text;
  v_paid_at timestamptz;

  v_res jsonb;
  v_payouts_ok jsonb;
  v_payouts_bad_sum jsonb;
  v_payouts_bad_emp jsonb;
  v_payouts_b float;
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
      ('test_sa', 'Test Servicio A', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica'),
      ('test_sb', 'Test Servicio B', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica');

    insert into public.service_config (client_id, salon_pct, cocina_pct)
    values
      ('test_sa', 0.80, 0.20),
      ('test_sb', 0.80, 0.20);

    insert into public.employees (client_id, user_id, full_name, area, receives_service_charge)
    values ('test_sa', v_profile, 'Ficticio Salón A', 'Salón', true)
    returning id into v_e_a_salon;

    insert into public.employees (client_id, full_name, area, receives_service_charge)
    values ('test_sa', 'Ficticio Cocina A', 'Cocina', true)
    returning id into v_e_a_cocina;

    insert into public.employees (client_id, full_name, area, receives_service_charge)
    values ('test_sa', 'Ficticio Apoyo A', 'Apoyo', true)
    returning id into v_e_a_apoyo;

    insert into public.employees (client_id, full_name, area, receives_service_charge)
    values ('test_sb', 'Ficticio Salón B', 'Salón', true)
    returning id into v_e_b_salon;

    -- Servicio diario: semana 1 de A = 7 × 100.000 (total 700.000);
    -- semana 2 de A = 7 × 10.000 (total 70.000); B = 1 día de 50.000.
    insert into public.service_charge_daily (client_id, day, amount, raw_count)
    select 'test_sa', d::date, 100000, 3
    from generate_series('2030-01-01'::date, '2030-01-07'::date, interval '1 day') d;

    insert into public.service_charge_daily (client_id, day, amount, raw_count)
    select 'test_sa', d::date, 10000, 1
    from generate_series('2030-01-08'::date, '2030-01-14'::date, interval '1 day') d;

    insert into public.service_charge_daily (client_id, day, amount, raw_count)
    values ('test_sb', '2030-01-01', 50000, 2);

    -- Asistencia: A 3 empleados × 2 días (6), B 1 empleado × 1 día (1).
    insert into public.service_attendance (client_id, day, employee_id, counts)
    values
      ('test_sa', '2030-01-01', v_e_a_salon, true),
      ('test_sa', '2030-01-01', v_e_a_cocina, true),
      ('test_sa', '2030-01-01', v_e_a_apoyo, true),
      ('test_sa', '2030-01-02', v_e_a_salon, true),
      ('test_sa', '2030-01-02', v_e_a_cocina, true),
      ('test_sa', '2030-01-02', v_e_a_apoyo, true),
      ('test_sb', '2030-01-01', v_e_b_salon, true);

    -- Periodos en borrador (no visibles para staff).
    insert into public.service_periods (client_id, start_day, end_day, status)
    values ('test_sa', '2030-01-08', '2030-01-14', 'draft')
    returning id into v_draft_period_a;

    insert into public.service_periods (client_id, start_day, end_day, status)
    values ('test_sb', '2030-01-01', '2030-01-07', 'draft');

    v_payouts_ok := jsonb_build_array(
      jsonb_build_object('employee_id', v_e_a_salon::text, 'amount', 300000),
      jsonb_build_object('employee_id', v_e_a_cocina::text, 'amount', 250000),
      jsonb_build_object('employee_id', v_e_a_apoyo::text, 'amount', 150000)
    );
    v_payouts_bad_sum := jsonb_build_array(
      jsonb_build_object('employee_id', v_e_a_salon::text, 'amount', 300000),
      jsonb_build_object('employee_id', v_e_a_cocina::text, 'amount', 250000)
    );
    v_payouts_bad_emp := jsonb_build_array(
      jsonb_build_object('employee_id', v_e_b_salon::text, 'amount', 700000)
    );

    -- ---------- 2. Matriz SELECT antes de aprobar ----------
    foreach v_role in array v_roles loop
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      update public.profiles set role = v_role, client_id = 'test_sa' where id = v_profile;
      perform set_config('request.jwt.claim.sub', v_profile::text, true);
      execute 'set local role authenticated';

      select count(*) into v_c from public.service_config
      where client_id in ('test_sa', 'test_sb');
      v_exp := case when v_role = 'consultant' then 2 else 1 end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_config', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_charge_daily;
      v_exp := case v_role
        when 'consultant' then 15
        when 'owner' then 14
        when 'manager' then 14
        when 'floor_lead' then 14
        when 'accountant' then 14
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_daily', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_attendance;
      v_exp := case v_role
        when 'consultant' then 7
        when 'owner' then 6
        when 'manager' then 6
        when 'floor_lead' then 6
        when 'accountant' then 6
        else 2 -- staff / kitchen_lead: solo propias
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_attendance', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_periods;
      v_exp := case v_role
        when 'consultant' then 2
        when 'owner' then 1
        when 'manager' then 1
        when 'floor_lead' then 1
        when 'accountant' then 1
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('before_%s_periods', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_payouts;
      v_checks := v_checks || jsonb_build_object(format('before_%s_payouts', v_role), v_c = 0);
    end loop;

    -- ---------- 3. Escrituras antes de aprobar ----------

    -- 3.1 staff: sin escrituras; no aprueba ni paga.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-03', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('staff_insert_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.service_attendance where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_delete_attendance_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_charge_daily (client_id, day, amount)
         values ('test_sa', '2030-01-03', 1)$q$));
    v_checks := v_checks || jsonb_build_object('staff_insert_daily_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = 1 where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_daily_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.service_periods (client_id, start_day, end_day)
         values ('test_sa', '2030-01-15', '2030-01-21')$q$);
    v_checks := v_checks || jsonb_build_object('staff_insert_period_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_periods set status = 'approved' where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_period_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_payouts (client_id, period_id, employee_id, amount)
         values ('test_sa', %L, %L, 1)$q$,
      v_draft_period_a, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('staff_insert_payout_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$delete from public.service_payouts$q$);
    v_checks := v_checks || jsonb_build_object('staff_delete_payout_denied', not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('staff_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
        v_payouts_ok::text))->>'ok'
    )::boolean);

    -- 3.2 kitchen_lead: mismas restricciones de escritura que staff.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'kitchen_lead', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-03', %L)$q$, v_e_a_cocina));
    v_checks := v_checks || jsonb_build_object('kitchen_insert_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('kitchen_update_daily_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('kitchen_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
        v_payouts_ok::text))->>'ok'
    )::boolean);

    -- 3.3 floor_lead: gestiona asistencia/servicio de su cliente, no config ni aprobación.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id, counts)
         values ('test_sa', '2030-01-08', %L, true)$q$, v_e_a_cocina));
    v_checks := v_checks || jsonb_build_object('floor_insert_attendance_own',
      (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_attendance set counts = false, support_pct = 5
         where client_id = 'test_sa' and day = '2030-01-08' and employee_id = %L$q$, v_e_a_cocina));
    v_checks := v_checks || jsonb_build_object('floor_update_attendance_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.service_attendance
         where client_id = 'test_sa' and day = '2030-01-08' and employee_id = %L$q$, v_e_a_cocina));
    v_checks := v_checks || jsonb_build_object('floor_delete_attendance_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount
         where client_id = 'test_sa' and day = '2030-01-10'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_daily_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('floor_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
        v_payouts_ok::text))->>'ok'
    )::boolean);

    -- 3.4 accountant: solo lectura.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_config_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-03', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('accountant_insert_attendance_denied', not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('accountant_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
        v_payouts_ok::text))->>'ok'
    )::boolean);

    -- 3.5 manager: gestiona y registra pagos; no aprueba.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sa'$q$);
    v_checks := v_checks || jsonb_build_object('manager_update_config_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-09', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('manager_insert_attendance_own',
      (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('manager_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
        v_payouts_ok::text))->>'ok'
    )::boolean);

    -- 3.6 owner: todo en su cliente; única aprobación válida.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sb'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_config_other_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sb', '2030-01-02', %L)$q$, v_e_b_salon));
    v_checks := v_checks || jsonb_build_object('owner_insert_attendance_other_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-10', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('owner_insert_attendance_own', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount
         where client_id = 'test_sa' and day = '2030-01-10'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_daily_own',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount where client_id = 'test_sb'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_daily_other_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_res := pg_temp.try_sql(
      $q$insert into public.service_charge_daily (client_id, day, amount)
         values ('test_sb', '2030-01-05', 1)$q$);
    v_checks := v_checks || jsonb_build_object('owner_insert_daily_other_denied', not (v_res->>'ok')::boolean);

    -- Validaciones de la aprobación.
    v_res := pg_temp.try_sql(format(
      $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
      v_payouts_bad_sum::text));
    v_checks := v_checks || jsonb_build_object('owner_approve_bad_sum_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
      v_payouts_bad_emp::text));
    v_checks := v_checks || jsonb_build_object('owner_approve_foreign_employee_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$select public.approve_service_period('test_sb', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
      jsonb_build_array(jsonb_build_object('employee_id', v_e_b_salon::text, 'amount', 50000))::text));
    v_checks := v_checks || jsonb_build_object('owner_approve_other_client_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
      v_payouts_ok::text));
    v_checks := v_checks || jsonb_build_object('owner_approve_ok', (v_res->>'ok')::boolean);

    -- Verificar el periodo aprobado como postgres.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select id, status into v_period_id, v_status
    from public.service_periods
    where client_id = 'test_sa' and start_day = '2030-01-01' and end_day = '2030-01-07';

    v_checks := v_checks || jsonb_build_object('period_created_approved',
      v_period_id is not null and v_status = 'approved');

    select count(*) into v_c from public.service_payouts where period_id = v_period_id;
    v_checks := v_checks || jsonb_build_object('payouts_created_count', v_c = 3);

    select coalesce(sum(amount), 0) into v_payouts_b float from public.service_payouts where period_id = v_period_id;
    v_checks := v_checks || jsonb_build_object('payouts_created_sum', v_payouts_b = 700000);

    -- ---------- 4. Matriz SELECT después de aprobar ----------
    foreach v_role in array v_roles loop
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      update public.profiles set role = v_role, client_id = 'test_sa' where id = v_profile;
      perform set_config('request.jwt.claim.sub', v_profile::text, true);
      execute 'set local role authenticated';

      select count(*) into v_c from public.service_config
      where client_id in ('test_sa', 'test_sb');
      v_exp := case when v_role = 'consultant' then 2 else 1 end;
      v_checks := v_checks || jsonb_build_object(format('after_%s_config', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_charge_daily;
      v_exp := case v_role
        when 'consultant' then 15
        when 'owner' then 14
        when 'manager' then 14
        when 'floor_lead' then 14
        when 'accountant' then 14
        else 0
      end;
      v_checks := v_checks || jsonb_build_object(format('after_%s_daily', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_attendance;
      v_exp := case v_role
        when 'consultant' then 9 -- 6 base A + 1 B + día 9 y día 10 de pruebas previas
        when 'owner' then 8
        when 'manager' then 8
        when 'floor_lead' then 8
        when 'accountant' then 8
        else 4 -- staff / kitchen_lead: propias (días 1, 2, 9 y 10)
      end;
      v_checks := v_checks || jsonb_build_object(format('after_%s_attendance', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_periods;
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'floor_lead' then 2
        when 'accountant' then 2
        else 1 -- staff / kitchen_lead: solo el aprobado con su pago
      end;
      v_checks := v_checks || jsonb_build_object(format('after_%s_periods', v_role), v_c = v_exp);

      select count(*) into v_c from public.service_payouts;
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 3
        when 'manager' then 3
        when 'floor_lead' then 3
        when 'accountant' then 3
        else 1 -- staff / kitchen_lead: solo el propio
      end;
      v_checks := v_checks || jsonb_build_object(format('after_%s_payouts', v_role), v_c = v_exp);
    end loop;

    -- ---------- 5. Bloqueos y permisos después de aprobar ----------
    -- 5.1 owner no puede tocar días aprobados ni re-aprobar.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = 1
         where client_id = 'test_sa' and day = '2030-01-02'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_locked_daily_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-03', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('owner_insert_locked_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_attendance set counts = false
         where client_id = 'test_sa' and day = '2030-01-02' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('owner_update_locked_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.service_attendance
         where client_id = 'test_sa' and day = '2030-01-02' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('owner_delete_locked_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$select public.approve_service_period('test_sa', '2030-01-01', '2030-01-07', %L::jsonb)$q$,
      v_payouts_ok::text));
    v_checks := v_checks || jsonb_build_object('owner_reapprove_denied', not (v_res->>'ok')::boolean);

    -- 5.2 floor_lead: semana 2 aún editable; semana 1 aprobada bloqueada; sin pago.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-03', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_insert_locked_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_attendance set counts = false
         where client_id = 'test_sa' and day = '2030-01-02' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_update_locked_attendance_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-11', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_insert_open_attendance_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_attendance set counts = false
         where client_id = 'test_sa' and day = '2030-01-11' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_update_open_attendance_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$delete from public.service_attendance
         where client_id = 'test_sa' and day = '2030-01-11' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_delete_open_attendance_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount
         where client_id = 'test_sa' and day = '2030-01-02'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_locked_daily_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = amount
         where client_id = 'test_sa' and day = '2030-01-12'$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_open_daily_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(
      $q$update public.service_payouts set signed = true$q$);
    v_checks := v_checks || jsonb_build_object('floor_update_payout_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('floor_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    -- 5.3 accountant: no firma ni paga.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_payouts set signed = true$q$);
    v_checks := v_checks || jsonb_build_object('accountant_update_payout_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('accountant_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    -- 5.4 staff / kitchen_lead: solo leen su pago; no lo firman ni cobran.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_payouts set signed = true$q$);
    v_checks := v_checks || jsonb_build_object('staff_update_payout_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('staff_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'kitchen_lead', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_payouts set signed = true$q$);
    v_checks := v_checks || jsonb_build_object('kitchen_update_payout_none',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 0);

    v_checks := v_checks || jsonb_build_object('kitchen_pay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    -- 5.5 manager registra el pago del periodo aprobado.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'manager', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('manager_pay_invalid_method_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'bitcoin')$q$, v_period_id))->>'ok'
    )::boolean);

    v_checks := v_checks || jsonb_build_object('manager_pay_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, paid_at into v_status, v_paid_at
    from public.service_periods where id = v_period_id;
    v_checks := v_checks || jsonb_build_object('period_marked_paid',
      v_status = 'paid' and v_paid_at is not null);

    select count(*) into v_c
    from public.service_payouts
    where period_id = v_period_id and method = 'cash' and paid_at is not null;
    v_checks := v_checks || jsonb_build_object('payouts_marked_paid', v_c = 3);

    -- 5.6 owner firma boletas tras pagar; no altera montos/método ni re-paga.
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$update public.service_payouts set signed = true
         where period_id = %L$q$, v_period_id));
    v_checks := v_checks || jsonb_build_object('owner_sign_payouts',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 3);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_payouts set amount = 1 where period_id = %L$q$, v_period_id));
    v_checks := v_checks || jsonb_build_object('owner_update_payout_amount_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_payouts set method = 'transfer' where period_id = %L$q$, v_period_id));
    v_checks := v_checks || jsonb_build_object('owner_update_payout_method_denied', not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('owner_repay_denied', not (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'cash')$q$, v_period_id))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_periods set status = 'approved' where id = %L$q$, v_period_id));
    v_checks := v_checks || jsonb_build_object('owner_update_period_direct_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = 1
         where client_id = 'test_sa' and day = '2030-01-04'$q$);
    v_checks := v_checks || jsonb_build_object('owner_update_paid_daily_denied', not (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_attendance set counts = false
         where client_id = 'test_sa' and day = '2030-01-02' and employee_id = %L$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('owner_update_paid_attendance_denied', not (v_res->>'ok')::boolean);

    -- 5.7 consultant: ve todo, no aprueba, sí puede pagar/configurar.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'consultant', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(
      $q$update public.service_config set salon_pct = salon_pct where client_id = 'test_sb'$q$);
    v_checks := v_checks || jsonb_build_object('consultant_update_config_other_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 1);

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sb', '2030-01-02', %L)$q$, v_e_b_salon));
    v_checks := v_checks || jsonb_build_object('consultant_insert_attendance_other_ok', (v_res->>'ok')::boolean);

    v_res := pg_temp.try_sql(
      $q$update public.service_charge_daily set amount = 1
         where client_id = 'test_sa' and day = '2030-01-05'$q$);
    v_checks := v_checks || jsonb_build_object('consultant_update_locked_daily_denied', not (v_res->>'ok')::boolean);

    v_checks := v_checks || jsonb_build_object('consultant_approve_denied', not (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-08', '2030-01-14', %L::jsonb)$q$,
        jsonb_build_array(
          jsonb_build_object('employee_id', v_e_a_salon::text, 'amount', 40000),
          jsonb_build_object('employee_id', v_e_a_cocina::text, 'amount', 20000),
          jsonb_build_object('employee_id', v_e_a_apoyo::text, 'amount', 10000)
        )::text))->>'ok'
    )::boolean);

    v_res := pg_temp.try_sql(format(
      $q$update public.service_payouts set signed = true where period_id = %L$q$, v_period_id));
    v_checks := v_checks || jsonb_build_object('consultant_update_payout_ok',
      (v_res->>'ok')::boolean and (v_res->>'count')::int = 3);

    -- 5.8 owner aprueba la semana 2; consultant registra su pago.
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('owner_approve_week2_ok', (
      pg_temp.try_sql(format(
        $q$select public.approve_service_period('test_sa', '2030-01-08', '2030-01-14', %L::jsonb)$q$,
        jsonb_build_array(
          jsonb_build_object('employee_id', v_e_a_salon::text, 'amount', 40000),
          jsonb_build_object('employee_id', v_e_a_cocina::text, 'amount', 20000),
          jsonb_build_object('employee_id', v_e_a_apoyo::text, 'amount', 10000)
        )::text))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select id into v_period2_id
    from public.service_periods
    where client_id = 'test_sa' and start_day = '2030-01-08' and end_day = '2030-01-14';

    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'consultant', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object('consultant_pay_ok', (
      pg_temp.try_sql(format(
        $q$select public.register_service_period_payment(%L, 'transfer')$q$, v_period2_id))->>'ok'
    )::boolean);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    select status, paid_at into v_status, v_paid_at
    from public.service_periods where id = v_period2_id;
    select count(*) into v_c
    from public.service_payouts
    where period_id = v_period2_id and method = 'transfer' and paid_at is not null;

    v_checks := v_checks || jsonb_build_object('period2_paid_by_consultant',
      v_status = 'paid' and v_paid_at is not null and v_c = 3);

    -- 5.9 tras pagar semana 2, su asistencia también queda bloqueada.
    update public.profiles set role = 'floor_lead', client_id = 'test_sa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_res := pg_temp.try_sql(format(
      $q$insert into public.service_attendance (client_id, day, employee_id)
         values ('test_sa', '2030-01-12', %L)$q$, v_e_a_salon));
    v_checks := v_checks || jsonb_build_object('floor_insert_week2_locked_denied', not (v_res->>'ok')::boolean);

    -- ---------- 6. Resultado ----------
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

select pg_temp.run_service_rls_simulation() as result;
