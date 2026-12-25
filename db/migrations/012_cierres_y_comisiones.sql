-- ============================================================
-- SiwaFood — 012: cierres de caja y comisiones
-- Ejecutar después de la 011. Idempotente, en una sola transacción.
-- Aplicar ANTES de desplegar invu-sync: la función ya usa replace_invu_orders().
--
--  1. invu_orders: resumen por orden (sin datos del cliente). Solo se lee por funciones.
--  2. Cierres: save_cash_closing() guarda y compara. Confirmado queda congelado;
--     reopen_cash_closing() exige motivo y deja rastro.
--  3. Comisiones: el salón registra; administración paga. Los datos de pago del
--     proveedor viven en una tabla aparte que el salón no puede leer.
-- La app NO escribe en Invu ni mueve dinero: solo anota.
-- ============================================================
begin;

-- 0. Secciones en Ajustes → Accesos (solo ocultan) ---------------------
alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','personal','schedules','clock','service','payroll',
   'personal_accounts','aguinaldo','settlements','ccss','waste','closings','commissions'));

-- 1. Órdenes de Invu -----------------------------------------------------
create table if not exists public.invu_orders (
  client_id text not null references public.clients(id) on delete restrict,
  order_id text not null,
  num_cita text not null default '',
  original_num_cita text not null default '',        -- en notas de crédito: la orden que anulan
  kind text not null check (kind in ('closed','credit')),
  day date not null,
  closed_time text not null default '',
  invoice text not null default '',
  table_name text not null default '',
  waiter text not null default '',
  cashier text not null default '',
  guests integer not null default 0,
  total numeric(14,2) not null default 0,            -- con IVA, sin 10%; negativo en notas de crédito
  net numeric(14,2) not null default 0,              -- sin IVA ni 10%, con descuentos
  payments jsonb not null default '[]'::jsonb,       -- [{name, amount}] incluye 10% y propinas
  synced_at timestamptz not null default now(),
  primary key (client_id, order_id)
);
create index if not exists idx_invu_orders_day on public.invu_orders (client_id, day);
create index if not exists idx_invu_orders_cita on public.invu_orders (client_id, original_num_cita);

create or replace function public.replace_invu_orders(p_client_id text, p_from date, p_to date, p_orders jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 31
     or jsonb_typeof(p_orders) is distinct from 'array' then
    raise exception 'Rango u órdenes inválidas';
  end if;
  delete from public.invu_orders where client_id = p_client_id and day between p_from and p_to;
  insert into public.invu_orders (client_id, order_id, num_cita, original_num_cita, kind, day, closed_time,
         invoice, table_name, waiter, cashier, guests, total, net, payments, synced_at)
  select p_client_id, x.order_id, coalesce(x.num_cita,''), coalesce(x.original_num_cita,''), x.kind, x.day,
         coalesce(x.closed_time,''), coalesce(x.invoice,''), coalesce(x.table_name,''), coalesce(x.waiter,''),
         coalesce(x.cashier,''), coalesce(x.guests,0), coalesce(x.total,0), coalesce(x.net,0),
         coalesce(x.payments,'[]'::jsonb), now()
  from jsonb_to_recordset(p_orders) as x(order_id text, num_cita text, original_num_cita text, kind text,
         day date, closed_time text, invoice text, table_name text, waiter text, cashier text, guests integer,
         total numeric, net numeric, payments jsonb)
  where x.day between p_from and p_to
  on conflict (client_id, order_id) do update set
    num_cita = excluded.num_cita, original_num_cita = excluded.original_num_cita, kind = excluded.kind,
    day = excluded.day, closed_time = excluded.closed_time, invoice = excluded.invoice,
    table_name = excluded.table_name, waiter = excluded.waiter, cashier = excluded.cashier,
    guests = excluded.guests, total = excluded.total, net = excluded.net,
    payments = excluded.payments, synced_at = now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 2. Permisos --------------------------------------------------------------
create or replace function public.has_client_role(p_client_id text, p_roles text[])
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or coalesce((
    select p.client_id = p_client_id and p.role = any(p_roles)
    from public.profiles p where p.id = auth.uid()), false);
$$;
-- Cierres: registran consultor y dueña; administración solo lee.
create or replace function public.can_manage_closings(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner']) $$;
create or replace function public.can_view_closings(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager']) $$;
-- Comisiones: el salón registra; pagan consultor, dueña y administración.
create or replace function public.can_register_commissions(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager','floor_lead']) $$;
create or replace function public.can_pay_commissions(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager']) $$;

create or replace function public.current_profile_name() returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select coalesce(nullif(btrim(full_name), ''), email, '')
                   from public.profiles where id = auth.uid()), '');
$$;
create or replace function public.client_today(p_client_id text) returns date
language sql stable security definer set search_path = public, pg_temp
as $$
  select (now() at time zone coalesce(
    (select timezone from public.clients where id = p_client_id), 'America/Costa_Rica'))::date;
$$;

-- 3. Cierres de caja ---------------------------------------------------------
create table if not exists public.cash_settings (
  client_id text primary key references public.clients(id) on delete restrict,
  opening_float numeric(14,2) not null default 0 check (opening_float >= 0),
  tolerance_crc numeric(14,2) not null default 2000 check (tolerance_crc >= 0),
  tolerance_usd numeric(14,2) not null default 5 check (tolerance_usd >= 0),
  usd_factor numeric(12,8) not null default 0.0023 check (usd_factor > 0 and usd_factor < 1), -- ₡ → US$ de Invu
  updated_at timestamptz not null default now()
);

create table if not exists public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  day date not null,
  closed_by_name text not null default '',            -- quién cerró la caja en la noche
  cash_counted numeric(14,2) not null check (cash_counted >= 0),
  includes_float boolean not null default true,       -- ¿el conteo trae el fondo de caja?
  opening_float numeric(14,2) not null default 0,
  withdrawals numeric(14,2) not null default 0 check (withdrawals >= 0),
  withdrawals_note text not null default '',
  card_crc numeric(14,2) not null check (card_crc >= 0),
  card_usd numeric(14,2) not null check (card_usd >= 0),   -- en US$
  transfers numeric(14,2) check (transfers >= 0),          -- SINPE y transferencias; opcional
  notes text not null default '',
  explanation text not null default '',
  status text not null default 'borrador' check (status in ('borrador','confirmado')),
  -- Congelado al confirmar
  invu_cash numeric(14,2), invu_card_crc numeric(14,2), invu_card_usd numeric(14,2), invu_transfers numeric(14,2),
  diff_cash numeric(14,2), diff_card_crc numeric(14,2), diff_card_usd numeric(14,2), diff_transfers numeric(14,2),
  result text check (result in ('cuadra','revisar')),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_by uuid, confirmed_by_name text not null default '', confirmed_at timestamptz,
  unique (client_id, day)
);
create table if not exists public.cash_closing_events (
  id bigint generated always as identity primary key,
  client_id text not null,
  closing_id uuid not null references public.cash_closings(id) on delete cascade,
  action text not null check (action in ('confirmado','reabierto')),
  reason text not null default '',
  snapshot jsonb not null,
  created_by uuid, created_by_name text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.cash_bucket(p_name text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  select case
    when n like '%cuenta personal%' or n like '%gerencia%' then 'internal'
    when n like '%efectivo%' then 'cash'
    when n like '%tarjeta%' and (n like '%dolar%' or n like '%usd%' or n like '%$%') then 'card_usd'
    when n like '%tarjeta%' then 'card_crc'
    when n like '%transfer%' or n like '%sinpe%' then 'transfer'
    else 'other' end
  from (select translate(lower(coalesce(p_name, '')), 'áéíóú', 'aeiou') as n) q;
$$;

create or replace function public.cash_invu_totals(p_client_id text, p_day date)
returns table (cash numeric, card_crc numeric, card_usd numeric, transfers numeric, internal numeric, other numeric)
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(sum(amount) filter (where b = 'cash'), 0),
         coalesce(sum(amount) filter (where b = 'card_crc'), 0),
         round(coalesce(sum(amount) filter (where b = 'card_usd'), 0) * coalesce(
           (select usd_factor from public.cash_settings where client_id = p_client_id), 0.0023), 2),
         coalesce(sum(amount) filter (where b = 'transfer'), 0),
         coalesce(sum(amount) filter (where b = 'internal'), 0),
         coalesce(sum(amount) filter (where b = 'other'), 0)
  from (select amount, public.cash_bucket(name) as b from public.invu_daily_payments
        where client_id = p_client_id and day = p_day) q;
$$;

-- ¿Invu se actualizó después de terminado el día?
create or replace function public.cash_day_synced(p_client_id text, p_day date) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((
    select s.synced_at >= ((p_day + 1)::timestamp at time zone coalesce(c.timezone, 'America/Costa_Rica'))
    from public.invu_daily_sales s join public.clients c on c.id = s.client_id
    where s.client_id = p_client_id and s.day = p_day), false);
$$;

create or replace function public.save_cash_closing(
  p_client_id text, p_day date, p_closed_by_name text, p_cash_counted numeric, p_includes_float boolean,
  p_withdrawals numeric, p_withdrawals_note text, p_card_crc numeric, p_card_usd numeric,
  p_transfers numeric, p_notes text, p_confirm boolean default false, p_explanation text default '')
returns public.cash_closings language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  c public.cash_closings%rowtype;
  s record; v record; v_float numeric; v_tol numeric; v_tol_usd numeric;
begin
  if not public.can_manage_closings(p_client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  if p_day is null or p_day > public.client_today(p_client_id) then
    raise exception 'CLOSING_DAY_RANGE' using errcode = '22023';
  end if;
  if p_cash_counted is null or p_card_crc is null or p_card_usd is null or p_includes_float is null then
    raise exception 'CLOSING_MISSING_AMOUNT' using errcode = '22023';
  end if;
  if least(p_cash_counted, p_card_crc, p_card_usd, coalesce(p_withdrawals,0), coalesce(p_transfers,0)) < 0
     or greatest(p_cash_counted, p_card_crc, p_card_usd, coalesce(p_withdrawals,0), coalesce(p_transfers,0)) >= 1e11 then
    raise exception 'CLOSING_INVALID_AMOUNT' using errcode = '22023';
  end if;
  if coalesce(p_withdrawals, 0) > 0 and btrim(coalesce(p_withdrawals_note, '')) = '' then
    raise exception 'CLOSING_WITHDRAWAL_NOTE' using errcode = '22023';
  end if;

  select opening_float, tolerance_crc, tolerance_usd into s from public.cash_settings where client_id = p_client_id;
  v_float := case when p_includes_float then coalesce(s.opening_float, 0) else 0 end;
  v_tol := coalesce(s.tolerance_crc, 2000);
  v_tol_usd := coalesce(s.tolerance_usd, 5);

  insert into public.cash_closings as t (client_id, day, closed_by_name, cash_counted, includes_float, opening_float,
      withdrawals, withdrawals_note, card_crc, card_usd, transfers, notes, explanation, created_by, created_by_name)
  values (p_client_id, p_day, left(btrim(coalesce(p_closed_by_name,'')),120), p_cash_counted, p_includes_float, v_float,
      coalesce(p_withdrawals,0), left(btrim(coalesce(p_withdrawals_note,'')),500), p_card_crc, p_card_usd, p_transfers,
      left(btrim(coalesce(p_notes,'')),1000), left(btrim(coalesce(p_explanation,'')),1000),
      auth.uid(), public.current_profile_name())
  on conflict (client_id, day) do update set
      closed_by_name = excluded.closed_by_name, cash_counted = excluded.cash_counted,
      includes_float = excluded.includes_float, opening_float = excluded.opening_float,
      withdrawals = excluded.withdrawals, withdrawals_note = excluded.withdrawals_note,
      card_crc = excluded.card_crc, card_usd = excluded.card_usd, transfers = excluded.transfers,
      notes = excluded.notes, explanation = excluded.explanation, updated_at = now()
    where t.status = 'borrador'
  returning * into c;
  if not found then
    raise exception 'CLOSING_CONFIRMED' using errcode = '22023';
  end if;
  if not coalesce(p_confirm, false) then return c; end if;

  if not public.cash_day_synced(p_client_id, p_day) then
    raise exception 'CLOSING_SYNC_NEEDED' using errcode = '22023';
  end if;
  select * into v from public.cash_invu_totals(p_client_id, p_day);
  c.diff_cash := c.cash_counted - c.opening_float + c.withdrawals - v.cash;
  c.diff_card_crc := c.card_crc - v.card_crc;
  c.diff_card_usd := c.card_usd - v.card_usd;
  c.diff_transfers := c.transfers - v.transfers;
  c.result := case when abs(c.diff_cash) <= v_tol and abs(c.diff_card_crc) <= v_tol
                    and abs(c.diff_card_usd) <= v_tol_usd and abs(coalesce(c.diff_transfers, 0)) <= v_tol
              then 'cuadra' else 'revisar' end;
  if c.result = 'revisar' and c.explanation = '' then
    raise exception 'CLOSING_EXPLANATION_REQUIRED' using errcode = '22023';
  end if;
  update public.cash_closings set status = 'confirmado',
      invu_cash = v.cash, invu_card_crc = v.card_crc, invu_card_usd = v.card_usd, invu_transfers = v.transfers,
      diff_cash = c.diff_cash, diff_card_crc = c.diff_card_crc, diff_card_usd = c.diff_card_usd,
      diff_transfers = c.diff_transfers, result = c.result,
      confirmed_by = auth.uid(), confirmed_by_name = public.current_profile_name(), confirmed_at = now()
    where id = c.id returning * into c;
  insert into public.cash_closing_events (client_id, closing_id, action, reason, snapshot, created_by, created_by_name)
  values (c.client_id, c.id, 'confirmado', c.explanation, to_jsonb(c), auth.uid(), c.confirmed_by_name);
  return c;
end;
$$;

create or replace function public.reopen_cash_closing(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.cash_closings%rowtype;
begin
  select * into c from public.cash_closings where id = p_id for update;
  if not found or not public.can_manage_closings(c.client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  if c.status <> 'confirmado' then raise exception 'CLOSING_NOT_CONFIRMED' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'CLOSING_REASON_REQUIRED' using errcode = '22023'; end if;
  insert into public.cash_closing_events (client_id, closing_id, action, reason, snapshot, created_by, created_by_name)
  values (c.client_id, c.id, 'reabierto', left(btrim(p_reason),500), to_jsonb(c), auth.uid(), public.current_profile_name());
  update public.cash_closings set status = 'borrador', result = null,
      invu_cash = null, invu_card_crc = null, invu_card_usd = null, invu_transfers = null,
      diff_cash = null, diff_card_crc = null, diff_card_usd = null, diff_transfers = null,
      confirmed_by = null, confirmed_by_name = '', confirmed_at = null, updated_at = now()
    where id = c.id;
end;
$$;

-- Un renglón por día: Invu en vivo + el cierre, si existe.
create or replace function public.cash_closing_days(p_client_id text, p_from date, p_to date)
returns table (day date, state text, orders integer, synced_at timestamptz,
  invu_cash numeric, invu_card_crc numeric, invu_card_usd numeric, invu_transfers numeric,
  invu_internal numeric, invu_other numeric, invu_changed boolean, closing jsonb)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_today date;
begin
  if not public.can_view_closings(p_client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 92 then
    raise exception 'CLOSING_DAY_RANGE' using errcode = '22023';
  end if;
  v_today := public.client_today(p_client_id);
  return query
  select d.day,
    case
      when c.status = 'confirmado' then c.result
      when c.status = 'borrador' then 'borrador'
      when d.day = v_today then 'hoy'
      when not public.cash_day_synced(p_client_id, d.day) then 'sin_actualizar'
      when coalesce(s.orders, 0) = 0
           and v.cash = 0 and v.card_crc = 0 and v.card_usd = 0 and v.transfers = 0 then 'sin_ventas'
      else 'falta' end,
    coalesce(s.orders, 0), s.synced_at,
    v.cash, v.card_crc, v.card_usd, v.transfers, v.internal, v.other,
    c.status is not distinct from 'confirmado' and
      (c.invu_cash, c.invu_card_crc, c.invu_card_usd, c.invu_transfers)
        is distinct from (v.cash::numeric(14,2), v.card_crc::numeric(14,2), v.card_usd::numeric(14,2), v.transfers::numeric(14,2)),
    case when c.id is not null then to_jsonb(c) end
  from (select g::date as day from generate_series(p_from::timestamp, least(p_to, v_today)::timestamp, interval '1 day') g) d
  cross join lateral public.cash_invu_totals(p_client_id, d.day) v
  left join public.invu_daily_sales s on s.client_id = p_client_id and s.day = d.day
  left join public.cash_closings c on c.client_id = p_client_id and c.day = d.day
  order by d.day desc;
end;
$$;

-- Detalle para buscar una diferencia.
create or replace function public.cash_day_orders(p_client_id text, p_day date)
returns table (order_id text, num_cita text, kind text, closed_time text, invoice text, table_name text,
  waiter text, cashier text, total numeric, payments jsonb)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_view_closings(p_client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  return query select o.order_id, o.num_cita, o.kind, o.closed_time, o.invoice, o.table_name, o.waiter, o.cashier,
      o.total, o.payments
    from public.invu_orders o where o.client_id = p_client_id and o.day = p_day order by o.closed_time, o.order_id;
end;
$$;

-- 4. Comisiones -----------------------------------------------------------------
create table if not exists public.commission_providers (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  company text not null default '' check (length(company) <= 120),
  pct numeric(5,2) not null default 5 check (pct > 0 and pct <= 30),
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists idx_commission_providers_name
  on public.commission_providers (client_id, lower(btrim(name)), lower(btrim(company)));

create table if not exists public.commission_provider_payment (
  provider_id uuid primary key references public.commission_providers(id) on delete cascade,
  method text not null default 'sinpe' check (method in ('sinpe','transferencia','efectivo')),
  phone text not null default '', email text not null default '',
  sinpe text not null default '', sinpe_name text not null default '',
  bank text not null default '', iban text not null default '' check (iban = '' or iban ~ '^CR[0-9]{20}$'),
  account_name text not null default '', holder_id text not null default '',
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.commissions (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  provider_id uuid not null references public.commission_providers(id) on delete restrict,
  order_id text not null,
  num_cita text not null, invoice text not null, day date not null, closed_time text not null,
  table_name text not null, waiter text not null,
  group_name text not null default '',
  guests integer not null default 0 check (guests between 0 and 1000),
  total numeric(14,2) not null,
  base numeric(14,2) not null check (base > 0),       -- sin IVA ni 10%, menos notas de crédito
  pct numeric(5,2) not null,
  amount numeric(14,2) not null,
  due_date date not null,                             -- martes de pago
  status text not null default 'pendiente' check (status in ('pendiente','pagada','anulada')),
  paid_date date, paid_method text, paid_reference text not null default '',
  paid_by uuid, paid_by_name text not null default '',
  void_reason text not null default '',
  notes text not null default '',
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now()
);
-- Una orden solo puede tener una comisión viva.
create unique index if not exists idx_commissions_order
  on public.commissions (client_id, order_id) where status <> 'anulada';
create index if not exists idx_commissions_due on public.commissions (client_id, status, due_date);

create or replace function public.commission_base(p_client_id text, p_order_id text) returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select o.net + coalesce((select sum(n.net) from public.invu_orders n
      where n.client_id = o.client_id and n.kind = 'credit'
        and o.num_cita <> '' and n.original_num_cita = o.num_cita), 0)
  from public.invu_orders o
  where o.client_id = p_client_id and o.order_id = p_order_id and o.kind = 'closed';
$$;

create or replace function public.find_commission_orders(p_client_id text, p_day date)
returns table (order_id text, num_cita text, closed_time text, invoice text, table_name text, waiter text,
  guests integer, total numeric, base numeric, registered_provider text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_register_commissions(p_client_id) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  return query
  select o.order_id, o.num_cita, o.closed_time, o.invoice, o.table_name, o.waiter, o.guests, o.total,
         public.commission_base(o.client_id, o.order_id),
         (select p.name from public.commissions c join public.commission_providers p on p.id = c.provider_id
          where c.client_id = o.client_id and c.order_id = o.order_id and c.status <> 'anulada')
  from public.invu_orders o
  where o.client_id = p_client_id and o.day = p_day and o.kind = 'closed'
  order by o.closed_time desc, o.order_id;
end;
$$;

create or replace function public.register_commission(p_provider_id uuid, p_order_id text,
  p_group_name text default '', p_guests integer default null, p_notes text default '')
returns public.commissions language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  p public.commission_providers%rowtype; o public.invu_orders%rowtype; c public.commissions%rowtype;
  v_base numeric; v_today date;
begin
  select * into p from public.commission_providers where id = p_provider_id;
  if not found or not public.can_register_commissions(p.client_id) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  if not p.active then raise exception 'COMMISSION_PROVIDER_INACTIVE' using errcode = '22023'; end if;
  select * into o from public.invu_orders
    where client_id = p.client_id and order_id = p_order_id and kind = 'closed';
  if not found then raise exception 'COMMISSION_ORDER_NOT_FOUND' using errcode = '22023'; end if;
  v_base := public.commission_base(p.client_id, p_order_id);
  if v_base <= 0 then raise exception 'COMMISSION_NO_BASE' using errcode = '22023'; end if;
  v_today := public.client_today(p.client_id);
  begin
    insert into public.commissions (client_id, provider_id, order_id, num_cita, invoice, day, closed_time, table_name,
        waiter, group_name, guests, total, base, pct, amount, due_date, notes, created_by, created_by_name)
    values (p.client_id, p.id, o.order_id, o.num_cita, o.invoice, o.day, o.closed_time, o.table_name,
        o.waiter, left(btrim(coalesce(p_group_name,'')),160), coalesce(p_guests, o.guests), o.total, v_base, p.pct,
        round(v_base * p.pct / 100, 2),
        -- Primer martes desde el día en que se registra (martes = 2).
        v_today + ((2 - extract(isodow from v_today)::int + 7) % 7),
        left(btrim(coalesce(p_notes,'')),500), auth.uid(), public.current_profile_name())
    returning * into c;
  exception when unique_violation then
    raise exception 'COMMISSION_DUPLICATE' using errcode = '22023';
  end;
  return c;
end;
$$;

create or replace function public.void_commission(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.commissions%rowtype;
begin
  select * into c from public.commissions where id = p_id for update;
  if not found or not (public.can_pay_commissions(c.client_id)
      or (public.can_register_commissions(c.client_id) and c.created_by = auth.uid())) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  if c.status <> 'pendiente' then raise exception 'COMMISSION_NOT_PENDING' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'COMMISSION_REASON_REQUIRED' using errcode = '22023'; end if;
  update public.commissions set status = 'anulada', void_reason = left(btrim(p_reason),500) where id = p_id;
end;
$$;

-- Comisiones pendientes cuya orden cambió en Invu después de registrarlas.
create or replace function public.changed_commissions(p_client_id text)
returns table (id uuid, current_base numeric)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_register_commissions(p_client_id) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  return query select c.id, coalesce(public.commission_base(c.client_id, c.order_id), 0)
    from public.commissions c
    where c.client_id = p_client_id and c.status = 'pendiente'
      and abs(coalesce(public.commission_base(c.client_id, c.order_id), 0) - c.base) > 0.01;
end;
$$;

-- Anota el pago ya hecho por fuera. Todo o nada, un proveedor a la vez.
create or replace function public.mark_commissions_paid(p_ids uuid[], p_date date, p_method text, p_reference text default '')
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.commissions%rowtype; n integer := 0; v_provider uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'COMMISSION_NOTHING_SELECTED' using errcode = '22023'; end if;
  for r in select * from public.commissions where id = any(p_ids) order by id for update loop
    if not public.can_pay_commissions(r.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
    if r.status <> 'pendiente' then raise exception 'COMMISSION_NOT_PENDING' using errcode = '22023'; end if;
    if v_provider is distinct from null and v_provider <> r.provider_id then
      raise exception 'COMMISSION_ONE_PROVIDER' using errcode = '22023';
    end if;
    v_provider := r.provider_id;
    if p_date is null or p_date > public.client_today(r.client_id) or p_date < r.day then
      raise exception 'COMMISSION_PAY_DATE' using errcode = '22023';
    end if;
    if p_method is null or p_method not in ('sinpe','transferencia','efectivo') then
      raise exception 'COMMISSION_PAY_METHOD' using errcode = '22023';
    end if;
    if abs(coalesce(public.commission_base(r.client_id, r.order_id), 0) - r.base) > 0.01 then
      raise exception 'COMMISSION_ORDER_CHANGED' using errcode = '22023';
    end if;
    update public.commissions set status = 'pagada', paid_date = p_date, paid_method = p_method,
        paid_reference = left(btrim(coalesce(p_reference,'')),120), paid_by = auth.uid(),
        paid_by_name = public.current_profile_name()
      where id = r.id;
    n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  return n;
end;
$$;

create or replace function public.unmark_commission_paid(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.commissions%rowtype;
begin
  select * into c from public.commissions where id = p_id for update;
  if not found or not public.can_pay_commissions(c.client_id) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  if c.status <> 'pagada' then raise exception 'COMMISSION_NOT_PAID' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'COMMISSION_REASON_REQUIRED' using errcode = '22023'; end if;
  update public.commissions set status = 'pendiente', paid_date = null, paid_method = null, paid_reference = '',
      paid_by = null, paid_by_name = '',
      notes = concat_ws(E'\n', nullif(c.notes,''), format('Pago del %s desmarcado por %s: %s',
        to_char(c.paid_date,'DD/MM/YYYY'), public.current_profile_name(), left(btrim(p_reason),300)))
    where id = p_id;
end;
$$;

-- El salón puede crear proveedores, pero no decidir el porcentaje.
create or replace function public.guard_commission_provider()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or public.can_pay_commissions(new.client_id) then return new; end if;
  if tg_op = 'INSERT' then new.pct := 5; new.active := true; end if;
  return new;
end;
$$;
drop trigger if exists trg_commission_provider_guard on public.commission_providers;
create trigger trg_commission_provider_guard before insert on public.commission_providers
  for each row execute function public.guard_commission_provider();

-- 5. RLS y permisos -------------------------------------------------------------
alter table public.invu_orders enable row level security;
alter table public.cash_settings enable row level security;
alter table public.cash_closings enable row level security;
alter table public.cash_closing_events enable row level security;
alter table public.commission_providers enable row level security;
alter table public.commission_provider_payment enable row level security;
alter table public.commissions enable row level security;
revoke all on public.invu_orders, public.cash_settings, public.cash_closings, public.cash_closing_events,
  public.commission_providers, public.commission_provider_payment, public.commissions from anon, authenticated;
grant all on public.invu_orders, public.cash_settings, public.cash_closings, public.cash_closing_events,
  public.commission_providers, public.commission_provider_payment, public.commissions to service_role;

grant select on public.cash_settings, public.cash_closings, public.cash_closing_events,
  public.commission_providers, public.commission_provider_payment, public.commissions to authenticated;
grant insert (client_id, opening_float, tolerance_crc, tolerance_usd, usd_factor),
      update (opening_float, tolerance_crc, tolerance_usd, usd_factor) on public.cash_settings to authenticated;
grant insert (client_id, name, company, pct, active),
      update (name, company, pct, active) on public.commission_providers to authenticated;
grant insert (provider_id, method, phone, email, sinpe, sinpe_name, bank, iban, account_name, holder_id, notes),
      update (method, phone, email, sinpe, sinpe_name, bank, iban, account_name, holder_id, notes)
  on public.commission_provider_payment to authenticated;

drop policy if exists cash_settings_select on public.cash_settings;
create policy cash_settings_select on public.cash_settings for select to authenticated using (public.can_view_closings(client_id));
drop policy if exists cash_settings_insert on public.cash_settings;
create policy cash_settings_insert on public.cash_settings for insert to authenticated with check (public.can_manage_closings(client_id));
drop policy if exists cash_settings_update on public.cash_settings;
create policy cash_settings_update on public.cash_settings for update to authenticated
  using (public.can_manage_closings(client_id)) with check (public.can_manage_closings(client_id));
drop policy if exists cash_closings_select on public.cash_closings;
create policy cash_closings_select on public.cash_closings for select to authenticated using (public.can_view_closings(client_id));
drop policy if exists cash_closing_events_select on public.cash_closing_events;
create policy cash_closing_events_select on public.cash_closing_events for select to authenticated using (public.can_view_closings(client_id));

drop policy if exists commission_providers_select on public.commission_providers;
create policy commission_providers_select on public.commission_providers for select to authenticated using (public.can_register_commissions(client_id));
drop policy if exists commission_providers_insert on public.commission_providers;
create policy commission_providers_insert on public.commission_providers for insert to authenticated with check (public.can_register_commissions(client_id));
drop policy if exists commission_providers_update on public.commission_providers;
create policy commission_providers_update on public.commission_providers for update to authenticated
  using (public.can_pay_commissions(client_id)) with check (public.can_pay_commissions(client_id));
drop policy if exists commissions_select on public.commissions;
create policy commissions_select on public.commissions for select to authenticated using (public.can_register_commissions(client_id));

create or replace function public.can_pay_provider(p_provider_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select public.can_pay_commissions(client_id) from public.commission_providers where id = p_provider_id), false) $$;
drop policy if exists commission_provider_payment_select on public.commission_provider_payment;
create policy commission_provider_payment_select on public.commission_provider_payment for select to authenticated using (public.can_pay_provider(provider_id));
drop policy if exists commission_provider_payment_insert on public.commission_provider_payment;
create policy commission_provider_payment_insert on public.commission_provider_payment for insert to authenticated with check (public.can_pay_provider(provider_id));
drop policy if exists commission_provider_payment_update on public.commission_provider_payment;
create policy commission_provider_payment_update on public.commission_provider_payment for update to authenticated
  using (public.can_pay_provider(provider_id)) with check (public.can_pay_provider(provider_id));

-- Internas: nadie las llama desde el navegador.
revoke all on function public.replace_invu_orders(text, date, date, jsonb), public.cash_invu_totals(text, date),
  public.cash_day_synced(text, date), public.commission_base(text, text), public.current_profile_name(),
  public.client_today(text), public.cash_bucket(text), public.guard_commission_provider()
  from public, anon, authenticated;
grant execute on function public.replace_invu_orders(text, date, date, jsonb) to service_role;

revoke all on function public.has_client_role(text, text[]), public.can_manage_closings(text), public.can_view_closings(text),
  public.can_register_commissions(text), public.can_pay_commissions(text), public.can_pay_provider(uuid),
  public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text),
  public.reopen_cash_closing(uuid, text), public.cash_closing_days(text, date, date), public.cash_day_orders(text, date),
  public.find_commission_orders(text, date), public.register_commission(uuid, text, text, integer, text),
  public.void_commission(uuid, text), public.changed_commissions(text),
  public.mark_commissions_paid(uuid[], date, text, text), public.unmark_commission_paid(uuid, text)
  from public, anon;
grant execute on function public.has_client_role(text, text[]), public.can_manage_closings(text), public.can_view_closings(text),
  public.can_register_commissions(text), public.can_pay_commissions(text), public.can_pay_provider(uuid),
  public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text),
  public.reopen_cash_closing(uuid, text), public.cash_closing_days(text, date, date), public.cash_day_orders(text, date),
  public.find_commission_orders(text, date), public.register_commission(uuid, text, text, integer, text),
  public.void_commission(uuid, text), public.changed_commissions(text),
  public.mark_commissions_paid(uuid[], date, text, text), public.unmark_commission_paid(uuid, text)
  to authenticated;

commit;
