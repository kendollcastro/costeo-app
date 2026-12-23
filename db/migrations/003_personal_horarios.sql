-- ============================================================
-- SiwaFood — 003: Personal y Horarios (Origen / Invu)
--
-- Extiende employees y agrega:
--   - employee_salaries: historial de salarios y CCSS con vigencia
--   - shift_catalog: catálogo editable de turnos por área
--   - schedules + schedule_entries: grilla semanal por área (lun–dom)
--   - clock_marks: marcas importadas del reloj ZKTeco (attlog.dat)
--
-- RLS:
--   - Salarios/CCSS: consultant, owner, manager, accountant (lectura)
--     y la propia persona (su ficha). kitchen_lead/floor_lead/staff no.
--   - Horarios: consultant/owner/manager todo; kitchen_lead edita Cocina;
--     floor_lead edita Salón; staff solo ve sus entradas publicadas.
--   - Marcas de reloj: administración y jefes de área; cada persona ve
--     sus propias marcas.
--
-- Idempotente. Ejecutar después de 002_endurecer_lectura_por_rol.sql.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ------------------------------------------------------------
-- 1. Extender employees (la tabla base viene de 001)
-- ------------------------------------------------------------
alter table public.employees
  add column if not exists display_name text,
  add column if not exists area text,
  add column if not exists hire_date date,
  add column if not exists end_date date,
  add column if not exists end_reason text,
  add column if not exists pay_type text not null default 'monthly',
  add column if not exists receives_service_charge boolean not null default false,
  add column if not exists meal_deduction boolean not null default false,
  add column if not exists clock_user_id text,
  add column if not exists notes text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'employees_pay_type_check'
      and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_pay_type_check
      check (pay_type in ('monthly','half_time','hourly','professional'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'employees_dates_check'
      and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_dates_check
      check (end_date is null or hire_date is null or end_date >= hire_date);
  end if;
end $$;

create unique index if not exists employees_client_clock_user_uidx
  on public.employees (client_id, clock_user_id)
  where clock_user_id is not null;

create index if not exists employees_client_area_idx
  on public.employees (client_id, area);

-- ------------------------------------------------------------
-- 2. Tablas nuevas
-- ------------------------------------------------------------
create table if not exists public.employee_salaries (
  id uuid primary key default uuid_generate_v4(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  ccss_reported_monthly numeric(12,2) not null default 0 check (ccss_reported_monthly >= 0),
  valid_from date not null,
  valid_to date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint employee_salaries_valid_range
    check (valid_to is null or valid_to >= valid_from),
  unique (employee_id, valid_from)
);

create table if not exists public.shift_catalog (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  area text not null,
  label text not null check (length(btrim(label)) > 0),
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, area, label)
);

create table if not exists public.schedules (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  area text not null,
  week_start date not null,
  status text not null default 'draft' check (status in ('draft','published')),
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, area, week_start),
  constraint schedules_week_start_monday
    check (date_part('isodow', week_start) = 1)
);

create table if not exists public.schedule_entries (
  id uuid primary key default uuid_generate_v4(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  day date not null,
  shift_label text not null default 'LIBRE',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (schedule_id, employee_id, day)
);

create table if not exists public.clock_marks (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,
  clock_user_id text not null,
  marked_at timestamptz not null,
  raw_line text,
  source_file text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, clock_user_id, marked_at)
);

create index if not exists idx_employee_salaries_employee
  on public.employee_salaries (employee_id, valid_from desc);
create index if not exists idx_shift_catalog_client_area
  on public.shift_catalog (client_id, area);
create index if not exists idx_schedules_client_area_week
  on public.schedules (client_id, area, week_start);
create index if not exists idx_schedule_entries_schedule
  on public.schedule_entries (schedule_id);
create index if not exists idx_schedule_entries_employee_day
  on public.schedule_entries (employee_id, day);
create index if not exists idx_clock_marks_client_marked
  on public.clock_marks (client_id, marked_at);
create index if not exists idx_clock_marks_employee
  on public.clock_marks (employee_id, marked_at);

alter table public.employee_salaries enable row level security;
alter table public.shift_catalog enable row level security;
alter table public.schedules enable row level security;
alter table public.schedule_entries enable row level security;
alter table public.clock_marks enable row level security;

-- ------------------------------------------------------------
-- 3. Helpers security definer
--
--    Evitan recursión de RLS entre schedules <-> schedule_entries
--    y permiten evaluar rol + área + client_id en una sola función.
-- ------------------------------------------------------------
create or replace function public.can_edit_schedule_area(p_client_id text, p_area text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager'])
        or (public.has_role(array['kitchen_lead']) and p_area = 'Cocina')
        or (public.has_role(array['floor_lead']) and p_area = 'Salón')
      )
    );
$$;

create or replace function public.can_view_schedule(p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.schedules s
    where s.id = p_schedule_id
      and (
        public.is_consultant()
        or (
          s.client_id = public.current_client_id()
          and (
            public.has_role(array['owner','manager'])
            or (public.has_role(array['kitchen_lead']) and s.area = 'Cocina')
            or (public.has_role(array['floor_lead']) and s.area = 'Salón')
            or (
              s.status = 'published'
              and exists (
                select 1
                from public.schedule_entries e
                where e.schedule_id = s.id
                  and e.employee_id = public.current_employee_id()
              )
            )
          )
        )
      )
  );
$$;

create or replace function public.can_edit_schedule(p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.schedules s
    where s.id = p_schedule_id
      and public.can_edit_schedule_area(s.client_id, s.area)
  );
$$;

create or replace function public.employee_belongs_to_schedule(
  p_employee_id uuid,
  p_schedule_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.employees e
    join public.schedules s on s.id = p_schedule_id
    where e.id = p_employee_id
      and e.client_id = s.client_id
  );
$$;

revoke all on function public.can_edit_schedule_area(text, text) from anon, authenticated;
revoke all on function public.can_view_schedule(uuid) from anon, authenticated;
revoke all on function public.can_edit_schedule(uuid) from anon, authenticated;
revoke all on function public.employee_belongs_to_schedule(uuid, uuid) from anon, authenticated;

grant execute on function public.can_edit_schedule_area(text, text) to authenticated;
grant execute on function public.can_view_schedule(uuid) to authenticated;
grant execute on function public.can_edit_schedule(uuid) to authenticated;
grant execute on function public.employee_belongs_to_schedule(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. RLS: employee_salaries
--    Lectura: consultant, owner, manager, accountant y el propio empleado.
--    Escritura: consultant, owner, manager.
-- ------------------------------------------------------------
drop policy if exists employee_salaries_select on public.employee_salaries;
create policy employee_salaries_select on public.employee_salaries
  for select using (
    public.is_consultant()
    or exists (
      select 1
      from public.employees e
      where e.id = employee_salaries.employee_id
        and e.client_id = public.current_client_id()
        and (
          public.has_role(array['owner','manager','accountant'])
          or e.user_id = auth.uid()
          or e.id = public.current_employee_id()
        )
    )
  );

drop policy if exists employee_salaries_insert on public.employee_salaries;
create policy employee_salaries_insert on public.employee_salaries
  for insert with check (
    public.is_consultant()
    or exists (
      select 1
      from public.employees e
      where e.id = employee_salaries.employee_id
        and e.client_id = public.current_client_id()
        and public.has_role(array['owner','manager'])
    )
  );

drop policy if exists employee_salaries_update on public.employee_salaries;
create policy employee_salaries_update on public.employee_salaries
  for update using (
    public.is_consultant()
    or exists (
      select 1
      from public.employees e
      where e.id = employee_salaries.employee_id
        and e.client_id = public.current_client_id()
        and public.has_role(array['owner','manager'])
    )
  )
  with check (
    public.is_consultant()
    or exists (
      select 1
      from public.employees e
      where e.id = employee_salaries.employee_id
        and e.client_id = public.current_client_id()
        and public.has_role(array['owner','manager'])
    )
  );

drop policy if exists employee_salaries_delete on public.employee_salaries;
create policy employee_salaries_delete on public.employee_salaries
  for delete using (
    public.is_consultant()
    or exists (
      select 1
      from public.employees e
      where e.id = employee_salaries.employee_id
        and e.client_id = public.current_client_id()
        and public.has_role(array['owner','manager'])
    )
  );

-- ------------------------------------------------------------
-- 5. RLS: shift_catalog
-- ------------------------------------------------------------
drop policy if exists shift_catalog_select on public.shift_catalog;
create policy shift_catalog_select on public.shift_catalog
  for select using (
    public.is_consultant()
    or client_id = public.current_client_id()
  );

drop policy if exists shift_catalog_insert on public.shift_catalog;
create policy shift_catalog_insert on public.shift_catalog
  for insert with check (public.can_edit_schedule_area(client_id, area));

drop policy if exists shift_catalog_update on public.shift_catalog;
create policy shift_catalog_update on public.shift_catalog
  for update using (public.can_edit_schedule_area(client_id, area))
  with check (public.can_edit_schedule_area(client_id, area));

drop policy if exists shift_catalog_delete on public.shift_catalog;
create policy shift_catalog_delete on public.shift_catalog
  for delete using (public.can_edit_schedule_area(client_id, area));

-- ------------------------------------------------------------
-- 6. RLS: schedules + schedule_entries
-- ------------------------------------------------------------
drop policy if exists schedules_select on public.schedules;
create policy schedules_select on public.schedules
  for select using (public.can_view_schedule(id));

drop policy if exists schedules_insert on public.schedules;
create policy schedules_insert on public.schedules
  for insert with check (public.can_edit_schedule_area(client_id, area));

drop policy if exists schedules_update on public.schedules;
create policy schedules_update on public.schedules
  for update using (public.can_edit_schedule(id))
  with check (public.can_edit_schedule_area(client_id, area));

drop policy if exists schedules_delete on public.schedules;
create policy schedules_delete on public.schedules
  for delete using (public.can_edit_schedule(id));

drop policy if exists schedule_entries_select on public.schedule_entries;
create policy schedule_entries_select on public.schedule_entries
  for select using (
    public.is_consultant()
    or (
      public.has_role(array['owner','manager','kitchen_lead','floor_lead'])
      and public.can_view_schedule(schedule_id)
    )
    or (
      public.has_role(array['staff'])
      and employee_id = public.current_employee_id()
      and exists (
        select 1
        from public.schedules s
        where s.id = schedule_entries.schedule_id
          and s.client_id = public.current_client_id()
          and s.status = 'published'
      )
    )
  );

drop policy if exists schedule_entries_insert on public.schedule_entries;
create policy schedule_entries_insert on public.schedule_entries
  for insert with check (
    public.can_edit_schedule(schedule_id)
    and public.employee_belongs_to_schedule(employee_id, schedule_id)
  );

drop policy if exists schedule_entries_update on public.schedule_entries;
create policy schedule_entries_update on public.schedule_entries
  for update using (public.can_edit_schedule(schedule_id))
  with check (
    public.can_edit_schedule(schedule_id)
    and public.employee_belongs_to_schedule(employee_id, schedule_id)
  );

drop policy if exists schedule_entries_delete on public.schedule_entries;
create policy schedule_entries_delete on public.schedule_entries
  for delete using (public.can_edit_schedule(schedule_id));

-- ------------------------------------------------------------
-- 7. RLS: clock_marks
-- ------------------------------------------------------------
drop policy if exists clock_marks_select on public.clock_marks;
create policy clock_marks_select on public.clock_marks
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager','kitchen_lead','floor_lead'])
        or employee_id = public.current_employee_id()
      )
    )
  );

drop policy if exists clock_marks_insert on public.clock_marks;
create policy clock_marks_insert on public.clock_marks
  for insert with check (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

drop policy if exists clock_marks_update on public.clock_marks;
create policy clock_marks_update on public.clock_marks
  for update using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  )
  with check (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

drop policy if exists clock_marks_delete on public.clock_marks;
create policy clock_marks_delete on public.clock_marks
  for delete using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

-- ------------------------------------------------------------
-- 8. Grants (RLS filtra filas)
-- ------------------------------------------------------------
revoke all on
  public.employee_salaries,
  public.shift_catalog,
  public.schedules,
  public.schedule_entries,
  public.clock_marks
from anon;

grant select, insert, update, delete on
  public.employee_salaries,
  public.shift_catalog,
  public.schedules,
  public.schedule_entries,
  public.clock_marks
to authenticated;
