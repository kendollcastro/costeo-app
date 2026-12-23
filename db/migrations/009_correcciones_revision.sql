-- ============================================================
-- SiwaFood — 009: correcciones de la revisión del 23/12/2026
-- Ejecutar después de 008_planilla.sql. Idempotente, en una sola transacción.
--
--  1. Nadie cambia el correo de su propio perfil (los roles se asignan por correo).
--  2. Solo el consultor cambia módulos, POS e id del restaurante.
--  3. Borrar un restaurante no borra en cascada sus datos: se rechaza.
--  4. El 10% diario solo lo escribe la sincronización (service_role).
--  5. Aprobar solo por RPC: la app no puede escribir approved_by/approved_at/pagos.
--  6. Aprobar planilla valida el neto y que cuentas/vales sigan pendientes
--     (antes se podía rebajar la misma cuenta en dos planillas).
--  7. Quincenas solo 1–15 o 16–fin de mes: no se traslapan.
--  8. employees.invu_customer_id para vincular cuentas personales por id.
-- ============================================================
begin;

-- 1. Correo del perfil -------------------------------------------
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and not public.is_consultant()
     and (new.id is distinct from old.id
          or new.email is distinct from old.email
          or new.role is distinct from old.role
          or new.client_id is distinct from old.client_id) then
    raise exception 'Solo el consultor puede cambiar correo, rol o restaurante'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 2. Módulos y POS del restaurante --------------------------------
create or replace function public.protect_client_fields()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and not public.is_consultant()
     and (new.id is distinct from old.id
          or new.modules is distinct from old.modules
          or new.pos_provider is distinct from old.pos_provider) then
    raise exception 'Solo el consultor puede cambiar módulos o POS del restaurante'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_client_fields() from public, anon, authenticated;
drop trigger if exists trg_protect_client_fields on public.clients;
create trigger trg_protect_client_fields before update on public.clients
  for each row execute function public.protect_client_fields();

-- 3. FK hacia clients: cascade → restrict ---------------------------
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname, a.attname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_class k on k.oid = c.conrelid
    join pg_namespace n on n.oid = k.relnamespace
    where c.contype = 'f' and c.confrelid = 'public.clients'::regclass
      and c.confdeltype = 'c' and cardinality(c.conkey) = 1 and n.nspname = 'public'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I)
                    references public.clients(id) on delete restrict', r.tbl, r.conname, r.attname);
  end loop;
end $$;

-- 4. 10% diario: solo service_role --------------------------------
revoke insert, update, delete on public.service_charge_daily from authenticated;
drop policy if exists service_charge_daily_insert on public.service_charge_daily;
drop policy if exists service_charge_daily_update on public.service_charge_daily;
drop policy if exists service_charge_daily_delete on public.service_charge_daily;

-- 5. Aprobaciones solo por RPC --------------------------------------
revoke update on public.payroll_periods, public.aguinaldo_runs, public.settlements from authenticated;
grant update (pay_date, status) on public.payroll_periods to authenticated;
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'settlements'
    and column_name not in ('id','client_id','status','approved_by','approved_at',
                            'paid_at','payment_method','created_by','created_at','updated_at');
  execute format('grant update (%s) on public.settlements to authenticated', cols);
end $$;

-- 6. Validaciones al aprobar planilla ---------------------------------
create or replace function public.validate_payroll_approval()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l record;
  v_n integer;
  v_sum numeric;
begin
  if new.status <> 'approved' or old.status = 'approved' then
    return new;
  end if;

  for l in select * from public.payroll_lines where period_id = new.id loop
    if abs(l.net - (l.gross - l.ccss - l.meal - l.personal_accounts
                    - l.advances - l.other_deductions)) > 0.01 then
      raise exception 'El neto de % no coincide con bruto menos rebajos. Recalculá la planilla.',
        coalesce(l.employee_name, 'un colaborador');
    end if;

    if cardinality(l.personal_account_ids) > 0 then
      -- Bloquea las filas: dos aprobaciones a la vez no usan la misma cuenta.
      perform 1 from public.personal_accounts where id = any(l.personal_account_ids) for update;
      select count(*), coalesce(sum(monto), 0) into v_n, v_sum
      from public.personal_accounts
      where id = any(l.personal_account_ids) and employee_id = l.employee_id
        and client_id = new.client_id and estado = 'pendiente';
      if v_n <> cardinality(l.personal_account_ids) or abs(v_sum - l.personal_accounts) > 0.01 then
        raise exception 'Las cuentas personales de % cambiaron o ya se rebajaron. Recalculá la planilla.',
          coalesce(l.employee_name, 'un colaborador');
      end if;
    end if;

    if cardinality(l.advance_ids) > 0 then
      perform 1 from public.advances where id = any(l.advance_ids) for update;
      select count(*), coalesce(sum(monto), 0) into v_n, v_sum
      from public.advances
      where id = any(l.advance_ids) and employee_id = l.employee_id
        and client_id = new.client_id and estado = 'pendiente';
      if v_n <> cardinality(l.advance_ids) or abs(v_sum - l.advances) > 0.01 then
        raise exception 'Los vales de % cambiaron o ya se rebajaron. Recalculá la planilla.',
          coalesce(l.employee_name, 'un colaborador');
      end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.validate_payroll_approval() from public, anon, authenticated;
drop trigger if exists trg_payroll_periods_validate on public.payroll_periods;
create trigger trg_payroll_periods_validate before update of status on public.payroll_periods
  for each row execute function public.validate_payroll_approval();

-- 7. Quincenas exactas (not valid: no revisa planillas viejas) ----------
alter table public.payroll_periods drop constraint if exists payroll_periods_quincena_check;
alter table public.payroll_periods add constraint payroll_periods_quincena_check check (
  (extract(day from start_date) = 1 and end_date = start_date + 14)
  or (extract(day from start_date) = 16
      and end_date = (date_trunc('month', start_date::timestamp) + interval '1 month - 1 day')::date)
) not valid;

-- 8. Cliente de Invu de cada colaborador -------------------------------
alter table public.employees add column if not exists invu_customer_id text;
create unique index if not exists employees_client_invu_customer_uidx
  on public.employees (client_id, invu_customer_id) where invu_customer_id is not null;

commit;
