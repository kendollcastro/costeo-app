-- ============================================================
-- SiwaFood — Simulación transaccional de RLS: Personal y Horarios
--
-- Prueba, sin usuarios reales, las políticas de:
--   employees, employee_salaries, shift_catalog, schedules,
--   schedule_entries y clock_marks.
--
-- Crea datos ficticios en clientes temporales test_pa / test_pb,
-- cambia el primer profile de rol/client_id, consulta y prueba
-- escrituras como `authenticated`, y hace ROLLBACK total.
--
-- Resultado esperado: {"ok": true, "failures": [], "checks": {...}}
-- Seguro de re-ejecutar: no deja datos ni cambios en profiles.
-- ============================================================

create or replace function pg_temp.rls_allowed(p_sql text) returns boolean
language plpgsql
as $$
begin
  execute p_sql;
  return true;
exception when insufficient_privilege then
  return false;
end $$;

create or replace function pg_temp.rls_affected(p_sql text) returns int
language plpgsql
as $$
declare
  v_count int;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function pg_temp.run_personal_rls_simulation() returns json
language plpgsql
as $$
declare
  v_profile uuid;
  v_role text;
  v_c int;
  v_exp int;
  v_failures text[] := array[]::text[];
  v_checks jsonb := '{}'::jsonb;
  v_roles text[] := array['owner','manager','kitchen_lead','floor_lead','staff','accountant','consultant'];

  v_e_a_cook uuid;
  v_e_a_floor uuid;
  v_e_a_staff uuid;
  v_e_b_cook uuid;

  v_sch_a_cook_pub uuid;
  v_sch_a_floor_draft uuid;
  v_sch_b_cook_pub uuid;

  v_ok boolean;
  v_n int;
begin
  begin
    select id into v_profile from public.profiles order by created_at limit 1;
    if v_profile is null then
      raise exception 'No hay ningún profile para usar en la simulación';
    end if;

    -- ---------- 1. Datos ficticios de prueba ----------
    insert into public.clients (id, name, location, currency, language, pos_provider, modules, timezone)
    values
      ('test_pa', 'Test Personal A', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica'),
      ('test_pb', 'Test Personal B', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica');

    insert into public.employees (client_id, full_name, area, clock_user_id, pay_type)
    values ('test_pa', 'Ficticio Cocina A', 'Cocina', '701', 'monthly')
    returning id into v_e_a_cook;

    insert into public.employees (client_id, full_name, area, clock_user_id, pay_type)
    values ('test_pa', 'Ficticio Salón A', 'Salón', '702', 'monthly')
    returning id into v_e_a_floor;

    insert into public.employees (client_id, user_id, full_name, area, clock_user_id, pay_type)
    values ('test_pa', v_profile, 'Ficticio Propio A', 'Cocina', '703', 'monthly')
    returning id into v_e_a_staff;

    insert into public.employees (client_id, full_name, area, clock_user_id, pay_type)
    values ('test_pb', 'Ficticio Cocina B', 'Cocina', '704', 'monthly')
    returning id into v_e_b_cook;

    insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
    values
      (v_e_a_cook, 400000, 200000, '2030-01-01'),
      (v_e_a_floor, 350000, 175000, '2030-01-01'),
      (v_e_a_staff, 300000, 150000, '2030-01-01'),
      (v_e_b_cook, 500000, 250000, '2030-01-01');

    insert into public.shift_catalog (client_id, area, label)
    values
      ('test_pa', 'Cocina', '12-8'),
      ('test_pa', 'Salón', '10'),
      ('test_pb', 'Cocina', '12-8');

    insert into public.schedules (client_id, area, week_start, status, published_by, published_at)
    values ('test_pa', 'Cocina', '2030-01-07', 'published', v_profile, now())
    returning id into v_sch_a_cook_pub;

    insert into public.schedules (client_id, area, week_start, status)
    values ('test_pa', 'Salón', '2030-01-07', 'draft')
    returning id into v_sch_a_floor_draft;

    insert into public.schedules (client_id, area, week_start, status, published_by, published_at)
    values ('test_pb', 'Cocina', '2030-01-07', 'published', v_profile, now())
    returning id into v_sch_b_cook_pub;

    insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
    values
      (v_sch_a_cook_pub, v_e_a_cook, '2030-01-07', '12-8'),
      (v_sch_a_cook_pub, v_e_a_staff, '2030-01-07', '12-8'),
      (v_sch_a_cook_pub, v_e_a_staff, '2030-01-08', '1-9'),
      (v_sch_a_floor_draft, v_e_a_floor, '2030-01-07', '10'),
      (v_sch_a_floor_draft, v_e_a_staff, '2030-01-07', '10'),
      (v_sch_b_cook_pub, v_e_b_cook, '2030-01-07', '12-8');

    insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at, raw_line)
    values
      ('test_pa', v_e_a_cook, '701', '2030-01-07 08:00:00-06', '701 ficticio 1'),
      ('test_pa', v_e_a_cook, '701', '2030-01-07 17:00:00-06', '701 ficticio 2'),
      ('test_pa', v_e_a_staff, '703', '2030-01-07 09:00:00-06', '703 ficticio'),
      ('test_pa', v_e_a_floor, '702', '2030-01-07 10:00:00-06', '702 ficticio'),
      ('test_pa', null, '799', '2030-01-07 11:00:00-06', '799 sin vincular'),
      ('test_pb', v_e_b_cook, '704', '2030-01-07 12:00:00-06', '704 ficticio');

    -- ---------- 2. Matriz SELECT por rol (profile en test_pa) ----------
    foreach v_role in array v_roles loop
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      update public.profiles set role = v_role, client_id = 'test_pa' where id = v_profile;
      perform set_config('request.jwt.claim.sub', v_profile::text, true);
      execute 'set local role authenticated';

      -- employees: staff solo su ficha; admin/contadora/jefes ven su cliente; consultant todo.
      -- Solo se cuentan filas de los clientes de prueba para no depender de datos existentes.
      select count(*) into v_c from public.employees where client_id in ('test_pa','test_pb');
      v_exp := case v_role
        when 'consultant' then 4
        when 'staff' then 1
        else 3
      end;
      if v_c <> v_exp then
        v_failures := v_failures || format('employees como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;

      -- employee_salaries: consultant 4; owner/manager/accountant 3; jefes/staff solo la propia (1)
      select count(*) into v_c
      from public.employee_salaries es
      join public.employees e on e.id = es.employee_id
      where e.client_id in ('test_pa','test_pb');
      v_exp := case v_role
        when 'consultant' then 4
        when 'owner' then 3
        when 'manager' then 3
        when 'accountant' then 3
        else 1
      end;
      if v_c <> v_exp then
        v_failures := v_failures || format('employee_salaries como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;

      -- shift_catalog: todos ven el catálogo de su cliente (2); consultant ve ambos (3)
      select count(*) into v_c from public.shift_catalog where client_id in ('test_pa','test_pb');
      v_exp := case v_role when 'consultant' then 3 else 2 end;
      if v_c <> v_exp then
        v_failures := v_failures || format('shift_catalog como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;

      -- schedules
      select count(*) into v_c from public.schedules where client_id in ('test_pa','test_pb');
      v_exp := case v_role
        when 'consultant' then 3
        when 'owner' then 2
        when 'manager' then 2
        when 'kitchen_lead' then 1
        when 'floor_lead' then 1
        when 'staff' then 1
        else 0 -- accountant
      end;
      if v_c <> v_exp then
        v_failures := v_failures || format('schedules como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;

      -- schedule_entries: staff solo sus propias entradas publicadas (2, no la de borrador)
      select count(*) into v_c
      from public.schedule_entries se
      join public.schedules s on s.id = se.schedule_id
      where s.client_id in ('test_pa','test_pb');
      v_exp := case v_role
        when 'consultant' then 6
        when 'owner' then 5
        when 'manager' then 5
        when 'kitchen_lead' then 3
        when 'floor_lead' then 2
        when 'staff' then 2
        else 0 -- accountant
      end;
      if v_c <> v_exp then
        v_failures := v_failures || format('schedule_entries como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;

      -- clock_marks: kitchen_lead solo Cocina de su cliente (3, excluye salón y sin vincular);
      -- floor_lead solo Salón (1); staff solo propias (1); accountant 0; owner/manager 5; consultant 6.
      select count(*) into v_c from public.clock_marks where client_id in ('test_pa','test_pb');
      v_exp := case v_role
        when 'consultant' then 6
        when 'owner' then 5
        when 'manager' then 5
        when 'kitchen_lead' then 3
        when 'floor_lead' then 1
        when 'staff' then 1
        else 0 -- accountant
      end;
      if v_c <> v_exp then
        v_failures := v_failures || format('clock_marks como %s: %s (esperado %s)', v_role, v_c, v_exp);
      end if;
    end loop;

    -- ---------- 3. Pruebas de escritura ----------

    -- 3.1 staff
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'staff_insert_salary_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 1, 0, '2030-02-01')$q$, v_e_a_staff)),
      'staff_insert_shift_denied', not pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Cocina', 'hack')$q$),
      'staff_insert_entry_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '12-8')$q$, v_sch_a_cook_pub, v_e_a_staff)),
      'staff_update_entries_rows', pg_temp.rls_affected(
        $q$update public.schedule_entries set shift_label = 'hack'$q$),
      'staff_delete_entries_rows', pg_temp.rls_affected(
        $q$delete from public.schedule_entries$q$),
      'staff_insert_schedule_denied', not pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start) values ('test_pa', 'Cocina', '2030-01-14')$q$),
      'staff_insert_clock_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at)
           values ('test_pa', %L, '703', '2030-01-08 09:00:00-06')$q$, v_e_a_staff))
    );
    if not (v_checks->>'staff_insert_salary_denied')::boolean then
      v_failures := v_failures || 'staff pudo insertar salario'::text; end if;
    if not (v_checks->>'staff_insert_shift_denied')::boolean then
      v_failures := v_failures || 'staff pudo insertar turno'::text; end if;
    if not (v_checks->>'staff_insert_entry_denied')::boolean then
      v_failures := v_failures || 'staff pudo insertar entrada de horario'::text; end if;
    if (v_checks->>'staff_update_entries_rows')::int <> 0 then
      v_failures := v_failures || 'staff pudo actualizar entradas de horario'::text; end if;
    if (v_checks->>'staff_delete_entries_rows')::int <> 0 then
      v_failures := v_failures || 'staff pudo borrar entradas de horario'::text; end if;
    if not (v_checks->>'staff_insert_schedule_denied')::boolean then
      v_failures := v_failures || 'staff pudo crear horario'::text; end if;
    if not (v_checks->>'staff_insert_clock_denied')::boolean then
      v_failures := v_failures || 'staff pudo insertar marca de reloj'::text; end if;

    -- 3.2 accountant (solo lectura)
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'accountant_insert_salary_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 1, 0, '2030-02-01')$q$, v_e_a_cook)),
      'accountant_update_salary_rows', pg_temp.rls_affected(
        $q$update public.employee_salaries set monthly_salary = 1$q$),
      'accountant_delete_salary_rows', pg_temp.rls_affected(
        $q$delete from public.employee_salaries$q$),
      'accountant_insert_shift_denied', not pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Cocina', 'hack')$q$),
      'accountant_insert_entry_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '12-8')$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'accountant_insert_clock_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at)
           values ('test_pa', %L, '701', '2030-01-08 08:00:00-06')$q$, v_e_a_cook))
    );
    if not (v_checks->>'accountant_insert_salary_denied')::boolean then
      v_failures := v_failures || 'accountant pudo insertar salario'::text; end if;
    if (v_checks->>'accountant_update_salary_rows')::int <> 0 then
      v_failures := v_failures || 'accountant pudo actualizar salarios'::text; end if;
    if (v_checks->>'accountant_delete_salary_rows')::int <> 0 then
      v_failures := v_failures || 'accountant pudo borrar salarios'::text; end if;
    if not (v_checks->>'accountant_insert_shift_denied')::boolean then
      v_failures := v_failures || 'accountant pudo insertar turno'::text; end if;
    if not (v_checks->>'accountant_insert_entry_denied')::boolean then
      v_failures := v_failures || 'accountant pudo insertar entrada'::text; end if;
    if not (v_checks->>'accountant_insert_clock_denied')::boolean then
      v_failures := v_failures || 'accountant pudo insertar marca de reloj'::text; end if;

    -- 3.3 kitchen_lead (solo Cocina, nunca salarios ni reloj)
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'kitchen_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'kitchen_insert_salary_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 1, 0, '2030-02-01')$q$, v_e_a_cook)),
      'kitchen_insert_shift_cook', pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Cocina', 'lead-cook')$q$),
      'kitchen_insert_shift_floor_denied', not pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Salón', 'lead-floor')$q$),
      'kitchen_insert_entry_cook', pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '12-8')$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'kitchen_insert_entry_floor_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '10')$q$, v_sch_a_floor_draft, v_e_a_floor)),
      'kitchen_insert_entry_other_client_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '12-8')$q$, v_sch_b_cook_pub, v_e_b_cook)),
      'kitchen_insert_schedule_floor_denied', not pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start) values ('test_pa', 'Salón', '2030-01-14')$q$),
      'kitchen_insert_schedule_cook_returning', pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start, status)
           values ('test_pa', 'Cocina', '2030-01-21', 'draft') returning id$q$),
      'kitchen_upsert_entry_returning', pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-07', '1-9')
           on conflict (schedule_id, employee_id, day)
           do update set shift_label = excluded.shift_label
           returning id$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'kitchen_insert_clock_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at)
           values ('test_pa', %L, '701', '2030-01-08 08:00:00-06')$q$, v_e_a_cook))
    );
    if not (v_checks->>'kitchen_insert_salary_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo insertar salario'::text; end if;
    if not (v_checks->>'kitchen_insert_shift_cook')::boolean then
      v_failures := v_failures || 'kitchen_lead no pudo insertar turno de Cocina'::text; end if;
    if not (v_checks->>'kitchen_insert_shift_floor_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo insertar turno de Salón'::text; end if;
    if not (v_checks->>'kitchen_insert_entry_cook')::boolean then
      v_failures := v_failures || 'kitchen_lead no pudo insertar entrada de Cocina'::text; end if;
    if not (v_checks->>'kitchen_insert_entry_floor_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo insertar entrada de Salón'::text; end if;
    if not (v_checks->>'kitchen_insert_entry_other_client_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo insertar entrada de otro cliente'::text; end if;
    if not (v_checks->>'kitchen_insert_schedule_floor_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo crear horario de Salón'::text; end if;
    if not (v_checks->>'kitchen_insert_schedule_cook_returning')::boolean then
      v_failures := v_failures || 'kitchen_lead no pudo crear horario de Cocina con RETURNING (insert().select())'::text; end if;
    if not (v_checks->>'kitchen_upsert_entry_returning')::boolean then
      v_failures := v_failures || 'kitchen_lead no pudo guardar entradas con upsert RETURNING'::text; end if;
    if not (v_checks->>'kitchen_insert_clock_denied')::boolean then
      v_failures := v_failures || 'kitchen_lead pudo insertar marca de reloj'::text; end if;

    -- 3.4 floor_lead (solo Salón)
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'floor_insert_shift_floor', pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Salón', 'lead-floor')$q$),
      'floor_insert_shift_cook_denied', not pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pa', 'Cocina', 'lead-cook')$q$),
      'floor_insert_entry_floor', pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '10')$q$, v_sch_a_floor_draft, v_e_a_floor)),
      'floor_insert_entry_cook_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-09', '12-8')$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'floor_insert_schedule_cook_denied', not pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start) values ('test_pa', 'Cocina', '2030-01-14')$q$),
      'floor_insert_schedule_floor_returning', pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start, status)
           values ('test_pa', 'Salón', '2030-01-21', 'draft') returning id$q$),
      'floor_insert_salary_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 1, 0, '2030-02-01')$q$, v_e_a_floor))
    );
    if not (v_checks->>'floor_insert_shift_floor')::boolean then
      v_failures := v_failures || 'floor_lead no pudo insertar turno de Salón'::text; end if;
    if not (v_checks->>'floor_insert_shift_cook_denied')::boolean then
      v_failures := v_failures || 'floor_lead pudo insertar turno de Cocina'::text; end if;
    if not (v_checks->>'floor_insert_entry_floor')::boolean then
      v_failures := v_failures || 'floor_lead no pudo insertar entrada de Salón'::text; end if;
    if not (v_checks->>'floor_insert_entry_cook_denied')::boolean then
      v_failures := v_failures || 'floor_lead pudo insertar entrada de Cocina'::text; end if;
    if not (v_checks->>'floor_insert_schedule_cook_denied')::boolean then
      v_failures := v_failures || 'floor_lead pudo crear horario de Cocina'::text; end if;
    if not (v_checks->>'floor_insert_schedule_floor_returning')::boolean then
      v_failures := v_failures || 'floor_lead no pudo crear horario de Salón con RETURNING'::text; end if;
    if not (v_checks->>'floor_insert_salary_denied')::boolean then
      v_failures := v_failures || 'floor_lead pudo insertar salario'::text; end if;

    -- 3.5 owner (todo su cliente, nada del otro)
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'owner_insert_salary_own', pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 450000, 225000, '2030-02-01')$q$, v_e_a_cook)),
      'owner_insert_salary_other_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 1, 0, '2030-02-01')$q$, v_e_b_cook)),
      'owner_insert_entry_own', pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-10', '12-8')$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'owner_insert_entry_foreign_employee_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-10', '12-8')$q$, v_sch_a_cook_pub, v_e_b_cook)),
      'owner_insert_shift_other_denied', not pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pb', 'Cocina', 'hack')$q$),
      'owner_insert_schedule_own_returning', pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start, status)
           values ('test_pa', 'Cocina', '2030-01-14', 'draft') returning id$q$),
      'owner_insert_schedule_other_denied', not pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start, status)
           values ('test_pb', 'Cocina', '2030-01-14', 'draft') returning id$q$),
      'owner_upsert_entry_returning', pg_temp.rls_allowed(format(
        $q$insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
           values (%L, %L, '2030-01-07', '1-9')
           on conflict (schedule_id, employee_id, day)
           do update set shift_label = excluded.shift_label
           returning id$q$, v_sch_a_cook_pub, v_e_a_cook)),
      'owner_publish_schedule_returning', pg_temp.rls_allowed(format(
        $q$update public.schedules set status = 'published', published_at = now()
           where id = %L returning id$q$, v_sch_a_floor_draft)),
      'owner_insert_clock_own', pg_temp.rls_allowed(format(
        $q$insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at)
           values ('test_pa', %L, '701', '2030-01-08 08:00:00-06')$q$, v_e_a_cook)),
      'owner_insert_clock_other_denied', not pg_temp.rls_allowed(format(
        $q$insert into public.clock_marks (client_id, employee_id, clock_user_id, marked_at)
           values ('test_pb', %L, '704', '2030-01-08 08:00:00-06')$q$, v_e_b_cook)),
      'owner_update_clock_other_rows', pg_temp.rls_affected(
        $q$update public.clock_marks set raw_line = 'x' where client_id = 'test_pb'$q$),
      'owner_delete_clock_other_rows', pg_temp.rls_affected(
        $q$delete from public.clock_marks where client_id = 'test_pb'$q$)
    );
    if not (v_checks->>'owner_insert_salary_own')::boolean then
      v_failures := v_failures || 'owner no pudo insertar salario de su cliente'::text; end if;
    if not (v_checks->>'owner_insert_salary_other_denied')::boolean then
      v_failures := v_failures || 'owner pudo insertar salario de otro cliente'::text; end if;
    if not (v_checks->>'owner_insert_entry_own')::boolean then
      v_failures := v_failures || 'owner no pudo insertar entrada de su cliente'::text; end if;
    if not (v_checks->>'owner_insert_entry_foreign_employee_denied')::boolean then
      v_failures := v_failures || 'owner pudo insertar entrada con colaborador de otro cliente'::text; end if;
    if not (v_checks->>'owner_insert_shift_other_denied')::boolean then
      v_failures := v_failures || 'owner pudo insertar turno de otro cliente'::text; end if;
    if not (v_checks->>'owner_insert_schedule_own_returning')::boolean then
      v_failures := v_failures || 'owner no pudo crear horario con RETURNING (insert().select())'::text; end if;
    if not (v_checks->>'owner_insert_schedule_other_denied')::boolean then
      v_failures := v_failures || 'owner pudo crear horario de otro cliente'::text; end if;
    if not (v_checks->>'owner_upsert_entry_returning')::boolean then
      v_failures := v_failures || 'owner no pudo guardar entradas con upsert RETURNING'::text; end if;
    if not (v_checks->>'owner_publish_schedule_returning')::boolean then
      v_failures := v_failures || 'owner no pudo publicar horario con RETURNING'::text; end if;
    if not (v_checks->>'owner_insert_clock_own')::boolean then
      v_failures := v_failures || 'owner no pudo insertar marca de su cliente'::text; end if;
    if not (v_checks->>'owner_insert_clock_other_denied')::boolean then
      v_failures := v_failures || 'owner pudo insertar marca de otro cliente'::text; end if;
    if (v_checks->>'owner_update_clock_other_rows')::int <> 0 then
      v_failures := v_failures || 'owner pudo actualizar marcas de otro cliente'::text; end if;
    if (v_checks->>'owner_delete_clock_other_rows')::int <> 0 then
      v_failures := v_failures || 'owner pudo borrar marcas de otro cliente'::text; end if;

    -- 3.6 consultant (todo, ambos clientes)
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'consultant', client_id = 'test_pa' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_checks := v_checks || jsonb_build_object(
      'consultant_insert_shift_other', pg_temp.rls_allowed(
        $q$insert into public.shift_catalog (client_id, area, label) values ('test_pb', 'Cocina', 'consultor')$q$),
      'consultant_insert_schedule_other_returning', pg_temp.rls_allowed(
        $q$insert into public.schedules (client_id, area, week_start, status)
           values ('test_pb', 'Cocina', '2030-01-21', 'draft') returning id$q$),
      'consultant_insert_salary_other', pg_temp.rls_allowed(format(
        $q$insert into public.employee_salaries (employee_id, monthly_salary, ccss_reported_monthly, valid_from)
           values (%L, 510000, 255000, '2030-02-01')$q$, v_e_b_cook))
    );
    if not (v_checks->>'consultant_insert_shift_other')::boolean then
      v_failures := v_failures || 'consultant no pudo insertar turno de otro cliente'::text; end if;
    if not (v_checks->>'consultant_insert_schedule_other_returning')::boolean then
      v_failures := v_failures || 'consultant no pudo crear horario de otro cliente con RETURNING'::text; end if;
    if not (v_checks->>'consultant_insert_salary_other')::boolean then
      v_failures := v_failures || 'consultant no pudo insertar salario de otro cliente'::text; end if;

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

select pg_temp.run_personal_rls_simulation() as result;
