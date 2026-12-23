-- ============================================================
-- SiwaFood — 007: 10% de servicio e integración Invu
--
-- Crea:
--   - service_charge_daily: servicio diario sincronizado desde Invu
--   - service_config: porcentajes de reparto salón/cocina (80/20)
--   - service_attendance: asistencia diaria, sin goce y % de apoyo
--   - service_periods: periodos semanales martes → lunes
--   - service_payouts: boletas/montos por persona del periodo aprobado
--
-- Reglas:
--   - Solo owner aprueba un periodo (approve_service_period).
--   - Un periodo aprobado/pagado congela servicio diario y asistencia.
--   - Solo consultant/owner/manager registran el pago del periodo.
--   - staff y kitchen_lead ven únicamente sus propios pagos.
--   - El cron diario 06:00 America/Costa_Rica (12:00 UTC) invoca la
--     Edge Function invu-sync por los últimos 10 días.
--
-- Idempotente. Ejecutar después de 006_schedules_select_sin_autoconsulta.sql.
-- ============================================================

create extension if not exists "uuid-ossp";
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ------------------------------------------------------------
-- 1. Tablas
-- ------------------------------------------------------------
create table if not exists public.service_config (
  client_id text primary key references public.clients(id) on delete cascade,
  salon_pct numeric(5,4) not null default 0.80,
  cocina_pct numeric(5,4) not null default 0.20,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  constraint service_config_pct_range
    check (salon_pct >= 0 and salon_pct <= 1 and cocina_pct >= 0 and cocina_pct <= 1),
  constraint service_config_pct_sum
    check (salon_pct + cocina_pct = 1)
);

create table if not exists public.service_charge_daily (
  client_id text not null references public.clients(id) on delete cascade,
  day date not null,
  amount numeric(14,2) not null default 0,
  synced_at timestamptz not null default now(),
  raw_count integer not null default 0,
  primary key (client_id, day),
  constraint service_charge_daily_raw_count_check check (raw_count >= 0)
);

-- Permite FKs compuestas para garantizar que empleado y cliente coincidan.
create unique index if not exists employees_id_client_uidx
  on public.employees (id, client_id);

create table if not exists public.service_attendance (
  client_id text not null references public.clients(id) on delete cascade,
  day date not null,
  employee_id uuid not null,
  counts boolean not null default true,
  support_pct numeric(5,2),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (client_id, day, employee_id),
  constraint service_attendance_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete cascade,
  constraint service_attendance_support_pct_check
    check (support_pct is null or (support_pct >= 0 and support_pct <= 100))
);

create table if not exists public.service_periods (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  start_day date not null,
  end_day date not null,
  status text not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (client_id, start_day, end_day),
  constraint service_periods_status_check
    check (status in ('draft', 'approved', 'paid')),
  constraint service_periods_start_tuesday
    check (date_part('isodow', start_day) = 2),
  constraint service_periods_end_monday
    check (date_part('isodow', end_day) = 1),
  constraint service_periods_week_range
    check (end_day = start_day + 6),
  constraint service_periods_status_dates_check
    check (
      (status = 'draft' and approved_at is null and paid_at is null)
      or (status = 'approved' and approved_at is not null and paid_at is null)
      or (status = 'paid' and approved_at is not null and paid_at is not null)
    )
);

create unique index if not exists service_periods_id_client_uidx
  on public.service_periods (id, client_id);

create table if not exists public.service_payouts (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  period_id uuid not null,
  employee_id uuid not null,
  amount numeric(14,2) not null,
  method text,
  paid_at timestamptz,
  signed boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (period_id, employee_id),
  constraint service_payouts_period_fk
    foreign key (period_id, client_id)
    references public.service_periods(id, client_id) on delete cascade,
  constraint service_payouts_employee_fk
    foreign key (employee_id, client_id)
    references public.employees(id, client_id) on delete restrict,
  constraint service_payouts_amount_check check (amount >= 0),
  constraint service_payouts_method_check
    check (method is null or method in ('cash', 'transfer', 'sinpe', 'check')),
  constraint service_payouts_payment_pair_check
    check ((method is null) = (paid_at is null))
);

create index if not exists idx_service_attendance_employee
  on public.service_attendance (client_id, employee_id, day);
create index if not exists idx_service_periods_client_dates
  on public.service_periods (client_id, start_day desc);
create index if not exists idx_service_payouts_client_employee
  on public.service_payouts (client_id, employee_id);
create index if not exists idx_service_payouts_period
  on public.service_payouts (period_id);

alter table public.service_config enable row level security;
alter table public.service_charge_daily enable row level security;
alter table public.service_attendance enable row level security;
alter table public.service_periods enable row level security;
alter table public.service_payouts enable row level security;

-- Configuración por defecto 80/20 para los clientes existentes.
insert into public.service_config (client_id)
select id from public.clients
on conflict (client_id) do nothing;

-- ------------------------------------------------------------
-- 2. Helpers de permisos y bloqueo
-- ------------------------------------------------------------
create or replace function public.can_view_service_all(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner','manager','floor_lead','accountant'])
    );
$$;

create or replace function public.can_manage_service(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner','manager','floor_lead'])
    );
$$;

create or replace function public.can_pay_service(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    );
$$;

create or replace function public.can_configure_service(p_client_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_consultant()
    or (
      p_client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    );
$$;

create or replace function public.employee_has_service_payout(p_period_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.service_payouts p
    where p.period_id = p_period_id
      and p.employee_id = public.current_employee_id()
  );
$$;

create or replace function public.service_day_locked(p_client_id text, p_day date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.service_periods sp
    where sp.client_id = p_client_id
      and sp.status in ('approved', 'paid')
      and p_day between sp.start_day and sp.end_day
  );
$$;

revoke all on function public.can_view_service_all(text) from public, anon, authenticated;
revoke all on function public.can_manage_service(text) from public, anon, authenticated;
revoke all on function public.can_pay_service(text) from public, anon, authenticated;
revoke all on function public.can_configure_service(text) from public, anon, authenticated;
revoke all on function public.employee_has_service_payout(uuid) from public, anon, authenticated;
revoke all on function public.service_day_locked(text, date) from public, anon, authenticated;

grant execute on function public.can_view_service_all(text) to authenticated;
grant execute on function public.can_manage_service(text) to authenticated;
grant execute on function public.can_pay_service(text) to authenticated;
grant execute on function public.can_configure_service(text) to authenticated;
grant execute on function public.employee_has_service_payout(uuid) to authenticated;

-- ------------------------------------------------------------
-- 3. Triggers de protección e integridad
-- ------------------------------------------------------------

-- 3.1 Servicio diario y asistencia: no se tocan días de periodos
--     aprobados o pagados (ni siquiera con service_role).
create or replace function public.protect_service_locked_day()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if public.service_day_locked(new.client_id, new.day) then
      raise exception 'No se puede modificar el servicio/asistencia de un periodo aprobado o pagado';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if public.service_day_locked(old.client_id, old.day)
       or public.service_day_locked(new.client_id, new.day) then
      raise exception 'No se puede modificar el servicio/asistencia de un periodo aprobado o pagado';
    end if;
    return new;
  else
    if public.service_day_locked(old.client_id, old.day) then
      raise exception 'No se puede modificar el servicio/asistencia de un periodo aprobado o pagado';
    end if;
    return old;
  end if;
end;
$$;

drop trigger if exists trg_service_charge_daily_locked on public.service_charge_daily;
create trigger trg_service_charge_daily_locked
  before insert or update or delete on public.service_charge_daily
  for each row execute function public.protect_service_locked_day();

drop trigger if exists trg_service_attendance_locked on public.service_attendance;
create trigger trg_service_attendance_locked
  before insert or update or delete on public.service_attendance
  for each row execute function public.protect_service_locked_day();

-- 3.2 Periodo: inmutable salvo transiciones draft → approved → paid.
create or replace function public.protect_service_period()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.start_day is distinct from old.start_day
     or new.end_day is distinct from old.end_day
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base del periodo de servicio';
  end if;

  if old.status = 'draft' then
    if new.status not in ('draft', 'approved') then
      raise exception 'Transición de periodo inválida: % → %', old.status, new.status;
    end if;
    if new.status = 'draft'
       and (new.approved_by is distinct from old.approved_by
            or new.approved_at is distinct from old.approved_at
            or new.paid_at is distinct from old.paid_at) then
      raise exception 'Un periodo en borrador no puede tener aprobación ni pago';
    end if;
  elsif old.status = 'approved' then
    if new.status not in ('approved', 'paid') then
      raise exception 'Transición de periodo inválida: % → %', old.status, new.status;
    end if;
    if new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at then
      raise exception 'La aprobación del periodo no se puede modificar';
    end if;
    if new.status = 'approved' and new.paid_at is distinct from old.paid_at then
      raise exception 'El periodo debe marcarse como pagado al registrar el pago';
    end if;
  elsif old.status = 'paid' then
    if new.status <> 'paid'
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.paid_at is distinct from old.paid_at then
      raise exception 'El periodo pagado no se puede modificar';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_service_periods_protect on public.service_periods;
create trigger trg_service_periods_protect
  before update on public.service_periods
  for each row execute function public.protect_service_period();

-- 3.3 Pago/boleta: solo cambian `signed` y, una sola vez, method + paid_at.
create or replace function public.protect_service_payout()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  if new.id is distinct from old.id
     or new.client_id is distinct from old.client_id
     or new.period_id is distinct from old.period_id
     or new.employee_id is distinct from old.employee_id
     or new.amount is distinct from old.amount
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'No se pueden modificar los datos base del pago';
  end if;

  select status into v_status
  from public.service_periods
  where id = old.period_id;

  if v_status is null then
    raise exception 'Periodo de servicio no encontrado';
  end if;

  if new.signed is distinct from old.signed and v_status = 'draft' then
    raise exception 'No se puede firmar una boleta de un periodo no aprobado';
  end if;

  if new.method is distinct from old.method or new.paid_at is distinct from old.paid_at then
    if v_status <> 'approved' then
      raise exception 'Solo se registra pago de un periodo aprobado';
    end if;
    if old.paid_at is not null or old.method is not null then
      raise exception 'El pago del periodo ya fue registrado';
    end if;
    if new.method is null or new.paid_at is null then
      raise exception 'El método de pago y la fecha de pago deben registrarse juntos';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_service_payouts_protect on public.service_payouts;
create trigger trg_service_payouts_protect
  before update on public.service_payouts
  for each row execute function public.protect_service_payout();

-- 3.4 Cuando todos los pagos quedan pagados, el periodo pasa a `paid`.
create or replace function public.sync_service_period_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_pending integer;
begin
  if new.paid_at is null or new.method is null then
    return new;
  end if;

  select status into v_status
  from public.service_periods
  where id = new.period_id;

  if v_status is distinct from 'approved' then
    return new;
  end if;

  select count(*) into v_pending
  from public.service_payouts
  where period_id = new.period_id
    and (paid_at is null or method is null);

  if v_pending = 0 then
    update public.service_periods
    set status = 'paid', paid_at = now()
    where id = new.period_id
      and status = 'approved';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_service_payouts_sync_paid on public.service_payouts;
create trigger trg_service_payouts_sync_paid
  after update of paid_at, method on public.service_payouts
  for each row execute function public.sync_service_period_paid();

revoke all on function public.protect_service_locked_day() from public, anon, authenticated;
revoke all on function public.protect_service_period() from public, anon, authenticated;
revoke all on function public.protect_service_payout() from public, anon, authenticated;
revoke all on function public.sync_service_period_paid() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 4. RPC: aprobar periodo (solo owner)
-- ------------------------------------------------------------
create or replace function public.approve_service_period(
  p_client_id text,
  p_start_day date,
  p_end_day date,
  p_payouts jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_total numeric(14,2);
  v_payout_total numeric(14,2) := 0;
  v_item jsonb;
  v_emp uuid;
  v_amount numeric(14,2);
  v_seen uuid[] := array[]::uuid[];
  v_period_id uuid;
  v_status text;
  v_count integer := 0;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Sesión requerida';
  end if;

  if not public.has_role(array['owner']) then
    raise exception 'Solo el owner puede aprobar el reparto del 10%%';
  end if;

  if p_client_id is distinct from public.current_client_id() then
    raise exception 'No autorizado para aprobar este cliente';
  end if;

  if p_start_day is null or p_end_day is null
     or date_part('isodow', p_start_day) <> 2
     or date_part('isodow', p_end_day) <> 1
     or p_end_day <> p_start_day + 6 then
    raise exception 'El periodo debe ser de martes a lunes (7 días)';
  end if;

  if p_payouts is null or jsonb_typeof(p_payouts) <> 'array' then
    raise exception 'Los pagos del periodo son inválidos';
  end if;

  select coalesce(sum(amount), 0)
  into v_total
  from public.service_charge_daily
  where client_id = p_client_id
    and day between p_start_day and p_end_day;

  if v_total <= 0 then
    raise exception 'No hay servicio diario para el periodo indicado';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_payouts)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Pago inválido en el periodo';
    end if;

    begin
      v_emp := (v_item ->> 'employee_id')::uuid;
      v_amount := round((v_item ->> 'amount')::numeric, 2);
    exception when others then
      raise exception 'Pago inválido en el periodo';
    end;

    if v_emp is null or v_amount is null or v_amount <= 0 then
      raise exception 'Monto de pago inválido';
    end if;

    if v_emp = any(v_seen) then
      raise exception 'Empleado duplicado en los pagos';
    end if;
    v_seen := array_append(v_seen, v_emp);

    if not exists (
      select 1
      from public.employees e
      where e.id = v_emp
        and e.client_id = p_client_id
        and e.receives_service_charge = true
    ) then
      raise exception 'Empleado no elegible para el 10%%: %', v_emp;
    end if;

    v_payout_total := v_payout_total + v_amount;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Debe incluir al menos un pago';
  end if;

  if round(v_payout_total, 2) <> round(v_total, 2) then
    raise exception 'Los pagos (%) deben sumar el servicio del periodo (%)',
      round(v_payout_total, 2), round(v_total, 2);
  end if;

  select id, status into v_period_id, v_status
  from public.service_periods
  where client_id = p_client_id
    and start_day = p_start_day
    and end_day = p_end_day
  for update;

  if found then
    if v_status <> 'draft' then
      raise exception 'El periodo ya está aprobado o pagado';
    end if;
    delete from public.service_payouts where period_id = v_period_id;
    update public.service_periods
    set status = 'approved',
        approved_by = v_uid,
        approved_at = v_now
    where id = v_period_id;
  else
    insert into public.service_periods (
      client_id, start_day, end_day, status, approved_by, approved_at, created_by
    ) values (
      p_client_id, p_start_day, p_end_day, 'approved', v_uid, v_now, v_uid
    )
    returning id into v_period_id;
  end if;

  for v_item in
    select value from jsonb_array_elements(p_payouts)
  loop
    v_emp := (v_item ->> 'employee_id')::uuid;
    v_amount := round((v_item ->> 'amount')::numeric, 2);
    insert into public.service_payouts (
      client_id, period_id, employee_id, amount, created_by
    ) values (
      p_client_id, v_period_id, v_emp, v_amount, v_uid
    );
  end loop;

  return jsonb_build_object(
    'period_id', v_period_id,
    'status', 'approved',
    'approved_at', v_now,
    'total', v_total,
    'payouts', v_count
  );
end;
$$;

-- ------------------------------------------------------------
-- 5. RPC: registrar pago del periodo con método
-- ------------------------------------------------------------
create or replace function public.register_service_period_payment(
  p_period_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period public.service_periods%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_status text;
  v_paid_at timestamptz;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Sesión requerida';
  end if;

  if p_method is null or p_method not in ('cash', 'transfer', 'sinpe', 'check') then
    raise exception 'Método de pago inválido';
  end if;

  select * into v_period
  from public.service_periods
  where id = p_period_id
  for update;

  if not found then
    raise exception 'Periodo de servicio no encontrado';
  end if;

  if not (
    public.is_consultant()
    or (
      v_period.client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  ) then
    raise exception 'No autorizado para registrar pagos de este periodo';
  end if;

  if v_period.status = 'draft' then
    raise exception 'El periodo debe estar aprobado antes de registrar el pago';
  end if;

  if v_period.status = 'paid' then
    raise exception 'El periodo ya fue pagado';
  end if;

  if exists (
    select 1 from public.service_payouts
    where period_id = p_period_id
      and (paid_at is not null or method is not null)
  ) then
    raise exception 'El pago del periodo ya fue registrado parcialmente';
  end if;

  update public.service_payouts
  set method = p_method,
      paid_at = v_now
  where period_id = p_period_id;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'El periodo no tiene pagos registrados';
  end if;

  select status, paid_at into v_status, v_paid_at
  from public.service_periods
  where id = p_period_id;

  return jsonb_build_object(
    'period_id', p_period_id,
    'status', v_status,
    'paid_at', v_paid_at,
    'method', p_method,
    'payouts', v_count
  );
end;
$$;

revoke all on function public.approve_service_period(text, date, date, jsonb)
  from public, anon, authenticated;
revoke all on function public.register_service_period_payment(uuid, text)
  from public, anon, authenticated;

grant execute on function public.approve_service_period(text, date, date, jsonb)
  to authenticated, service_role;
grant execute on function public.register_service_period_payment(uuid, text)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 6. RLS
-- ------------------------------------------------------------
drop policy if exists service_config_select on public.service_config;
create policy service_config_select on public.service_config
  for select using (
    public.is_consultant()
    or client_id = public.current_client_id()
  );

drop policy if exists service_config_insert on public.service_config;
create policy service_config_insert on public.service_config
  for insert with check (public.can_configure_service(client_id));

drop policy if exists service_config_update on public.service_config;
create policy service_config_update on public.service_config
  for update
  using (public.can_configure_service(client_id))
  with check (public.can_configure_service(client_id));

drop policy if exists service_config_delete on public.service_config;
create policy service_config_delete on public.service_config
  for delete using (public.can_configure_service(client_id));

drop policy if exists service_charge_daily_select on public.service_charge_daily;
create policy service_charge_daily_select on public.service_charge_daily
  for select using (public.can_view_service_all(client_id));

drop policy if exists service_charge_daily_insert on public.service_charge_daily;
create policy service_charge_daily_insert on public.service_charge_daily
  for insert with check (public.can_manage_service(client_id));

drop policy if exists service_charge_daily_update on public.service_charge_daily;
create policy service_charge_daily_update on public.service_charge_daily
  for update
  using (public.can_manage_service(client_id))
  with check (public.can_manage_service(client_id));

drop policy if exists service_charge_daily_delete on public.service_charge_daily;
create policy service_charge_daily_delete on public.service_charge_daily
  for delete using (public.can_manage_service(client_id));

drop policy if exists service_attendance_select on public.service_attendance;
create policy service_attendance_select on public.service_attendance
  for select using (
    public.can_view_service_all(client_id)
    or employee_id = public.current_employee_id()
  );

drop policy if exists service_attendance_insert on public.service_attendance;
create policy service_attendance_insert on public.service_attendance
  for insert with check (public.can_manage_service(client_id));

drop policy if exists service_attendance_update on public.service_attendance;
create policy service_attendance_update on public.service_attendance
  for update
  using (public.can_manage_service(client_id))
  with check (public.can_manage_service(client_id));

drop policy if exists service_attendance_delete on public.service_attendance;
create policy service_attendance_delete on public.service_attendance
  for delete using (public.can_manage_service(client_id));

drop policy if exists service_periods_select on public.service_periods;
create policy service_periods_select on public.service_periods
  for select using (
    public.can_view_service_all(client_id)
    or (
      client_id = public.current_client_id()
      and status in ('approved', 'paid')
      and public.employee_has_service_payout(id)
    )
  );

drop policy if exists service_payouts_select on public.service_payouts;
create policy service_payouts_select on public.service_payouts
  for select using (
    public.can_view_service_all(client_id)
    or employee_id = public.current_employee_id()
  );

drop policy if exists service_payouts_update on public.service_payouts;
create policy service_payouts_update on public.service_payouts
  for update
  using (public.can_pay_service(client_id))
  with check (public.can_pay_service(client_id));

-- ------------------------------------------------------------
-- 7. Grants (RLS filtra filas)
-- ------------------------------------------------------------
revoke all on
  public.service_config,
  public.service_charge_daily,
  public.service_attendance,
  public.service_periods,
  public.service_payouts
from anon, authenticated;

grant select on
  public.service_config,
  public.service_charge_daily,
  public.service_attendance,
  public.service_periods,
  public.service_payouts
to authenticated;

grant insert, update, delete on
  public.service_config,
  public.service_charge_daily,
  public.service_attendance
to authenticated;

-- Los pagos solo se crean por RPC (aprobar); desde la app solo se firma.
grant update (signed) on public.service_payouts to authenticated;

grant all on
  public.service_config,
  public.service_charge_daily,
  public.service_attendance,
  public.service_periods,
  public.service_payouts
to service_role;

-- ------------------------------------------------------------
-- 8. Cron diario 06:00 America/Costa_Rica (12:00 UTC)
--    Dispara la Edge Function invu-sync con los últimos 10 días.
--    Secretos esperados en vault (se configuran fuera del repo):
--      - invu_sync_url
--      - invu_sync_service_role_key
-- ------------------------------------------------------------
create or replace function public.trigger_invu_sync()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_key text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'invu_sync_url'
  limit 1;

  select decrypted_secret into v_key
  from vault.decrypted_secrets
  where name = 'invu_sync_service_role_key'
  limit 1;

  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_key), '') = '' then
    raise warning 'invu-sync: faltan secretos invu_sync_url / invu_sync_service_role_key en vault';
    return null;
  end if;

  select net.http_post(
    url := v_url,
    body := jsonb_build_object('days', 10, 'source', 'cron'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 55000
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.trigger_invu_sync() from public, anon, authenticated;
grant execute on function public.trigger_invu_sync() to service_role;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'invu-sync-daily'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'invu-sync-daily',
    '0 12 * * *', -- 06:00 America/Costa_Rica (UTC-6, sin horario de verano)
    'select public.trigger_invu_sync();'
  );
end $$;
