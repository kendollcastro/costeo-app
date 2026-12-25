-- ============================================================
-- SiwaFood — 015: cuentas por pagar y gastos fijos
-- Ejecutar después de la 014. Idempotente, en una sola transacción.
--  * Facturas de proveedor, notas de crédito y pagos aplicados a facturas.
--  * El saldo siempre se calcula: total − notas de crédito − pagos.
--  * Aprobar: dueña o consultor, nunca quien registró la factura.
--  * Los datos bancarios van en una tabla aparte. La app NO mueve dinero.
-- ============================================================
begin;

alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','personal','schedules','clock','service','payroll','personal_accounts','aguinaldo',
   'settlements','ccss','waste','closings','commissions','payables'));

create or replace function public.can_view_payables(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager','accountant']) $$;
create or replace function public.can_manage_payables(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager']) $$;
create or replace function public.can_approve_payables(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner']) $$;

create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  legal_name text not null default '',
  tax_id text not null default '',
  credit_days integer not null default 0 check (credit_days between 0 and 365),
  supplies text not null default '',
  contact text not null default '',
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (id, client_id)
);
create unique index if not exists idx_vendors_name on public.vendors (client_id, lower(btrim(name)));

create table if not exists public.vendor_payment_info (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  method text not null default 'transferencia' check (method in ('transferencia','sinpe','efectivo','tarjeta')),
  phone text not null default '', email text not null default '',
  sinpe text not null default '', sinpe_name text not null default '',
  bank text not null default '',
  iban_crc text not null default '' check (iban_crc = '' or iban_crc ~ '^CR[0-9]{20}$'),
  iban_usd text not null default '' check (iban_usd = '' or iban_usd ~ '^CR[0-9]{20}$'),
  account_name text not null default '', holder_id text not null default '',
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  vendor_id uuid not null,
  hacienda_key text check (hacienda_key ~ '^[0-9]{50}$'),
  invoice_number text not null check (length(btrim(invoice_number)) between 1 and 60),
  issue_date date not null,
  due_date date not null,
  currency text not null default 'CRC' check (currency in ('CRC','USD')),
  total numeric(14,2) not null check (total > 0),
  invu_po text not null default '',
  in_folder boolean not null default false,
  notes text not null default '' check (length(notes) <= 1000),
  source text not null default 'manual' check (source in ('manual','correo','hoja')),
  approved_by uuid, approved_by_name text not null default '', approved_at timestamptz,
  voided_at timestamptz, void_reason text not null default '',
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  check (due_date >= issue_date),
  unique (id, client_id),
  foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict
);
create unique index if not exists idx_vendor_bills_key on public.vendor_bills (client_id, hacienda_key) where hacienda_key is not null;
create unique index if not exists idx_vendor_bills_number
  on public.vendor_bills (client_id, vendor_id, lower(btrim(invoice_number))) where voided_at is null;
create index if not exists idx_vendor_bills_due on public.vendor_bills (client_id, due_date);

create table if not exists public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  vendor_id uuid not null,
  paid_date date,                                   -- null solo en datos viejos de la hoja
  method text not null check (method in ('transferencia','sinpe','efectivo','tarjeta','otro')),
  amount numeric(14,2) not null check (amount > 0),
  reference text not null default '',
  notes text not null default '' check (length(notes) <= 1000),
  voided_at timestamptz, void_reason text not null default '',
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  unique (id, client_id),
  foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict
);
create table if not exists public.vendor_payment_allocations (
  payment_id uuid not null, bill_id uuid not null, client_id text not null,
  amount numeric(14,2) not null check (amount > 0),
  primary key (payment_id, bill_id),
  foreign key (payment_id, client_id) references public.vendor_payments(id, client_id) on delete cascade,
  foreign key (bill_id, client_id) references public.vendor_bills(id, client_id) on delete restrict
);
create index if not exists idx_vendor_allocations_bill on public.vendor_payment_allocations (bill_id);

create table if not exists public.vendor_credits (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  vendor_id uuid not null,
  bill_id uuid,                                     -- null = sin aplicar
  hacienda_key text check (hacienda_key ~ '^[0-9]{50}$'),
  credit_number text not null check (length(btrim(credit_number)) between 1 and 60),
  issue_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  notes text not null default '' check (length(notes) <= 1000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict,
  foreign key (bill_id, client_id) references public.vendor_bills(id, client_id) on delete restrict
);
create unique index if not exists idx_vendor_credits_number on public.vendor_credits (client_id, vendor_id, credit_number);

create table if not exists public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  concept text not null check (length(btrim(concept)) between 1 and 160),
  payee text not null default '',
  currency text not null default 'CRC' check (currency in ('CRC','USD')),
  amount numeric(14,2) check (amount > 0),          -- null = monto variable
  frequency text not null default 'mensual' check (frequency in ('mensual','quincenal','semanal','unico','variable')),
  pay_day text not null default '',
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (id, client_id)
);
create unique index if not exists idx_fixed_expenses_concept on public.fixed_expenses (client_id, lower(btrim(concept)));
create table if not exists public.fixed_expense_payments (
  id uuid primary key default gen_random_uuid(),
  client_id text not null, expense_id uuid not null,
  period date not null,                             -- primer día del mes, quincena o semana
  paid_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('transferencia','sinpe','efectivo','tarjeta','otro')),
  reference text not null default '', notes text not null default '',
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (expense_id, period),
  foreign key (expense_id, client_id) references public.fixed_expenses(id, client_id) on delete restrict
);

-- Saldo de una factura ------------------------------------------------------
create or replace function public.vendor_bill_balance(p_bill_id uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select b.total
    - coalesce((select sum(c.amount) from public.vendor_credits c where c.bill_id = b.id), 0)
    - coalesce((select sum(a.amount) from public.vendor_payment_allocations a
                join public.vendor_payments p on p.id = a.payment_id
                where a.bill_id = b.id and p.voided_at is null), 0)
  from public.vendor_bills b where b.id = p_bill_id;
$$;

create or replace function public.stamp_vendor_bill() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid(); new.created_by_name := public.current_profile_name();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_vendor_bill_stamp on public.vendor_bills;
create trigger trg_vendor_bill_stamp before insert on public.vendor_bills
  for each row execute function public.stamp_vendor_bill();

create or replace function public.list_vendor_bills(p_client_id text, p_scope text default 'open')
returns table (id uuid, vendor_id uuid, vendor_name text, hacienda_key text, invoice_number text, issue_date date,
  due_date date, currency text, total numeric, credits numeric, paid numeric, balance numeric, state text,
  days_left integer, approved_at timestamptz, approved_by_name text, invu_po text, in_folder boolean,
  notes text, source text, created_by uuid, void_reason text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_today date;
begin
  if not public.can_view_payables(p_client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if p_scope is null or p_scope not in ('open','paid','all') then raise exception 'PAYABLE_SCOPE' using errcode = '22023'; end if;
  v_today := public.client_today(p_client_id);
  return query
  select b.id, b.vendor_id, v.name, b.hacienda_key, b.invoice_number, b.issue_date, b.due_date, b.currency, b.total,
    x.cr, x.pd, b.total - x.cr - x.pd,
    case when b.voided_at is not null then 'anulada' when b.total - x.cr - x.pd <= 1 then 'pagada'
         when b.due_date < v_today then 'vencida' when b.due_date <= v_today + 7 then 'vence_pronto' else 'por_vencer' end,
    b.due_date - v_today, b.approved_at, b.approved_by_name, b.invu_po, b.in_folder, b.notes, b.source, b.created_by, b.void_reason
  from public.vendor_bills b join public.vendors v on v.id = b.vendor_id
  cross join lateral (select
    coalesce((select sum(c.amount) from public.vendor_credits c where c.bill_id = b.id), 0) as cr,
    coalesce((select sum(a.amount) from public.vendor_payment_allocations a join public.vendor_payments p on p.id = a.payment_id
              where a.bill_id = b.id and p.voided_at is null), 0) as pd) x
  where b.client_id = p_client_id and (p_scope = 'all'
     or (p_scope = 'open' and b.voided_at is null and b.total - x.cr - x.pd > 1)
     or (p_scope = 'paid' and b.voided_at is null and b.total - x.cr - x.pd <= 1))
  order by b.due_date, v.name, b.invoice_number;
end;
$$;

create or replace function public.approve_vendor_bills(p_ids uuid[], p_approve boolean)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.vendor_bills%rowtype; n integer := 0;
begin
  if p_approve is null or coalesce(cardinality(p_ids),0) = 0 then raise exception 'PAYABLE_NOTHING_SELECTED' using errcode = '22023'; end if;
  for r in select * from public.vendor_bills where id = any(p_ids) order by id for update loop
    if not public.can_approve_payables(r.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
    if p_approve and r.created_by = auth.uid() then raise exception 'PAYABLE_OWN_BILL' using errcode = '42501'; end if;
    if r.voided_at is not null or public.vendor_bill_balance(r.id) <= 0 then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
    update public.vendor_bills set approved_at = case when p_approve then now() end,
      approved_by = case when p_approve then auth.uid() end,
      approved_by_name = case when p_approve then public.current_profile_name() else '' end where id = r.id;
    n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  return n;
end;
$$;

-- Anota un pago ya hecho y lo reparte entre facturas del mismo proveedor. Todo o nada.
create or replace function public.register_vendor_payment(p_client_id text, p_vendor_id uuid, p_date date, p_method text,
  p_reference text, p_notes text, p_allocations jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_total numeric; r record; b public.vendor_bills%rowtype; v_currency text;
begin
  if not public.can_manage_payables(p_client_id)
     or not exists (select 1 from public.vendors where id = p_vendor_id and client_id = p_client_id) then
    raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501';
  end if;
  if p_date is null or p_date > public.client_today(p_client_id) then raise exception 'PAYABLE_DATE' using errcode = '22023'; end if;
  if p_method is null or p_method not in ('transferencia','sinpe','efectivo','tarjeta','otro') then
    raise exception 'PAYABLE_METHOD' using errcode = '22023';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'PAYABLE_NOTHING_SELECTED' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_allocations) as a(bill_id uuid, amount numeric)
             where a.bill_id is null or a.amount is null or round(a.amount,2) <= 0)
     or (select count(*) <> count(distinct a.bill_id) from jsonb_to_recordset(p_allocations) as a(bill_id uuid, amount numeric)) then
    raise exception 'PAYABLE_AMOUNT' using errcode = '22023';
  end if;
  select sum(round(a.amount,2)) into v_total from jsonb_to_recordset(p_allocations) as a(bill_id uuid, amount numeric);
  insert into public.vendor_payments (client_id, vendor_id, paid_date, method, amount, reference, notes, created_by, created_by_name)
  values (p_client_id, p_vendor_id, p_date, p_method, v_total, left(btrim(coalesce(p_reference,'')),120),
          left(btrim(coalesce(p_notes,'')),1000), auth.uid(), public.current_profile_name()) returning id into v_id;
  for r in select a.bill_id, round(a.amount,2) as amount from jsonb_to_recordset(p_allocations) as a(bill_id uuid, amount numeric) order by a.bill_id loop
    select * into b from public.vendor_bills where id = r.bill_id for update;
    if not found or b.client_id <> p_client_id or b.vendor_id <> p_vendor_id or b.voided_at is not null then
      raise exception 'PAYABLE_BILL' using errcode = '22023';
    end if;
    if v_currency is not null and v_currency <> b.currency then raise exception 'PAYABLE_CURRENCY' using errcode = '22023'; end if;
    v_currency := b.currency;
    if r.amount > public.vendor_bill_balance(b.id) then raise exception 'PAYABLE_OVERPAID' using errcode = '22023'; end if;
    insert into public.vendor_payment_allocations (payment_id, bill_id, client_id, amount) values (v_id, b.id, p_client_id, r.amount);
  end loop;
  return v_id;
end;
$$;

create or replace function public.void_vendor_payment(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.vendor_payments%rowtype;
begin
  select * into p from public.vendor_payments where id = p_id for update;
  if not found or not public.can_manage_payables(p.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if p.voided_at is not null then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'PAYABLE_REASON' using errcode = '22023'; end if;
  update public.vendor_payments set voided_at = now(),
    void_reason = left(btrim(p_reason),400) || ' — ' || public.current_profile_name() where id = p_id;
end;
$$;

create or replace function public.void_vendor_bill(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.vendor_bills%rowtype;
begin
  select * into b from public.vendor_bills where id = p_id for update;
  if not found or not public.can_manage_payables(b.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if b.voided_at is not null then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'PAYABLE_REASON' using errcode = '22023'; end if;
  if public.vendor_bill_balance(p_id) <> b.total then raise exception 'PAYABLE_HAS_PAYMENTS' using errcode = '22023'; end if;
  update public.vendor_bills set voided_at = now(), approved_at = null, approved_by = null, approved_by_name = '',
    void_reason = left(btrim(p_reason),400) || ' — ' || public.current_profile_name() where id = p_id;
end;
$$;

-- Aplica (o quita, con p_bill_id null) una nota de crédito.
create or replace function public.apply_vendor_credit(p_credit_id uuid, p_bill_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.vendor_credits%rowtype; b public.vendor_bills%rowtype;
begin
  select * into c from public.vendor_credits where id = p_credit_id for update;
  if not found or not public.can_manage_payables(c.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  update public.vendor_credits set bill_id = null where id = c.id;
  if p_bill_id is null then return; end if;
  select * into b from public.vendor_bills where id = p_bill_id for update;
  if not found or b.client_id <> c.client_id or b.vendor_id <> c.vendor_id or b.voided_at is not null then
    raise exception 'PAYABLE_BILL' using errcode = '22023';
  end if;
  if c.amount > public.vendor_bill_balance(b.id) then raise exception 'PAYABLE_OVERPAID' using errcode = '22023'; end if;
  update public.vendor_credits set bill_id = b.id where id = c.id;
end;
$$;

-- RLS y permisos --------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vendors','vendor_payment_info','vendor_bills','vendor_payments','vendor_payment_allocations',
                           'vendor_credits','fixed_expenses','fixed_expense_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    if t <> 'vendor_payment_info' then
      execute format('drop policy if exists %I on public.%I', t || '_select', t);
      execute format('create policy %I on public.%I for select to authenticated using (public.can_view_payables(client_id))', t || '_select', t);
    end if;
  end loop;
  foreach t in array array['vendors','vendor_bills','vendor_credits','fixed_expenses','fixed_expense_payments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_manage_payables(client_id))', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_manage_payables(client_id)) with check (public.can_manage_payables(client_id))', t || '_update', t);
  end loop;
end $$;
grant insert (client_id, name, legal_name, tax_id, credit_days, supplies, contact, active, notes),
      update (name, legal_name, tax_id, credit_days, supplies, contact, active, notes) on public.vendors to authenticated;
grant insert (client_id, vendor_id, hacienda_key, invoice_number, issue_date, due_date, currency, total, invu_po, in_folder, notes),
      update (due_date, invu_po, in_folder, notes) on public.vendor_bills to authenticated;
grant insert (client_id, vendor_id, hacienda_key, credit_number, issue_date, amount, notes),
      update (notes) on public.vendor_credits to authenticated;
grant insert (client_id, concept, payee, currency, amount, frequency, pay_day, active, notes),
      update (concept, payee, currency, amount, frequency, pay_day, active, notes) on public.fixed_expenses to authenticated;
grant insert (client_id, expense_id, period, paid_date, amount, method, reference, notes),
      update (paid_date, amount, method, reference, notes), delete on public.fixed_expense_payments to authenticated;
drop policy if exists fixed_expense_payments_delete on public.fixed_expense_payments;
create policy fixed_expense_payments_delete on public.fixed_expense_payments for delete to authenticated using (public.can_manage_payables(client_id));

create or replace function public.can_manage_vendor(p_vendor_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select public.can_manage_payables(client_id) from public.vendors where id = p_vendor_id), false) $$;
grant insert (vendor_id, method, phone, email, sinpe, sinpe_name, bank, iban_crc, iban_usd, account_name, holder_id, notes),
      update (vendor_id, method, phone, email, sinpe, sinpe_name, bank, iban_crc, iban_usd, account_name, holder_id, notes)
  on public.vendor_payment_info to authenticated;
drop policy if exists vendor_payment_info_select on public.vendor_payment_info;
create policy vendor_payment_info_select on public.vendor_payment_info for select to authenticated using (public.can_manage_vendor(vendor_id));
drop policy if exists vendor_payment_info_insert on public.vendor_payment_info;
create policy vendor_payment_info_insert on public.vendor_payment_info for insert to authenticated with check (public.can_manage_vendor(vendor_id));
drop policy if exists vendor_payment_info_update on public.vendor_payment_info;
create policy vendor_payment_info_update on public.vendor_payment_info for update to authenticated
  using (public.can_manage_vendor(vendor_id)) with check (public.can_manage_vendor(vendor_id));

revoke all on function public.vendor_bill_balance(uuid), public.stamp_vendor_bill() from public, anon, authenticated;
revoke all on function public.can_view_payables(text), public.can_manage_payables(text), public.can_approve_payables(text),
  public.can_manage_vendor(uuid), public.list_vendor_bills(text, text), public.approve_vendor_bills(uuid[], boolean),
  public.register_vendor_payment(text, uuid, date, text, text, text, jsonb), public.void_vendor_payment(uuid, text),
  public.void_vendor_bill(uuid, text), public.apply_vendor_credit(uuid, uuid) from public, anon;
grant execute on function public.can_view_payables(text), public.can_manage_payables(text), public.can_approve_payables(text),
  public.can_manage_vendor(uuid), public.list_vendor_bills(text, text), public.approve_vendor_bills(uuid[], boolean),
  public.register_vendor_payment(text, uuid, date, text, text, text, jsonb), public.void_vendor_payment(uuid, text),
  public.void_vendor_bill(uuid, text), public.apply_vendor_credit(uuid, uuid) to authenticated;
commit;
