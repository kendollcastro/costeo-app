-- ============================================================
-- SiwaFood — Seed DEMO de Personal y Horarios (datos FICTICIOS)
--
-- Cliente: origen
-- Todos los nombres, montos, fechas e IDs son inventados para
-- probar la UI. NO agregar aquí datos reales de colaboradores,
-- salarios, cédulas, IBAN ni marcas reales del reloj.
--
-- Ejecutar después de 003_personal_horarios.sql.
-- Idempotente: se puede correr varias veces sin duplicar filas.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Colaboradores ficticios
-- ------------------------------------------------------------
insert into public.employees (
  id, client_id, full_name, display_name, position, area,
  hire_date, end_date, end_reason, pay_type,
  receives_service_charge, meal_deduction, clock_user_id, active, notes
) values
  (
    '11111111-1111-4111-8111-111111111101', 'origen',
    'Ana Ficticia Mora', 'Ana Mora', 'Jefa de Cocina', 'Cocina',
    '2025-02-01', null, null, 'monthly',
    true, true, '901', true, 'Ficha de demostración'
  ),
  (
    '11111111-1111-4111-8111-111111111102', 'origen',
    'Bruno Ejemplo Rojas', 'Bruno Rojas', 'Cocinero', 'Cocina',
    '2025-04-15', null, null, 'half_time',
    true, true, '902', true, 'Ficha de demostración'
  ),
  (
    '11111111-1111-4111-8111-111111111103', 'origen',
    'Carla Muestra Solís', 'Carla Solís', 'Salonera', 'Salón',
    '2025-06-01', null, null, 'monthly',
    true, false, '903', true, 'Ficha de demostración'
  ),
  (
    '11111111-1111-4111-8111-111111111104', 'origen',
    'Diego Demo Vargas', 'Diego Vargas', 'Salonero', 'Salón',
    '2026-01-10', null, null, 'monthly',
    true, true, '904', true, 'Ficha de demostración'
  ),
  (
    '11111111-1111-4111-8111-111111111105', 'origen',
    'Elena Prueba Jiménez', 'Elena Jiménez', 'Auxiliar de limpieza', 'Limpieza',
    '2025-08-01', null, null, 'half_time',
    false, true, null, true, 'Ficha de demostración'
  ),
  (
    '11111111-1111-4111-8111-111111111106', 'origen',
    'Fabio Simulado Castro', 'Fabio Castro', 'Servicios profesionales demo', 'Servicios profesionales',
    '2025-01-01', null, null, 'professional',
    false, false, null, true, 'Ficha de demostración sin CCSS ni aguinaldo'
  ),
  (
    '11111111-1111-4111-8111-111111111107', 'origen',
    'Gabriela Ficticia Ureña', 'Gabi Ureña', 'Salonera', 'Salón',
    '2025-03-01', '2026-09-30', 'Renuncia (demo)', 'monthly',
    true, true, null, false, 'Ficha inactiva de demostración'
  )
on conflict (id) do update set
  full_name = excluded.full_name,
  display_name = excluded.display_name,
  position = excluded.position,
  area = excluded.area,
  hire_date = excluded.hire_date,
  end_date = excluded.end_date,
  end_reason = excluded.end_reason,
  pay_type = excluded.pay_type,
  receives_service_charge = excluded.receives_service_charge,
  meal_deduction = excluded.meal_deduction,
  clock_user_id = excluded.clock_user_id,
  active = excluded.active,
  notes = excluded.notes;

-- ------------------------------------------------------------
-- 2. Historial salarial ficticio (vigencias)
-- ------------------------------------------------------------
insert into public.employee_salaries (
  id, employee_id, monthly_salary, ccss_reported_monthly, valid_from, valid_to
) values
  ('22222222-2222-4222-8222-222222222101', '11111111-1111-4111-8111-111111111101',
   400000, 200000, '2025-02-01', '2025-11-30'),
  ('22222222-2222-4222-8222-222222222111', '11111111-1111-4111-8111-111111111101',
   430000, 215000, '2025-12-01', null),
  ('22222222-2222-4222-8222-222222222102', '11111111-1111-4111-8111-111111111102',
   200000, 100000, '2025-04-15', null),
  ('22222222-2222-4222-8222-222222222103', '11111111-1111-4111-8111-111111111103',
   200000, 0, '2025-06-01', null),
  ('22222222-2222-4222-8222-222222222104', '11111111-1111-4111-8111-111111111104',
   350000, 175000, '2026-01-10', '2026-10-31'),
  ('22222222-2222-4222-8222-222222222114', '11111111-1111-4111-8111-111111111104',
   380000, 190000, '2026-11-01', null),
  ('22222222-2222-4222-8222-222222222105', '11111111-1111-4111-8111-111111111105',
   200000, 0, '2025-08-01', null),
  ('22222222-2222-4222-8222-222222222106', '11111111-1111-4111-8111-111111111106',
   500000, 0, '2025-01-01', null),
  ('22222222-2222-4222-8222-222222222107', '11111111-1111-4111-8111-111111111107',
   320000, 160000, '2025-03-01', '2026-09-30')
on conflict (id) do update set
  monthly_salary = excluded.monthly_salary,
  ccss_reported_monthly = excluded.ccss_reported_monthly,
  valid_from = excluded.valid_from,
  valid_to = excluded.valid_to;

-- ------------------------------------------------------------
-- 3. Catálogo de turnos demo
-- ------------------------------------------------------------
insert into public.shift_catalog (client_id, area, label, active) values
  ('origen', 'Cocina', '12-8', true),
  ('origen', 'Cocina', '1-9', true),
  ('origen', 'Cocina', '2-10', true),
  ('origen', 'Cocina', '12-10', true),
  ('origen', 'Cocina', '10-2/6-10', true),
  ('origen', 'Salón', '10', true),
  ('origen', 'Salón', '11', true),
  ('origen', 'Salón', '12', true),
  ('origen', 'Salón', '2', true)
on conflict (client_id, area, label) do update set active = excluded.active;

-- ------------------------------------------------------------
-- 4. Horarios de la semana actual (lunes a domingo)
-- ------------------------------------------------------------
insert into public.schedules (client_id, area, week_start, status, published_at)
select
  'origen',
  v.area,
  date_trunc('week', current_date)::date,
  v.status,
  case when v.status = 'published' then now() else null end
from (values
  ('Cocina', 'published'),
  ('Salón', 'draft')
) as v(area, status)
on conflict (client_id, area, week_start) do update set
  status = excluded.status,
  published_at = coalesce(public.schedules.published_at, excluded.published_at);

insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
select
  s.id,
  v.employee_id::uuid,
  (s.week_start + v.day_offset)::date,
  v.shift_label
from public.schedules s
cross join (values
  ('11111111-1111-4111-8111-111111111101', 0, '12-8'),
  ('11111111-1111-4111-8111-111111111101', 1, '12-8'),
  ('11111111-1111-4111-8111-111111111101', 2, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111101', 3, '1-9'),
  ('11111111-1111-4111-8111-111111111101', 4, '1-9'),
  ('11111111-1111-4111-8111-111111111101', 5, '10-2/6-10'),
  ('11111111-1111-4111-8111-111111111101', 6, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111102', 0, '2-10'),
  ('11111111-1111-4111-8111-111111111102', 1, '2-10'),
  ('11111111-1111-4111-8111-111111111102', 2, '2-10'),
  ('11111111-1111-4111-8111-111111111102', 3, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111102', 4, '12-10'),
  ('11111111-1111-4111-8111-111111111102', 5, '12-10'),
  ('11111111-1111-4111-8111-111111111102', 6, 'LIBRE')
) as v(employee_id, day_offset, shift_label)
where s.client_id = 'origen'
  and s.area = 'Cocina'
  and s.week_start = date_trunc('week', current_date)::date
on conflict (schedule_id, employee_id, day) do update set
  shift_label = excluded.shift_label;

insert into public.schedule_entries (schedule_id, employee_id, day, shift_label)
select
  s.id,
  v.employee_id::uuid,
  (s.week_start + v.day_offset)::date,
  v.shift_label
from public.schedules s
cross join (values
  ('11111111-1111-4111-8111-111111111103', 0, '10'),
  ('11111111-1111-4111-8111-111111111103', 1, '10'),
  ('11111111-1111-4111-8111-111111111103', 2, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111103', 3, '11'),
  ('11111111-1111-4111-8111-111111111103', 4, '11'),
  ('11111111-1111-4111-8111-111111111103', 5, '10'),
  ('11111111-1111-4111-8111-111111111103', 6, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111104', 0, '2'),
  ('11111111-1111-4111-8111-111111111104', 1, '2'),
  ('11111111-1111-4111-8111-111111111104', 2, '2'),
  ('11111111-1111-4111-8111-111111111104', 3, 'LIBRE'),
  ('11111111-1111-4111-8111-111111111104', 4, '12'),
  ('11111111-1111-4111-8111-111111111104', 5, '12'),
  ('11111111-1111-4111-8111-111111111104', 6, '2')
) as v(employee_id, day_offset, shift_label)
where s.client_id = 'origen'
  and s.area = 'Salón'
  and s.week_start = date_trunc('week', current_date)::date
on conflict (schedule_id, employee_id, day) do update set
  shift_label = excluded.shift_label;

-- ------------------------------------------------------------
-- 5. Marcas de reloj demo para la semana actual
-- ------------------------------------------------------------
insert into public.clock_marks (
  client_id, employee_id, clock_user_id, marked_at, raw_line, source_file
)
select
  'origen',
  v.employee_id::uuid,
  v.clock_user_id,
  (
    (date_trunc('week', current_date)::date + v.day_offset) + v.mark_time
  )::timestamp at time zone 'America/Costa_Rica',
  concat(
    v.clock_user_id, E'\t',
    to_char(
      (date_trunc('week', current_date)::date + v.day_offset) + v.mark_time,
      'YYYY-MM-DD HH24:MI:SS'
    ),
    E'\t0\t1\t0\t0'
  ),
  'demo_attlog.dat'
from (values
  ('11111111-1111-4111-8111-111111111101', '901', 0, time '07:58:00'),
  ('11111111-1111-4111-8111-111111111101', '901', 0, time '17:04:00'),
  ('11111111-1111-4111-8111-111111111101', '901', 1, time '07:55:00'),
  ('11111111-1111-4111-8111-111111111101', '901', 1, time '17:01:00'),
  ('11111111-1111-4111-8111-111111111102', '902', 0, time '13:58:00'),
  ('11111111-1111-4111-8111-111111111102', '902', 0, time '22:03:00'),
  ('11111111-1111-4111-8111-111111111102', '902', 1, time '14:02:00'),
  ('11111111-1111-4111-8111-111111111102', '902', 1, time '22:00:00'),
  ('11111111-1111-4111-8111-111111111103', '903', 0, time '09:56:00'),
  ('11111111-1111-4111-8111-111111111103', '903', 0, time '18:02:00'),
  ('11111111-1111-4111-8111-111111111104', '904', 0, time '13:57:00'),
  ('11111111-1111-4111-8111-111111111104', '904', 0, time '22:01:00'),
  ('11111111-1111-4111-8111-111111111104', '904', 1, time '13:59:00'),
  ('11111111-1111-4111-8111-111111111104', '904', 1, time '22:02:00')
) as v(employee_id, clock_user_id, day_offset, mark_time)
on conflict (client_id, clock_user_id, marked_at) do nothing;

commit;
