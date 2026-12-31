-- ============================================================
-- SiwaFood — 030: planilla con comprobantes, pago dividido y aprobación delegada
-- Ejecutar después de la 029. Idempotente, en una sola transacción.
--  * La dueña aprueba; además puede aprobar la persona a quien ella delegue
--    (payroll_approval_delegates). Queda a nombre de quien aprobó y la dueña
--    puede quitar la delegación.
--  * Un pago puede ir parte por banco y parte en efectivo (cash_amount).
--  * Comprobantes por persona en un bucket privado: se quitan con motivo.
-- ============================================================
begin;

-- Aprobación delegada -------------------------------------------------------------
create table if not exists public.payroll_approval_delegates (
  client_id text not null references public.clients(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  note text not null default '' check (length(note) <= 400),
  created_at timestamptz not null default now(),
  primary key (client_id, user_id)
);
create or replace function public.can_approve_payroll(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select (p_client_id = public.current_client_id() and public.has_role(array['owner']))
    or exists (select 1 from public.payroll_approval_delegates d where d.client_id = p_client_id and d.user_id = auth.uid());
$$;
alter table public.payroll_approval_delegates enable row level security;
revoke all on public.payroll_approval_delegates from anon, authenticated;
grant all on public.payroll_approval_delegates to service_role;
grant select, delete on public.payroll_approval_delegates to authenticated;
drop policy if exists payroll_delegates_select on public.payroll_approval_delegates;
create policy payroll_delegates_select on public.payroll_approval_delegates for select to authenticated using (public.can_manage_payroll(client_id));
drop policy if exists payroll_delegates_delete on public.payroll_approval_delegates;
create policy payroll_delegates_delete on public.payroll_approval_delegates for delete to authenticated
  using (client_id = public.current_client_id() and public.has_role(array['owner']));

CREATE OR REPLACE FUNCTION public.approve_payroll_period(p_period_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  if not public.can_approve_payroll(v_period.client_id) then
    raise exception 'Solo la dueña, o a quien ella delegue, puede aprobar la planilla';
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
$function$;

CREATE OR REPLACE FUNCTION public.protect_payroll_period()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      if not public.can_approve_payroll(new.client_id) then
        raise exception 'Solo la dueña, o a quien ella delegue, puede aprobar la planilla';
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
$function$;

-- Pago dividido -------------------------------------------------------------------
alter table public.payroll_lines add column if not exists cash_amount numeric(14,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payroll_lines_cash_check') then
    alter table public.payroll_lines add constraint payroll_lines_cash_check
      check (cash_amount is null or (cash_amount > 0 and cash_amount < net and payment_method is not null and payment_method <> 'cash'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payroll_lines_id_client_key') then
    alter table public.payroll_lines add constraint payroll_lines_id_client_key unique (id, client_id);
  end if;
end $$;
create or replace function public.protect_payroll_cash() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- La parte en efectivo solo se anota junto con el pago.
  if new.cash_amount is distinct from old.cash_amount and (old.paid_at is not null or new.paid_at is null) then
    raise exception 'El pago de la línea ya fue registrado';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_payroll_lines_cash on public.payroll_lines;
create trigger trg_payroll_lines_cash before update on public.payroll_lines for each row execute function public.protect_payroll_cash();

drop function if exists public.register_payroll_line_payment(uuid, text);
CREATE OR REPLACE FUNCTION public.register_payroll_line_payment(p_line_id uuid, p_method text, p_cash numeric default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_line public.payroll_lines%rowtype;
  v_period public.payroll_periods%rowtype;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_period_status text;
  v_paid_at timestamptz;
  v_cash numeric;
begin
  if v_uid is null then raise exception 'Sesión requerida'; end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'sinpe', 'check') then
    raise exception 'Método de pago inválido';
  end if;

  select * into v_line from public.payroll_lines where id = p_line_id for update;
  if not found then raise exception 'Línea de planilla no encontrada'; end if;

  v_cash := round(coalesce(p_cash, 0), 2);
  if v_cash < 0 or (v_cash > 0 and (p_method = 'cash' or v_cash >= v_line.net)) then
    raise exception 'La parte en efectivo debe ser menor que el neto';
  end if;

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
  set payment_method = p_method, paid_at = v_now, cash_amount = nullif(v_cash, 0)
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
$function$;

-- Comprobantes --------------------------------------------------------------------
create table if not exists public.payroll_line_receipts (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  payment_id uuid not null,
  path text not null unique,
  file_name text not null default '' check (length(file_name) <= 200),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  removed_at timestamptz, removed_reason text not null default '',
  foreign key (payment_id, client_id) references public.payroll_lines(id, client_id) on delete restrict
);
create index if not exists idx_payroll_receipts_line on public.payroll_line_receipts (payment_id) where removed_at is null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-planilla', 'comprobantes-planilla', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.payroll_receipt_path_ok(p_path text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select p_path ~ '^[A-Za-z0-9_-]+/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'
  and exists (select 1 from public.payroll_lines l where l.client_id = split_part(p_path,'/',1) and l.id::text = split_part(p_path,'/',2) and l.paid_at is not null) $$;

create or replace function public.add_payroll_receipt(p_payment_id uuid, p_path text, p_file_name text, p_mime text)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.payroll_lines%rowtype; v uuid;
begin
  select * into l from public.payroll_lines where id = p_payment_id for update;
  if not found or not public.can_manage_payroll(l.client_id) then raise exception 'PAYROLL_FORBIDDEN' using errcode = '42501'; end if;
  if p_path is null or p_path not like l.client_id || '/' || l.id || '/%' or not public.payroll_receipt_path_ok(p_path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes-planilla' and o.name = p_path) then
    raise exception 'RECEIPT_FILE' using errcode = '22023';
  end if;
  if (select count(*) from public.payroll_line_receipts r where r.payment_id = l.id and r.removed_at is null) >= 5 then
    raise exception 'RECEIPT_LIMIT' using errcode = '22023';
  end if;
  insert into public.payroll_line_receipts (client_id, payment_id, path, file_name, mime, created_by, created_by_name)
  values (l.client_id, l.id, p_path, left(btrim(coalesce(p_file_name,'')),200), p_mime, auth.uid(), public.current_profile_name())
  returning id into v;
  return v;
end;
$$;

create or replace function public.remove_payroll_receipt(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.payroll_line_receipts%rowtype;
begin
  select * into r from public.payroll_line_receipts where id = p_id for update;
  if not found or not public.can_manage_payroll(r.client_id) then raise exception 'PAYROLL_FORBIDDEN' using errcode = '42501'; end if;
  if r.removed_at is not null then raise exception 'RECEIPT_FILE' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  update public.payroll_line_receipts set removed_at = now(),
    removed_reason = left(btrim(p_reason),400) || ' — ' || public.current_profile_name() where id = p_id;
end;
$$;

-- RLS: los comprobantes traen cuentas de banco; ni el personal ni las jefaturas los ven.
alter table public.payroll_line_receipts enable row level security;
revoke all on public.payroll_line_receipts from anon, authenticated;
grant all on public.payroll_line_receipts to service_role;
grant select on public.payroll_line_receipts to authenticated;
drop policy if exists payroll_line_receipts_select on public.payroll_line_receipts;
create policy payroll_line_receipts_select on public.payroll_line_receipts for select to authenticated using (public.can_manage_payroll(client_id));
drop policy if exists comprobantes_planilla_insert on storage.objects;
create policy comprobantes_planilla_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes-planilla' and public.can_manage_payroll(split_part(name,'/',1)) and public.payroll_receipt_path_ok(name));
drop policy if exists comprobantes_planilla_select on storage.objects;
create policy comprobantes_planilla_select on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes-planilla' and public.can_manage_payroll(split_part(name,'/',1)));

revoke all on function public.can_approve_payroll(text), public.protect_payroll_cash(), public.register_payroll_line_payment(uuid, text, numeric),
  public.payroll_receipt_path_ok(text), public.add_payroll_receipt(uuid, text, text, text), public.remove_payroll_receipt(uuid, text) from public, anon;
grant execute on function public.can_approve_payroll(text), public.register_payroll_line_payment(uuid, text, numeric),
  public.payroll_receipt_path_ok(text), public.add_payroll_receipt(uuid, text, text, text), public.remove_payroll_receipt(uuid, text) to authenticated;
commit;
