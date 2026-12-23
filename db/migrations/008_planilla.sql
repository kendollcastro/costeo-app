-- ============================================================
-- SiwaFood — 008: Planilla, CCSS, cuentas personales, vales,
-- aguinaldo y liquidaciones
--
-- La numeración continúa después de 007_servicio.sql (ya aplicada).
--
-- Crea:
--   - payroll_config (tasas CCSS y comida con vigencia por fecha)
--   - payroll_periods / payroll_lines (quincenas 1–15 y 16–fin)
--   - personal_accounts (consumos de empleados; importables de Invu)
--   - advances (vales)
--   - aguinaldo_runs / aguinaldo_lines
--   - settlements (liquidaciones con desglose)
--
-- Reglas:
--   - Quien registra no aprueba: solo owner aprueba planilla,
--     aguinaldo y liquidaciones.
--   - Un periodo aprobado/pagado queda inmutable; solo se registra
--     pago por persona y firma de boleta.
--   - Solo consultant/owner/manager registran pagos.
--   - Cuentas personales: floor_lead puede gestionarlas (además de
--     owner/manager/consultant); accountant solo lectura.
--   - Staff ve únicamente sus propias boletas aprobadas/pagadas.
--   - Cuentas personales importadas de Invu son idempotentes por
--     (client_id, external_id) y no se rebajan dos veces.
--
-- Idempotente. Ejecutar después de 007_servicio.sql.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ------------------------------------------------------------
-- 1. Tablas
-- ------------------------------------------------------------
create table if not exists public.payroll_config (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  ccss_employee_rate numeric(7,6) not null default 0.1083
    check (ccss_employee_rate >= 0 and ccss_employee_rate <= 1),
  ccss_employer_rate numeric(7,6) not null default 0.2683
    check (ccss_employer_rate >= 0 and ccss_employer_rate <= 1),
  meal_amount numeric(12,2) not null default 5000
    check (meal_amount >= 0),
  valid_from date not null,
  valid_to date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, valid_from),
  constraint payroll_config_valid_range
    check (valid_to is null or valid_to >= valid_from)
);

create table if not exists public.payroll_periods (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  pay_date date not null,
  status text not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, start_date, end_date),
  constraint payroll_periods_status_check
    check (status in ('draft', 'review', 'approved', 'paid')),
  constraint payroll_periods_dates_check
    check (end_date >= start_date),
  constraint payroll_periods_status_dates_check
    check (
      (status in ('draft', 'review') and approved_at is null and paid_at is null)
      or (status = 'approved' and approved_at is not null and paid_at is null)
      or (status = 'paid' and approved_at is not null and paid_at is not null)
    )
);

create unique index if not exists payroll_periods_id_client_uidx
  on public.payroll_periods (id, client_id);

create table if not exists public.payroll_lines (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  period_id uuid not null,
  employee_id uuid not null,
  days_worked numeric(6,2) not null default 15 check (days_worked >= 0),
  unpaid_days numeric(6,2) not null default 0 check (unpaid_days >= 0),
  holidays_worked numeric(6,2) not null default 0 check (holidays_worked >= 0),
  regular_hours numeric(8,2) not null default 0 check (regular_hours >= 0),
  overtime_hours numeric(8,2) not null default 0 check (overtime_hours >= 0),
  other_income numeric(14,2) not null default 0 check (other_income >= 0),
  regular_pay numeric(14,2) not null default 0,
  holiday_pay numeric(14,2) not null default 0,
  overtime_pay numeric(14,2) not null default 0,
  gross numeric(14,2) not null default 0 check (gross >= 0),
  ccss numeric(14,2) not null default 0 check (ccss >= 0),
  meal numeric(14,2) not null default 0 check (meal >= 0),
  personal_accounts numeric(14,2) not null default 0 check (personal_accounts >= 0),
  advances numeric(14,2) not null default 0 check (advances >= 0),
  other_deductions numeric(14,2) not null default 0 check (other_deductions >= 0),
  net numeric(14,2) not null default 0,
  notes text,
  personal_account_ids uuid[] not null default '{}'::uuid[],
  advance_ids uuid[] not null default '{}'::uuid[],
  employee_name text,
  payment_method text,
  paid_at timestamptz,
  signed boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_id, employee_id),
  constraint payroll_lines_period_fk
    foreign key (period_id, client_id)
    references public.payroll_periods(id, client_id) on delete cascade,
  constraint payroll_lines_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint payroll_lines_method_check
    check (payment_method is null or payment_method in ('cash', 'transfer', 'sinpe', 'check')),
  constraint payroll_lines_payment_pair_check
    check ((payment_method is null) = (paid_at is null))
);

create index if not exists idx_payroll_lines_period
  on public.payroll_lines (period_id);
create index if not exists idx_payroll_lines_client_employee
  on public.payroll_lines (client_id, employee_id);

create table if not exists public.personal_accounts (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  employee_id uuid not null,
  fecha date not null,
  descripcion text not null default '',
  monto numeric(14,2) not null check (monto > 0),
  estado text not null default 'pendiente',
  payroll_line_id uuid references public.payroll_lines(id) on delete set null,
  source text not null default 'manual',
  external_id text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint personal_accounts_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint personal_accounts_estado_check
    check (estado in ('pendiente', 'rebajado', 'pagado', 'gerencia')),
  constraint personal_accounts_source_check
    check (source in ('manual', 'invu'))
);

create unique index if not exists personal_accounts_invu_external_uidx
  on public.personal_accounts (client_id, external_id);
create index if not exists idx_personal_accounts_employee
  on public.personal_accounts (client_id, employee_id, fecha desc);
create index if not exists idx_personal_accounts_estado
  on public.personal_accounts (client_id, estado);

create table if not exists public.advances (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  employee_id uuid not null,
  fecha date not null,
  descripcion text not null default '',
  monto numeric(14,2) not null check (monto > 0),
  estado text not null default 'pendiente',
  payroll_line_id uuid references public.payroll_lines(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint advances_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint advances_estado_check
    check (estado in ('pendiente', 'rebajado'))
);

create index if not exists idx_advances_employee
  on public.advances (client_id, employee_id, fecha desc);
create index if not exists idx_advances_estado
  on public.advances (client_id, estado);

create table if not exists public.aguinaldo_runs (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  start_date date not null,
  end_date date not null,
  status text not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, year),
  constraint aguinaldo_runs_status_check
    check (status in ('draft', 'approved', 'paid')),
  constraint aguinaldo_runs_dates_check
    check (end_date >= start_date),
  constraint aguinaldo_runs_status_dates_check
    check (
      (status = 'draft' and approved_at is null and paid_at is null)
      or (status = 'approved' and approved_at is not null and paid_at is null)
      or (status = 'paid' and approved_at is not null and paid_at is not null)
    )
);

create unique index if not exists aguinaldo_runs_id_client_uidx
  on public.aguinaldo_runs (id, client_id);

create table if not exists public.aguinaldo_lines (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  run_id uuid not null,
  employee_id uuid not null,
  gross_total numeric(14,2) not null default 0 check (gross_total >= 0),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  detail jsonb not null default '[]'::jsonb,
  employee_name text,
  payment_method text,
  paid_at timestamptz,
  signed boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, employee_id),
  constraint aguinaldo_lines_run_fk
    foreign key (run_id, client_id)
    references public.aguinaldo_runs(id, client_id) on delete cascade,
  constraint aguinaldo_lines_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint aguinaldo_lines_method_check
    check (payment_method is null or payment_method in ('cash', 'transfer', 'sinpe', 'check')),
  constraint aguinaldo_lines_payment_pair_check
    check ((payment_method is null) = (paid_at is null))
);

create index if not exists idx_aguinaldo_lines_run
  on public.aguinaldo_lines (run_id);

create table if not exists public.settlements (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  employee_id uuid not null,
  termination_date date not null,
  reason text not null default 'renuncia',
  with_responsibility boolean not null default false,
  hire_date date,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  seniority_days integer not null default 0 check (seniority_days >= 0),
  pending_days numeric(6,2) not null default 0 check (pending_days >= 0),
  regular_hours numeric(8,2) not null default 0 check (regular_hours >= 0),
  overtime_hours numeric(8,2) not null default 0 check (overtime_hours >= 0),
  holidays_worked numeric(6,2) not null default 0 check (holidays_worked >= 0),
  aguinaldo_income numeric(14,2) not null default 0 check (aguinaldo_income >= 0),
  pending_salary numeric(14,2) not null default 0,
  vacation_days numeric(8,2) not null default 0,
  vacation_amount numeric(14,2) not null default 0,
  aguinaldo_amount numeric(14,2) not null default 0,
  notice_days numeric(6,2) not null default 0,
  notice_amount numeric(14,2) not null default 0,
  severance_days numeric(6,2) not null default 0,
  severance_amount numeric(14,2) not null default 0,
  other_income numeric(14,2) not null default 0,
  gross numeric(14,2) not null default 0,
  meal numeric(14,2) not null default 0,
  other_deductions numeric(14,2) not null default 0,
  net numeric(14,2) not null default 0,
  notes text,
  breakdown jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  payment_method text,
  signed boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlements_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint settlements_reason_check
    check (reason in ('renuncia', 'despido', 'mutuo_acuerdo', 'periodo_prueba', 'otro')),
  constraint settlements_status_check
    check (status in ('draft', 'approved', 'paid')),
  constraint settlements_method_check
    check (payment_method is null or payment_method in ('cash', 'transfer', 'sinpe', 'check')),
  constraint settlements_status_dates_check
    check (
      (status = 'draft' and approved_at is null and paid_at is null)
      or (status = 'approved' and approved_at is not null and paid_at is null)
      or (status = 'paid' and approved_at is not null and paid_at is not null and paid_at is not null)
    )
);

create index if not exists idx_settlements_client_employee
  on public.settlements (client_id, employee_id, termination_date desc);

alter table public.payroll_config enable row level security;
alter table public.payroll_periods enable row level security;
alter table public.payroll_lines enable row level security;
alter table public.personal_accounts enable row level security;
alter table public.advances enable row level security;
alter table public.aguinaldo_runs enable row level security;
alter table public.aguinaldo_lines enable row level security;
alter table public.settlements enable row level security;

-- Configuración inicial por cliente (tasas 2026).
insert into public.payroll_config (
  client_id, ccss_employee_rate, ccss_employer_rate, meal_amount, valid_from
)
select id, 0.1083, 0.2683, 5000, '2026-01-01'
from public.clients
on conflict (client_id, valid_from) do nothing;

-- ------------------------------------------------------------
-- 2. Helpers security definer
-- ------------------------------------------------------------
create or replace function public.can_view_payroll(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager', 'accountant'])
    );
$$;

create or replace function public.can_manage_payroll(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager'])
    );
$$;

create or replace function public.can_pay_payroll(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager'])
    );
$$;

create or replace function public.can_configure_payroll(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager'])
    );
$$;

create or replace function public.can_view_personal_accounts(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager', 'floor_lead', 'accountant'])
    );
$$;

create or replace function public.can_manage_personal_accounts(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner', 'manager', 'floor_lead'])
    );
$$;

create or replace function public.payroll_period_is_approved(p_period_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.payroll_periods pp
    where pp.id = p_period_id
      and pp.status in ('approved', 'paid')
  );
$$;

create or replace function public.employee_has_payroll_line(p_period_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.payroll_lines pl
    where pl.period_id = p_period_id
      and pl.employee_id = public.current_employee_id()
  );
$$;

create or replace function public.aguinaldo_run_is_approved(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.aguinaldo_runs ar
    where ar.id = p_run_id
      and ar.status in ('approved', 'paid')
  );
$$;

create or replace function public.employee_has_aguinaldo_line(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.aguinaldo_lines al
    where al.run_id = p_run_id
      and al.employee_id = public.current_employee_id()
  );
$$;

revoke all on function public.can_view_payroll(text) from public, anon, authenticated;
revoke all on function public.can_manage_payroll(text) from public, anon, authenticated;
revoke all on function public.can_pay_payroll(text) from public, anon, authenticated;
revoke all on function public.can_configure_payroll(text) from public, anon, authenticated;
revoke all on function public.can_view_personal_accounts(text) from public, anon, authenticated;
revoke all on function public.can_manage_personal_accounts(text) from public, anon, authenticated;
revoke all on function public.payroll_period_is_approved(uuid) from public, anon, authenticated;
revoke all on function public.employee_has_payroll_line(uuid) from public, anon, authenticated;
revoke all on function public.aguinaldo_run_is_approved(uuid) from public, anon, authenticated;
revoke all on function public.employee_has_aguinaldo_line(uuid) from public, anon, authenticated;

grant execute on function public.can_view_payroll(text) to authenticated;
grant execute on function public.can_manage_payroll(text) to authenticated;
grant execute on function public.can_pay_payroll(text) to authenticated;
grant execute on function public.can_configure_payroll(text) to authenticated;
grant execute on function public.can_view_personal_accounts(text) to authenticated;
grant execute on function public.can_manage_personal_accounts(text) to authenticated;
grant execute on function public.payroll_period_is_approved(uuid) to authenticated;
grant execute on function public.employee_has_payroll_line(uuid) to authenticated;
grant execute on function public.aguinaldo_run_is_approved(uuid) to authenticated;
grant execute on function public.employee_has_aguinaldo_line(uuid) to authenticated;

-- ------------------------------------------------------------
-- 3. Triggers de protección e integridad
-- ------------------------------------------------------------

-- 3.1 Periodo de planilla: transiciones draft/review → approved (owner) → paid.
create or replace function public.protect_payroll_period()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pending integer;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'review') then
      raise exception 'Una planilla debe crearse en borrador o revisión';
    end if;
    if new.approved_at is not null or new.paid_at is not null or new.approved_by is not null then
      raise exception 'Una planilla nueva no puede tener aprobación ni pago';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('approved', 'paid') then
      raise exception 'No se puede eliminar una planilla aprobada o pagada';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.client_id is distinct from old.client_id
       or new.start_date is distinct from old.start_date
       or new.end_date is distinct from old.end_date
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'No se pueden modificar los datos base del periodo de planilla';
    end if;

    if old.status = 'draft' then
      if new.status not in ('draft', 'review', 'approved') then
        raise exception 'Transición de planilla inválida: % → %', old.status, new.status;
      end if;
    elsif old.status = 'review' then
      if new.status not in ('draft', 'review', 'approved') then
        raise exception 'Transición de planilla inválida: % → %', old.status, new.status;
      end if;
    elsif old.status = 'approved' then
      if new.status not in ('approved', 'paid') then
        raise exception 'Transición de planilla inválida: % → %', old.status, new.status;
      end if;
      if new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at then
        raise exception 'La aprobación de la planilla no se puede modificar';
      end if;
    elsif old.status = 'paid' then
      if new.status <> 'paid'
         or new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at
         or new.paid_at is distinct from old.paid_at then
        raise exception 'La planilla pagada no se puede modificar';
      end if;
    end if;

    if new.status = 'approved' and old.status <> 'approved' then
      if not (
        new.client_id = public.current_client_id()
        and public.has_role(array['owner'])
      ) then
        raise exception 'Solo el owner puede aprobar la planilla';
      end if;
      if new.approved_at is null or new.approved_by is null then
        raise exception 'La aprobación debe registrar aprobador y fecha';
      end if;
    end if;

    if new.status in ('draft', 'review') and old.status in ('draft', 'review') then
      if new.approved_at is not null or new.paid_at is not null then
        raise exception 'Un borrador de planilla no puede tener aprobación ni pago';
      end if;
    end if;

    if new.status = 'paid' and old.status <> 'paid' then
      select count(*) into v_pending
      from public.payroll_lines
      where period_id = new.id
        and (paid_at is null or payment_method is null);
      if v_pending > 0 then
        raise exception 'La planilla no puede marcarse pagada con líneas pendientes';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_payroll_periods_protect on public.payroll_periods;
create trigger trg_payroll_periods_protect
  before insert or update or delete on public.payroll_periods
  for each row execute function public.protect_payroll_period();

-- 3.2 Líneas de planilla: inmutables tras aprobar; pago por persona y firma.
create or replace function public.protect_payroll_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_old_status text;
begin
  if tg_op = 'INSERT' then
    select status into v_status from public.payroll_periods where id = new.period_id;
    if v_status is null then
      raise exception 'Periodo de planilla no encontrado';
    end if;
    if v_status not in ('draft', 'review') then
      raise exception 'No se pueden agregar líneas a una planilla aprobada o pagada';
    end if;
    if new.payment_method is not null or new.paid_at is not null or new.signed then
      raise exception 'Una línea nueva no puede tener pago ni firma';
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    select status into v_status from public.payroll_periods where id = old.period_id;
    if v_status in ('approved', 'paid') then
      raise exception 'No se pueden eliminar líneas de una planilla aprobada o pagada';
    end if;
    return old;
  end if;

  select status into v_status from public.payroll_periods where id = new.period_id;
  select status into v_old_status from public.payroll_periods where id = old.period_id;

  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.period_id is distinct from old.period_id
     or new.employee_id is distinct from old.employee_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base de la línea de planilla';
  end if;

  if new.days_worked is distinct from old.days_worked
     or new.unpaid_days is distinct from old.unpaid_days
     or new.holidays_worked is distinct from old.holidays_worked
     or new.regular_hours is distinct from old.regular_hours
     or new.overtime_hours is distinct from old.overtime_hours
     or new.other_income is distinct from old.other_income
     or new.regular_pay is distinct from old.regular_pay
     or new.holiday_pay is distinct from old.holiday_pay
     or new.overtime_pay is distinct from old.overtime_pay
     or new.gross is distinct from old.gross
     or new.ccss is distinct from old.ccss
     or new.meal is distinct from old.meal
     or new.personal_accounts is distinct from old.personal_accounts
     or new.advances is distinct from old.advances
     or new.other_deductions is distinct from old.other_deductions
     or new.net is distinct from old.net
     or new.notes is distinct from old.notes
     or new.personal_account_ids is distinct from old.personal_account_ids
     or new.advance_ids is distinct from old.advance_ids
     or new.employee_name is distinct from old.employee_name then
    if v_status in ('approved', 'paid') or v_old_status in ('approved', 'paid') then
      raise exception 'No se pueden modificar montos de una planilla aprobada o pagada';
    end if;
  end if;

  if new.payment_method is distinct from old.payment_method
     or new.paid_at is distinct from old.paid_at then
    if v_status <> 'approved' then
      raise exception 'Solo se registra pago de una planilla aprobada';
    end if;
    if old.paid_at is not null or old.payment_method is not null then
      raise exception 'El pago de la línea ya fue registrado';
    end if;
    if new.payment_method is null or new.paid_at is null then
      raise exception 'El método y la fecha de pago deben registrarse juntos';
    end if;
  end if;

  if new.signed is distinct from old.signed and v_status = 'draft' then
    raise exception 'No se puede firmar una boleta de planilla no aprobada';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_payroll_lines_protect on public.payroll_lines;
create trigger trg_payroll_lines_protect
  before insert or update or delete on public.payroll_lines
  for each row execute function public.protect_payroll_line();

-- 3.3 Cuando todas las líneas están pagadas, la planilla pasa a `paid`.
create or replace function public.sync_payroll_period_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_pending integer;
begin
  if new.paid_at is null or new.payment_method is null then
    return new;
  end if;

  select status into v_status from public.payroll_periods where id = new.period_id;
  if v_status is distinct from 'approved' then
    return new;
  end if;

  select count(*) into v_pending
  from public.payroll_lines
  where period_id = new.period_id
    and (paid_at is null or payment_method is null);

  if v_pending = 0 then
    update public.payroll_periods
    set status = 'paid', paid_at = now()
    where id = new.period_id
      and status = 'approved';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_payroll_lines_sync_paid on public.payroll_lines;
create trigger trg_payroll_lines_sync_paid
  after update of paid_at, payment_method on public.payroll_lines
  for each row execute function public.sync_payroll_period_paid();

-- 3.4 Cuentas personales: no se editan montos ya rebajados/pagados ni se borran si están ligados.
create or replace function public.protect_personal_account()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.payroll_line_id is not null or old.estado in ('rebajado', 'pagado') then
      raise exception 'No se puede eliminar una cuenta personal ya rebajada o pagada';
    end if;
    return old;
  end if;

  if new.client_id is distinct from old.client_id
     or new.employee_id is distinct from old.employee_id
     or new.fecha is distinct from old.fecha
     or new.descripcion is distinct from old.descripcion
     or new.monto is distinct from old.monto
     or new.source is distinct from old.source
     or new.external_id is distinct from old.external_id then
    if old.estado in ('rebajado', 'pagado') then
      raise exception 'No se puede modificar una cuenta personal ya rebajada o pagada';
    end if;
  end if;

  if old.estado = 'rebajado' and new.estado not in ('rebajado', 'pagado') then
    raise exception 'Una cuenta personal rebajada no puede volver a pendiente';
  end if;

  if old.estado = 'pagado' and new.estado <> 'pagado' then
    raise exception 'Una cuenta personal pagada no puede cambiar de estado';
  end if;

  if old.payroll_line_id is not null
     and new.payroll_line_id is distinct from old.payroll_line_id then
    raise exception 'No se puede desvincular una cuenta personal de su planilla';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_personal_accounts_protect on public.personal_accounts;
create trigger trg_personal_accounts_protect
  before update or delete on public.personal_accounts
  for each row execute function public.protect_personal_account();

-- 3.5 Vales: no se editan montos ya rebajados.
create or replace function public.protect_advance()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.payroll_line_id is not null or old.estado = 'rebajado' then
      raise exception 'No se puede eliminar un vale ya rebajado';
    end if;
    return old;
  end if;

  if (new.client_id is distinct from old.client_id
      or new.employee_id is distinct from old.employee_id
      or new.fecha is distinct from old.fecha
      or new.descripcion is distinct from old.descripcion
      or new.monto is distinct from old.monto)
     and old.estado = 'rebajado' then
    raise exception 'No se puede modificar un vale ya rebajado';
  end if;

  if old.estado = 'rebajado' and new.estado <> 'rebajado' then
    raise exception 'Un vale rebajado no puede volver a pendiente';
  end if;

  if old.payroll_line_id is not null
     and new.payroll_line_id is distinct from old.payroll_line_id then
    raise exception 'No se puede desvincular un vale de su planilla';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_advances_protect on public.advances;
create trigger trg_advances_protect
  before update or delete on public.advances
  for each row execute function public.protect_advance();

-- 3.6 Corrida de aguinaldo: draft → approved (owner) → paid.
create or replace function public.protect_aguinaldo_run()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pending integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Una corrida de aguinaldo debe crearse en borrador';
    end if;
    if new.approved_at is not null or new.paid_at is not null or new.approved_by is not null then
      raise exception 'Una corrida nueva no puede tener aprobación ni pago';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('approved', 'paid') then
      raise exception 'No se puede eliminar una corrida de aguinaldo aprobada o pagada';
    end if;
    return old;
  end if;

  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.year is distinct from old.year
     or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base de la corrida de aguinaldo';
  end if;

  if old.status = 'draft' then
    if new.status not in ('draft', 'approved') then
      raise exception 'Transición de aguinaldo inválida: % → %', old.status, new.status;
    end if;
  elsif old.status = 'approved' then
    if new.status not in ('approved', 'paid') then
      raise exception 'Transición de aguinaldo inválida: % → %', old.status, new.status;
    end if;
    if new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at then
      raise exception 'La aprobación del aguinaldo no se puede modificar';
    end if;
  elsif old.status = 'paid' then
    if new.status <> 'paid'
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.paid_at is distinct from old.paid_at then
      raise exception 'La corrida de aguinaldo pagada no se puede modificar';
    end if;
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    if not (new.client_id = public.current_client_id() and public.has_role(array['owner'])) then
      raise exception 'Solo el owner puede aprobar el aguinaldo';
    end if;
    if new.approved_at is null or new.approved_by is null then
      raise exception 'La aprobación debe registrar aprobador y fecha';
    end if;
  end if;

  if new.status = 'paid' and old.status <> 'paid' then
    select count(*) into v_pending
    from public.aguinaldo_lines
    where run_id = new.id
      and (paid_at is null or payment_method is null);
    if v_pending > 0 then
      raise exception 'El aguinaldo no puede marcarse pagado con líneas pendientes';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_aguinaldo_runs_protect on public.aguinaldo_runs;
create trigger trg_aguinaldo_runs_protect
  before insert or update or delete on public.aguinaldo_runs
  for each row execute function public.protect_aguinaldo_run();

-- 3.7 Líneas de aguinaldo.
create or replace function public.protect_aguinaldo_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_old_status text;
begin
  if tg_op = 'INSERT' then
    select status into v_status from public.aguinaldo_runs where id = new.run_id;
    if v_status is null then raise exception 'Corrida de aguinaldo no encontrada'; end if;
    if v_status not in ('draft') then
      raise exception 'No se pueden agregar líneas a un aguinaldo aprobado o pagado';
    end if;
    if new.payment_method is not null or new.paid_at is not null or new.signed then
      raise exception 'Una línea nueva de aguinaldo no puede tener pago ni firma';
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    select status into v_status from public.aguinaldo_runs where id = old.run_id;
    if v_status in ('approved', 'paid') then
      raise exception 'No se pueden eliminar líneas de un aguinaldo aprobado o pagado';
    end if;
    return old;
  end if;

  select status into v_status from public.aguinaldo_runs where id = new.run_id;
  select status into v_old_status from public.aguinaldo_runs where id = old.run_id;

  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.run_id is distinct from old.run_id
     or new.employee_id is distinct from old.employee_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base de la línea de aguinaldo';
  end if;

  if new.gross_total is distinct from old.gross_total
     or new.amount is distinct from old.amount
     or new.detail is distinct from old.detail
     or new.employee_name is distinct from old.employee_name then
    if v_status in ('approved', 'paid') or v_old_status in ('approved', 'paid') then
      raise exception 'No se pueden modificar montos de un aguinaldo aprobado o pagado';
    end if;
  end if;

  if new.payment_method is distinct from old.payment_method
     or new.paid_at is distinct from old.paid_at then
    if v_status <> 'approved' then
      raise exception 'Solo se registra pago de un aguinaldo aprobado';
    end if;
    if old.paid_at is not null or old.payment_method is not null then
      raise exception 'El pago de la línea de aguinaldo ya fue registrado';
    end if;
    if new.payment_method is null or new.paid_at is null then
      raise exception 'El método y la fecha de pago deben registrarse juntos';
    end if;
  end if;

  if new.signed is distinct from old.signed and v_status = 'draft' then
    raise exception 'No se puede firmar una boleta de aguinaldo no aprobada';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_aguinaldo_lines_protect on public.aguinaldo_lines;
create trigger trg_aguinaldo_lines_protect
  before insert or update or delete on public.aguinaldo_lines
  for each row execute function public.protect_aguinaldo_line();

-- 3.8 Al pagar todas las líneas del aguinaldo, la corrida pasa a `paid`.
create or replace function public.sync_aguinaldo_run_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_pending integer;
begin
  if new.paid_at is null or new.payment_method is null then
    return new;
  end if;
  select status into v_status from public.aguinaldo_runs where id = new.run_id;
  if v_status is distinct from 'approved' then return new; end if;

  select count(*) into v_pending
  from public.aguinaldo_lines
  where run_id = new.run_id
    and (paid_at is null or payment_method is null);

  if v_pending = 0 then
    update public.aguinaldo_runs
    set status = 'paid', paid_at = now()
    where id = new.run_id and status = 'approved';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_aguinaldo_lines_sync_paid on public.aguinaldo_lines;
create trigger trg_aguinaldo_lines_sync_paid
  after update of paid_at, payment_method on public.aguinaldo_lines
  for each row execute function public.sync_aguinaldo_run_paid();

-- 3.9 Liquidaciones: inmutable tras aprobar; pago único con método.
create or replace function public.protect_settlement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Una liquidación debe crearse en borrador';
    end if;
    if new.approved_at is not null or new.paid_at is not null
       or new.approved_by is not null or new.payment_method is not null then
      raise exception 'Una liquidación nueva no puede tener aprobación ni pago';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('approved', 'paid') then
      raise exception 'No se puede eliminar una liquidación aprobada o pagada';
    end if;
    return old;
  end if;

  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.employee_id is distinct from old.employee_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base de la liquidación';
  end if;

  if old.status in ('approved', 'paid') then
    if new.termination_date is distinct from old.termination_date
       or new.reason is distinct from old.reason
       or new.with_responsibility is distinct from old.with_responsibility
       or new.hire_date is distinct from old.hire_date
       or new.monthly_salary is distinct from old.monthly_salary
       or new.seniority_days is distinct from old.seniority_days
       or new.pending_days is distinct from old.pending_days
       or new.regular_hours is distinct from old.regular_hours
       or new.overtime_hours is distinct from old.overtime_hours
       or new.holidays_worked is distinct from old.holidays_worked
       or new.aguinaldo_income is distinct from old.aguinaldo_income
       or new.pending_salary is distinct from old.pending_salary
       or new.vacation_days is distinct from old.vacation_days
       or new.vacation_amount is distinct from old.vacation_amount
       or new.aguinaldo_amount is distinct from old.aguinaldo_amount
       or new.notice_days is distinct from old.notice_days
       or new.notice_amount is distinct from old.notice_amount
       or new.severance_days is distinct from old.severance_days
       or new.severance_amount is distinct from old.severance_amount
       or new.other_income is distinct from old.other_income
       or new.gross is distinct from old.gross
       or new.meal is distinct from old.meal
       or new.other_deductions is distinct from old.other_deductions
       or new.net is distinct from old.net
       or new.notes is distinct from old.notes
       or new.breakdown is distinct from old.breakdown then
      raise exception 'No se pueden modificar los montos de una liquidación aprobada o pagada';
    end if;
  end if;

  if old.status = 'draft' then
    if new.status not in ('draft', 'approved') then
      raise exception 'Transición de liquidación inválida: % → %', old.status, new.status;
    end if;
  elsif old.status = 'approved' then
    if new.status not in ('approved', 'paid') then
      raise exception 'Transición de liquidación inválida: % → %', old.status, new.status;
    end if;
    if new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at then
      raise exception 'La aprobación de la liquidación no se puede modificar';
    end if;
  elsif old.status = 'paid' then
    if new.status <> 'paid'
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.paid_at is distinct from old.paid_at
       or new.payment_method is distinct from old.payment_method then
      raise exception 'La liquidación pagada no se puede modificar';
    end if;
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    if not (new.client_id = public.current_client_id() and public.has_role(array['owner'])) then
      raise exception 'Solo el owner puede aprobar una liquidación';
    end if;
    if new.approved_at is null or new.approved_by is null then
      raise exception 'La aprobación debe registrar aprobador y fecha';
    end if;
  end if;

  if new.status = 'paid' and old.status <> 'paid' then
    if new.paid_at is null or new.payment_method is null then
      raise exception 'El pago de la liquidación requiere método y fecha';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_settlements_protect on public.settlements;
create trigger trg_settlements_protect
  before insert or update or delete on public.settlements
  for each row execute function public.protect_settlement();

revoke all on function public.protect_payroll_period() from public, anon, authenticated;
revoke all on function public.protect_payroll_line() from public, anon, authenticated;
revoke all on function public.sync_payroll_period_paid() from public, anon, authenticated;
revoke all on function public.protect_personal_account() from public, anon, authenticated;
revoke all on function public.protect_advance() from public, anon, authenticated;
revoke all on function public.protect_aguinaldo_run() from public, anon, authenticated;
revoke all on function public.protect_aguinaldo_line() from public, anon, authenticated;
revoke all on function public.sync_aguinaldo_run_paid() from public, anon, authenticated;
revoke all on function public.protect_settlement() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 4. RPCs
-- ------------------------------------------------------------

-- 4.1 Aprobar planilla (solo owner). Marca cuentas personales y vales como rebajados.
create or replace function public.approve_payroll_period(p_period_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period public.payroll_periods%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_lines integer;
  v_total_net numeric(14,2);
  v_line record;
begin
  if v_uid is null then raise exception 'Sesión requerida'; end if;

  select * into v_period
  from public.payroll_periods
  where id = p_period_id
  for update;

  if not found then raise exception 'Periodo de planilla no encontrado'; end if;

  if not (v_period.client_id = public.current_client_id() and public.has_role(array['owner'])) then
    raise exception 'Solo el owner puede aprobar la planilla';
  end if;

  if v_period.status not in ('draft', 'review') then
    raise exception 'La planilla ya está aprobada o pagada';
  end if;

  select count(*), coalesce(sum(net), 0)
  into v_lines, v_total_net
  from public.payroll_lines
  where period_id = p_period_id;

  if v_lines = 0 then
    raise exception 'La planilla no tiene líneas para aprobar';
  end if;

  update public.payroll_periods
  set status = 'approved',
      approved_by = v_uid,
      approved_at = v_now
  where id = p_period_id;

  for v_line in
    select id, employee_id, personal_account_ids, advance_ids, period_id
    from public.payroll_lines
    where period_id = p_period_id
  loop
    if coalesce(cardinality(v_line.personal_account_ids), 0) > 0 then
      update public.personal_accounts
      set estado = 'rebajado', payroll_line_id = v_line.id
      where client_id = v_period.client_id
        and employee_id = v_line.employee_id
        and id = any(v_line.personal_account_ids)
        and estado = 'pendiente';
    end if;
    if coalesce(cardinality(v_line.advance_ids), 0) > 0 then
      update public.advances
      set estado = 'rebajado', payroll_line_id = v_line.id
      where client_id = v_period.client_id
        and employee_id = v_line.employee_id
        and id = any(v_line.advance_ids)
        and estado = 'pendiente';
    end if;
  end loop;

  return jsonb_build_object(
    'period_id', p_period_id,
    'status', 'approved',
    'approved_at', v_now,
    'lines', v_lines,
    'total_net', round(v_total_net, 2)
  );
end;
$$;

-- 4.2 Registrar pago de una línea (por persona).
create or replace function public.register_payroll_line_payment(
  p_line_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_line public.payroll_lines%rowtype;
  v_period public.payroll_periods%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_period_status text;
  v_paid_at timestamptz;
begin
  if v_uid is null then raise exception 'Sesión requerida'; end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'sinpe', 'check') then
    raise exception 'Método de pago inválido';
  end if;

  select * into v_line from public.payroll_lines where id = p_line_id for update;
  if not found then raise exception 'Línea de planilla no encontrada'; end if;

  select * into v_period from public.payroll_periods where id = v_line.period_id for update;
  if not found then raise exception 'Periodo de planilla no encontrado'; end if;

  if not (
    public.is_consultant()
    or (v_period.client_id = public.current_client_id()
        and public.has_role(array['owner', 'manager']))
  ) then
    raise exception 'No autorizado para registrar pagos de planilla';
  end if;

  if v_period.status = 'draft' or v_period.status = 'review' then
    raise exception 'La planilla debe estar aprobada antes de registrar pagos';
  end if;
  if v_period.status = 'paid' then
    raise exception 'La planilla ya fue pagada';
  end if;
  if v_line.paid_at is not null or v_line.payment_method is not null then
    raise exception 'El pago de esta línea ya fue registrado';
  end if;

  update public.payroll_lines
  set payment_method = p_method, paid_at = v_now
  where id = p_line_id;

  select status, paid_at into v_period_status, v_paid_at
  from public.payroll_periods where id = v_line.period_id;

  return jsonb_build_object(
    'line_id', p_line_id,
    'period_id', v_line.period_id,
    'period_status', v_period_status,
    'period_paid_at', v_paid_at,
    'method', p_method,
    'paid_at', v_now
  );
end;
$$;

-- 4.3 Aprobar corrida de aguinaldo (solo owner).
create or replace function public.approve_aguinaldo_run(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.aguinaldo_runs%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_lines integer;
  v_total numeric(14,2);
begin
  if v_uid is null then raise exception 'Sesión requerida'; end if;

  select * into v_run from public.aguinaldo_runs where id = p_run_id for update;
  if not found then raise exception 'Corrida de aguinaldo no encontrada'; end if;

  if not (v_run.client_id = public.current_client_id() and public.has_role(array['owner'])) then
    raise exception 'Solo el owner puede aprobar el aguinaldo';
  end if;
  if v_run.status <> 'draft' then
    raise exception 'La corrida de aguinaldo ya está aprobada o pagada';
  end if;

  select count(*), coalesce(sum(amount), 0) into v_lines, v_total
  from public.aguinaldo_lines where run_id = p_run_id;
  if v_lines = 0 then raise exception 'La corrida no tiene líneas para aprobar'; end if;

  update public.aguinaldo_runs
  set status = 'approved', approved_by = v_uid, approved_at = v_now
  where id = p_run_id;

  return jsonb_build_object(
    'run_id', p_run_id,
    'status', 'approved',
    'approved_at', v_now,
    'lines', v_lines,
    'total', round(v_total, 2)
  );
end;
$$;

-- 4.4 Registrar pago de una línea de aguinaldo.
create or replace function public.register_aguinaldo_line_payment(
  p_line_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_line public.aguinaldo_lines%rowtype;
  v_run public.aguinaldo_runs%rowtype;
  v_now timestamptz := now();
  v_run_status text;
  v_run_paid_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'sinpe', 'check') then
    raise exception 'Método de pago inválido';
  end if;

  select * into v_line from public.aguinaldo_lines where id = p_line_id for update;
  if not found then raise exception 'Línea de aguinaldo no encontrada'; end if;
  select * into v_run from public.aguinaldo_runs where id = v_line.run_id for update;
  if not found then raise exception 'Corrida de aguinaldo no encontrada'; end if;

  if not (
    public.is_consultant()
    or (v_run.client_id = public.current_client_id()
        and public.has_role(array['owner', 'manager']))
  ) then
    raise exception 'No autorizado para registrar pagos de aguinaldo';
  end if;

  if v_run.status <> 'approved' then
    raise exception 'El aguinaldo debe estar aprobado antes de registrar el pago';
  end if;
  if v_line.paid_at is not null or v_line.payment_method is not null then
    raise exception 'El pago de esta línea ya fue registrado';
  end if;

  update public.aguinaldo_lines
  set payment_method = p_method, paid_at = v_now
  where id = p_line_id;

  select status, paid_at into v_run_status, v_run_paid_at
  from public.aguinaldo_runs where id = v_line.run_id;

  return jsonb_build_object(
    'line_id', p_line_id,
    'run_id', v_line.run_id,
    'run_status', v_run_status,
    'run_paid_at', v_run_paid_at,
    'method', p_method,
    'paid_at', v_now
  );
end;
$$;

-- 4.5 Aprobar liquidación (solo owner).
create or replace function public.approve_settlement(p_settlement_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.settlements%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_uid is null then raise exception 'Sesión requerida'; end if;
  select * into v_row from public.settlements where id = p_settlement_id for update;
  if not found then raise exception 'Liquidación no encontrada'; end if;

  if not (v_row.client_id = public.current_client_id() and public.has_role(array['owner'])) then
    raise exception 'Solo el owner puede aprobar una liquidación';
  end if;
  if v_row.status <> 'draft' then
    raise exception 'La liquidación ya está aprobada o pagada';
  end if;

  update public.settlements
  set status = 'approved', approved_by = v_uid, approved_at = v_now
  where id = p_settlement_id;

  return jsonb_build_object(
    'settlement_id', p_settlement_id,
    'status', 'approved',
    'approved_at', v_now
  );
end;
$$;

-- 4.6 Registrar pago de liquidación.
create or replace function public.register_settlement_payment(
  p_settlement_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.settlements%rowtype;
  v_now timestamptz := now();
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'sinpe', 'check') then
    raise exception 'Método de pago inválido';
  end if;

  select * into v_row from public.settlements where id = p_settlement_id for update;
  if not found then raise exception 'Liquidación no encontrada'; end if;

  if not (
    public.is_consultant()
    or (v_row.client_id = public.current_client_id()
        and public.has_role(array['owner', 'manager']))
  ) then
    raise exception 'No autorizado para registrar pagos de liquidaciones';
  end if;
  if v_row.status <> 'approved' then
    raise exception 'La liquidación debe estar aprobada antes de registrar el pago';
  end if;

  update public.settlements
  set status = 'paid', paid_at = v_now, payment_method = p_method
  where id = p_settlement_id;

  return jsonb_build_object(
    'settlement_id', p_settlement_id,
    'status', 'paid',
    'paid_at', v_now,
    'method', p_method
  );
end;
$$;

revoke all on function public.approve_payroll_period(uuid) from public, anon, authenticated;
revoke all on function public.register_payroll_line_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.approve_aguinaldo_run(uuid) from public, anon, authenticated;
revoke all on function public.register_aguinaldo_line_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.approve_settlement(uuid) from public, anon, authenticated;
revoke all on function public.register_settlement_payment(uuid, text) from public, anon, authenticated;

grant execute on function public.approve_payroll_period(uuid) to authenticated, service_role;
grant execute on function public.register_payroll_line_payment(uuid, text) to authenticated, service_role;
grant execute on function public.approve_aguinaldo_run(uuid) to authenticated, service_role;
grant execute on function public.register_aguinaldo_line_payment(uuid, text) to authenticated, service_role;
grant execute on function public.approve_settlement(uuid) to authenticated, service_role;
grant execute on function public.register_settlement_payment(uuid, text) to authenticated, service_role;

-- ------------------------------------------------------------
-- 5. RLS
-- ------------------------------------------------------------

-- payroll_config: lectura administración; edición settings/owner/manager.
drop policy if exists payroll_config_select on public.payroll_config;
create policy payroll_config_select on public.payroll_config
  for select using (
    public.can_view_payroll(client_id)
    or (client_id = public.current_client_id() and public.has_role(array['floor_lead']))
  );
drop policy if exists payroll_config_insert on public.payroll_config;
create policy payroll_config_insert on public.payroll_config
  for insert with check (public.can_configure_payroll(client_id));
drop policy if exists payroll_config_update on public.payroll_config;
create policy payroll_config_update on public.payroll_config
  for update using (public.can_configure_payroll(client_id))
  with check (public.can_configure_payroll(client_id));
drop policy if exists payroll_config_delete on public.payroll_config;
create policy payroll_config_delete on public.payroll_config
  for delete using (public.can_configure_payroll(client_id));

-- payroll_periods
drop policy if exists payroll_periods_select on public.payroll_periods;
create policy payroll_periods_select on public.payroll_periods
  for select using (
    public.can_view_payroll(client_id)
    or (
      client_id = public.current_client_id()
      and status in ('approved', 'paid')
      and public.employee_has_payroll_line(id)
    )
  );
drop policy if exists payroll_periods_insert on public.payroll_periods;
create policy payroll_periods_insert on public.payroll_periods
  for insert with check (public.can_manage_payroll(client_id));
drop policy if exists payroll_periods_update on public.payroll_periods;
create policy payroll_periods_update on public.payroll_periods
  for update using (public.can_manage_payroll(client_id))
  with check (public.can_manage_payroll(client_id));
drop policy if exists payroll_periods_delete on public.payroll_periods;
create policy payroll_periods_delete on public.payroll_periods
  for delete using (public.can_manage_payroll(client_id));

-- payroll_lines
drop policy if exists payroll_lines_select on public.payroll_lines;
create policy payroll_lines_select on public.payroll_lines
  for select using (
    public.can_view_payroll(client_id)
    or (
      client_id = public.current_client_id()
      and employee_id = public.current_employee_id()
      and public.payroll_period_is_approved(period_id)
    )
  );
drop policy if exists payroll_lines_insert on public.payroll_lines;
create policy payroll_lines_insert on public.payroll_lines
  for insert with check (public.can_manage_payroll(client_id));
drop policy if exists payroll_lines_update on public.payroll_lines;
create policy payroll_lines_update on public.payroll_lines
  for update using (public.can_manage_payroll(client_id))
  with check (public.can_manage_payroll(client_id));
drop policy if exists payroll_lines_delete on public.payroll_lines;
create policy payroll_lines_delete on public.payroll_lines
  for delete using (public.can_manage_payroll(client_id));

-- personal_accounts
drop policy if exists personal_accounts_select on public.personal_accounts;
create policy personal_accounts_select on public.personal_accounts
  for select using (public.can_view_personal_accounts(client_id));
drop policy if exists personal_accounts_insert on public.personal_accounts;
create policy personal_accounts_insert on public.personal_accounts
  for insert with check (public.can_manage_personal_accounts(client_id));
drop policy if exists personal_accounts_update on public.personal_accounts;
create policy personal_accounts_update on public.personal_accounts
  for update using (public.can_manage_personal_accounts(client_id))
  with check (public.can_manage_personal_accounts(client_id));
drop policy if exists personal_accounts_delete on public.personal_accounts;
create policy personal_accounts_delete on public.personal_accounts
  for delete using (public.can_manage_personal_accounts(client_id));

-- advances
drop policy if exists advances_select on public.advances;
create policy advances_select on public.advances
  for select using (public.can_view_personal_accounts(client_id));
drop policy if exists advances_insert on public.advances;
create policy advances_insert on public.advances
  for insert with check (public.can_manage_personal_accounts(client_id));
drop policy if exists advances_update on public.advances;
create policy advances_update on public.advances
  for update using (public.can_manage_personal_accounts(client_id))
  with check (public.can_manage_personal_accounts(client_id));
drop policy if exists advances_delete on public.advances;
create policy advances_delete on public.advances
  for delete using (public.can_manage_personal_accounts(client_id));

-- aguinaldo_runs
drop policy if exists aguinaldo_runs_select on public.aguinaldo_runs;
create policy aguinaldo_runs_select on public.aguinaldo_runs
  for select using (
    public.can_view_payroll(client_id)
    or (
      client_id = public.current_client_id()
      and status in ('approved', 'paid')
      and public.employee_has_aguinaldo_line(id)
    )
  );
drop policy if exists aguinaldo_runs_insert on public.aguinaldo_runs;
create policy aguinaldo_runs_insert on public.aguinaldo_runs
  for insert with check (public.can_manage_payroll(client_id));
drop policy if exists aguinaldo_runs_update on public.aguinaldo_runs;
create policy aguinaldo_runs_update on public.aguinaldo_runs
  for update using (public.can_manage_payroll(client_id))
  with check (public.can_manage_payroll(client_id));
drop policy if exists aguinaldo_runs_delete on public.aguinaldo_runs;
create policy aguinaldo_runs_delete on public.aguinaldo_runs
  for delete using (public.can_manage_payroll(client_id));

-- aguinaldo_lines
drop policy if exists aguinaldo_lines_select on public.aguinaldo_lines;
create policy aguinaldo_lines_select on public.aguinaldo_lines
  for select using (
    public.can_view_payroll(client_id)
    or (
      client_id = public.current_client_id()
      and employee_id = public.current_employee_id()
      and public.aguinaldo_run_is_approved(run_id)
    )
  );
drop policy if exists aguinaldo_lines_insert on public.aguinaldo_lines;
create policy aguinaldo_lines_insert on public.aguinaldo_lines
  for insert with check (public.can_manage_payroll(client_id));
drop policy if exists aguinaldo_lines_update on public.aguinaldo_lines;
create policy aguinaldo_lines_update on public.aguinaldo_lines
  for update using (public.can_manage_payroll(client_id))
  with check (public.can_manage_payroll(client_id));
drop policy if exists aguinaldo_lines_delete on public.aguinaldo_lines;
create policy aguinaldo_lines_delete on public.aguinaldo_lines
  for delete using (public.can_manage_payroll(client_id));

-- settlements
drop policy if exists settlements_select on public.settlements;
create policy settlements_select on public.settlements
  for select using (
    public.can_view_payroll(client_id)
    or (
      client_id = public.current_client_id()
      and employee_id = public.current_employee_id()
      and status in ('approved', 'paid')
    )
  );
drop policy if exists settlements_insert on public.settlements;
create policy settlements_insert on public.settlements
  for insert with check (public.can_manage_payroll(client_id));
drop policy if exists settlements_update on public.settlements;
create policy settlements_update on public.settlements
  for update using (public.can_manage_payroll(client_id))
  with check (public.can_manage_payroll(client_id));
drop policy if exists settlements_delete on public.settlements;
create policy settlements_delete on public.settlements
  for delete using (public.can_manage_payroll(client_id));

-- ------------------------------------------------------------
-- 6. Grants (RLS filtra filas)
-- ------------------------------------------------------------
revoke all on
  public.payroll_config,
  public.payroll_periods,
  public.payroll_lines,
  public.personal_accounts,
  public.advances,
  public.aguinaldo_runs,
  public.aguinaldo_lines,
  public.settlements
from anon, authenticated;

grant select on
  public.payroll_config,
  public.payroll_periods,
  public.payroll_lines,
  public.personal_accounts,
  public.advances,
  public.aguinaldo_runs,
  public.aguinaldo_lines,
  public.settlements
to authenticated;

grant insert, update, delete on
  public.payroll_config,
  public.payroll_periods,
  public.payroll_lines,
  public.personal_accounts,
  public.advances,
  public.aguinaldo_runs,
  public.aguinaldo_lines,
  public.settlements
to authenticated;

grant all on
  public.payroll_config,
  public.payroll_periods,
  public.payroll_lines,
  public.personal_accounts,
  public.advances,
  public.aguinaldo_runs,
  public.aguinaldo_lines,
  public.settlements
to service_role;
