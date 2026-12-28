-- ============================================================
-- SiwaFood — 023: bandeja de facturas del correo
-- Ejecutar después de la 022. Idempotente, en una sola transacción.
--  * Las facturas electrónicas llegan a una bandeja; NADA pasa a Cuentas por
--    pagar sin que una persona lo confirme.
--  * La clave de Hacienda (50 dígitos) evita duplicados.
--  * Se sugiere lo que viene a crédito o de un proveedor que da días de pago.
--  * Solo la función "facturas-sync" (service_role) escribe en la bandeja.
-- ============================================================
begin;

create table if not exists public.vendor_inbox (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  hacienda_key text not null check (hacienda_key ~ '^[0-9]{50}$'),
  doc_type text not null check (doc_type in ('factura','tiquete','nota_credito')),
  issue_date date not null,
  vendor_tax_id text not null default '',
  vendor_name text not null check (length(btrim(vendor_name)) between 1 and 160),
  on_credit boolean not null default false,
  credit_days integer not null default 0 check (credit_days between 0 and 365),
  currency text not null default 'CRC' check (currency in ('CRC','USD')),
  total numeric(14,2) not null check (total > 0),
  status text not null default 'nueva' check (status in ('nueva','agregada','descartada')),
  handled_by_name text not null default '', handled_at timestamptz, reason text not null default '',
  created_at timestamptz not null default now(),
  unique (client_id, hacienda_key)
);
create index if not exists idx_vendor_inbox_new on public.vendor_inbox (client_id, issue_date) where status = 'nueva';

create or replace function public.load_vendor_inbox(p_client_id text, p_docs jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  insert into public.vendor_inbox (client_id, hacienda_key, doc_type, issue_date, vendor_tax_id, vendor_name, on_credit, credit_days, currency, total)
  select p_client_id, d.key, d.type, d.date, coalesce(d.tax_id,''), left(btrim(d.vendor),160), coalesce(d.on_credit,false), least(greatest(coalesce(d.days,0),0),365), d.currency, d.total
  from jsonb_to_recordset(p_docs) as d(key text, type text, date date, tax_id text, vendor text, on_credit boolean, days integer, currency text, total numeric)
  where not exists (select 1 from public.vendor_bills b where b.client_id = p_client_id and b.hacienda_key = d.key)
    and not exists (select 1 from public.vendor_credits c where c.client_id = p_client_id and c.hacienda_key = d.key)
  on conflict (client_id, hacienda_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Proveedor de la app con la misma cédula. Interna.
create or replace function public.inbox_vendor(p_client_id text, p_tax_id text) returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select v.id from public.vendors v where v.client_id = p_client_id and p_tax_id <> ''
  and ltrim(regexp_replace(v.tax_id,'\D','','g'),'0') = ltrim(regexp_replace(p_tax_id,'\D','','g'),'0')
  order by v.active desc, v.created_at limit 1 $$;

create or replace function public.list_vendor_inbox(p_client_id text)
returns table (id uuid, doc_type text, invoice_number text, issue_date date, due_date date, vendor_id uuid, vendor_name text,
  on_credit boolean, currency text, total numeric, suggested boolean)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_manage_payables(p_client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  return query
  select i.id, i.doc_type, substr(i.hacienda_key,22,20), i.issue_date,
    i.issue_date + greatest(case when i.on_credit then i.credit_days else 0 end, coalesce(v.credit_days,0)),
    v.id, coalesce(v.name, i.vendor_name), i.on_credit, i.currency, i.total,
    i.doc_type <> 'tiquete' and (coalesce(v.credit_days,0) > 0 or (i.on_credit and i.doc_type = 'factura'))
  from public.vendor_inbox i left join public.vendors v on v.id = public.inbox_vendor(i.client_id, i.vendor_tax_id)
  where i.client_id = p_client_id and i.status = 'nueva'
    and not exists (select 1 from public.vendor_bills b where b.client_id = i.client_id and b.hacienda_key = i.hacienda_key)
    and not exists (select 1 from public.vendor_credits c where c.client_id = i.client_id and c.hacienda_key = i.hacienda_key)
  order by i.issue_date desc, coalesce(v.name, i.vendor_name);
end;
$$;

create or replace function public.accept_vendor_inbox(p_client_id text, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare i public.vendor_inbox%rowtype; v public.vendors%rowtype; v_id uuid; n integer := 0; v_name text;
begin
  if not public.can_manage_payables(p_client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  for i in select * from public.vendor_inbox where client_id = p_client_id and id = any(p_ids) and status = 'nueva' order by issue_date, id for update loop
    v_id := public.inbox_vendor(i.client_id, i.vendor_tax_id);
    if v_id is null then
      -- Mismo nombre con otra cédula: se distingue, nunca se mezcla.
      v_name := i.vendor_name;
      if exists (select 1 from public.vendors x where x.client_id = i.client_id and lower(btrim(x.name)) = lower(btrim(v_name))) then
        v_name := left(v_name, 140) || ' (' || i.vendor_tax_id || ')';
      end if;
      insert into public.vendors (client_id, name, legal_name, tax_id, credit_days, notes)
      values (i.client_id, v_name, i.vendor_name, i.vendor_tax_id, case when i.on_credit then i.credit_days else 0 end, 'Creado desde una factura del correo') returning id into v_id;
    end if;
    select * into v from public.vendors where id = v_id;
    if i.doc_type = 'nota_credito' then
      insert into public.vendor_credits (client_id, vendor_id, hacienda_key, credit_number, issue_date, amount, notes)
      values (i.client_id, v_id, i.hacienda_key, substr(i.hacienda_key,22,20), i.issue_date, i.total, 'Del correo');
    else
      insert into public.vendor_bills (client_id, vendor_id, hacienda_key, invoice_number, issue_date, due_date, currency, total, source)
      values (i.client_id, v_id, i.hacienda_key, substr(i.hacienda_key,22,20), i.issue_date,
        i.issue_date + greatest(case when i.on_credit then i.credit_days else 0 end, v.credit_days), i.currency, i.total, 'correo');
    end if;
    update public.vendor_inbox set status = 'agregada', handled_at = now(), handled_by_name = public.current_profile_name() where id = i.id;
    n := n + 1;
  end loop;
  return n;
exception when unique_violation then
  raise exception 'INBOX_DUPLICATE' using errcode = '22023';
end;
$$;

create or replace function public.discard_vendor_inbox(p_client_id text, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  if not public.can_manage_payables(p_client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  update public.vendor_inbox set status = 'descartada', handled_at = now(), handled_by_name = public.current_profile_name(), reason = 'No va en cuentas por pagar'
    where client_id = p_client_id and id = any(p_ids) and status = 'nueva';
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.restore_vendor_inbox(p_client_id text, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  if not public.can_manage_payables(p_client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  update public.vendor_inbox set status = 'nueva', handled_at = null, handled_by_name = '', reason = ''
    where client_id = p_client_id and id = any(p_ids) and status = 'descartada';
  get diagnostics n = row_count;
  return n;
end;
$$;

alter table public.vendor_inbox enable row level security;
revoke all on public.vendor_inbox from anon, authenticated;
grant all on public.vendor_inbox to service_role;

revoke all on function public.load_vendor_inbox(text, jsonb), public.inbox_vendor(text, text) from public, anon, authenticated;
grant execute on function public.load_vendor_inbox(text, jsonb) to service_role;
revoke all on function public.list_vendor_inbox(text), public.accept_vendor_inbox(text, uuid[]), public.discard_vendor_inbox(text, uuid[]), public.restore_vendor_inbox(text, uuid[]) from public, anon;
grant execute on function public.list_vendor_inbox(text), public.accept_vendor_inbox(text, uuid[]), public.discard_vendor_inbox(text, uuid[]), public.restore_vendor_inbox(text, uuid[]) to authenticated;
commit;
