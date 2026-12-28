-- ============================================================
-- SiwaFood — 022: pagos de comisiones con comprobante
-- Ejecutar después de la 021. Idempotente, en una sola transacción.
--  * Cada transferencia queda como UN pago que cubre una o varias comisiones.
--  * Comprobantes (foto, captura o PDF) en un bucket privado propio, como en
--    cuentas por pagar (019): se quitan con motivo, nunca se borran.
--  * Desmarcar devuelve a pendiente todo lo que cubría ese pago.
--  * "Corregir monto" cuando la orden cambió en Invu, sin perder el martes.
--  * Todo es solo de quien paga: Salón no ve pagos ni comprobantes.
-- ============================================================
begin;

create table if not exists public.commission_payments (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  provider_id uuid not null references public.commission_providers(id) on delete restrict,
  paid_date date not null,
  method text not null check (method in ('sinpe','transferencia','efectivo')),
  reference text not null default '' check (length(reference) <= 120),
  amount numeric(14,2) not null check (amount > 0),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  voided_at timestamptz, void_reason text not null default '',
  unique (id, client_id)
);
alter table public.commissions add column if not exists payment_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'commissions_payment_fk') then
    alter table public.commissions add constraint commissions_payment_fk
      foreign key (payment_id, client_id) references public.commission_payments(id, client_id) on delete restrict;
  end if;
end $$;
create index if not exists idx_commissions_payment on public.commissions (payment_id) where payment_id is not null;

create table if not exists public.commission_payment_receipts (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  payment_id uuid not null,
  path text not null unique,
  file_name text not null default '' check (length(file_name) <= 200),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  removed_at timestamptz, removed_reason text not null default '',
  foreign key (payment_id, client_id) references public.commission_payments(id, client_id) on delete restrict
);
create index if not exists idx_commission_receipts_payment on public.commission_payment_receipts (payment_id) where removed_at is null;

-- Pagos -------------------------------------------------------------------------
create or replace function public.pay_commissions(p_ids uuid[], p_date date, p_method text, p_reference text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.commissions%rowtype; v_provider uuid; v_client text; v_total numeric := 0; n integer := 0; v uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'COMMISSION_NOTHING_SELECTED' using errcode = '22023'; end if;
  for r in select * from public.commissions where id = any(p_ids) order by id for update loop
    if not public.can_pay_commissions(r.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
    if r.status <> 'pendiente' then raise exception 'COMMISSION_NOT_PENDING' using errcode = '22023'; end if;
    if v_provider is not null and v_provider <> r.provider_id then raise exception 'COMMISSION_ONE_PROVIDER' using errcode = '22023'; end if;
    v_provider := r.provider_id; v_client := r.client_id;
    if p_date is null or p_date > public.client_today(r.client_id) or p_date < r.day then
      raise exception 'COMMISSION_PAY_DATE' using errcode = '22023';
    end if;
    if p_method is null or p_method not in ('sinpe','transferencia','efectivo') then
      raise exception 'COMMISSION_PAY_METHOD' using errcode = '22023';
    end if;
    if abs(coalesce(public.commission_base(r.client_id, r.order_id), 0) - r.base) > 0.01 then
      raise exception 'COMMISSION_ORDER_CHANGED' using errcode = '22023';
    end if;
    v_total := v_total + r.amount; n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  insert into public.commission_payments (client_id, provider_id, paid_date, method, reference, amount, created_by, created_by_name)
  values (v_client, v_provider, p_date, p_method, left(btrim(coalesce(p_reference,'')),120), v_total, auth.uid(), public.current_profile_name())
  returning id into v;
  update public.commissions set status = 'pagada', payment_id = v, paid_date = p_date, paid_method = p_method,
      paid_reference = left(btrim(coalesce(p_reference,'')),120), paid_by = auth.uid(), paid_by_name = public.current_profile_name()
    where id = any(p_ids);
  return v;
end;
$$;

-- La versión anterior de la app sigue funcionando: también crea el pago.
create or replace function public.mark_commissions_paid(p_ids uuid[], p_date date, p_method text, p_reference text default '')
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.pay_commissions(p_ids, p_date, p_method, p_reference);
  return (select count(distinct x) from unnest(p_ids) x);
end;
$$;

create or replace function public.unmark_commission_paid(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.commissions%rowtype;
begin
  select * into c from public.commissions where id = p_id for update;
  if not found or not public.can_pay_commissions(c.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if c.status <> 'pagada' then raise exception 'COMMISSION_NOT_PAID' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'COMMISSION_REASON_REQUIRED' using errcode = '22023'; end if;
  -- Un pago es una sola transferencia: se devuelve completo.
  update public.commissions x set status = 'pendiente', payment_id = null, paid_date = null, paid_method = null, paid_reference = '',
      paid_by = null, paid_by_name = '',
      notes = concat_ws(E'\n', nullif(x.notes,''), format('Pago%s desmarcado por %s: %s',
        coalesce(to_char(x.paid_date,' "del" DD/MM/YYYY'),''), public.current_profile_name(), left(btrim(p_reason),300)))
    where x.id = p_id or (c.payment_id is not null and x.payment_id = c.payment_id);
  update public.commission_payments set voided_at = now(), void_reason = left(btrim(p_reason),300) || ' — ' || public.current_profile_name()
    where id = c.payment_id;
end;
$$;

create or replace function public.refresh_commission(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.commissions%rowtype; v_base numeric;
begin
  select * into c from public.commissions where id = p_id for update;
  if not found or not public.can_pay_commissions(c.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if c.status <> 'pendiente' then raise exception 'COMMISSION_NOT_PENDING' using errcode = '22023'; end if;
  v_base := public.commission_base(c.client_id, c.order_id);
  if coalesce(v_base, 0) <= 0 then raise exception 'COMMISSION_NO_BASE' using errcode = '22023'; end if;
  if abs(v_base - c.base) <= 0.01 then return; end if;
  update public.commissions set base = v_base, amount = round(v_base * pct / 100, 2),
      total = (select o.total from public.invu_orders o where o.client_id = c.client_id and o.order_id = c.order_id),
      notes = concat_ws(E'\n', nullif(notes,''), format('Monto corregido por %s: antes %s', public.current_profile_name(), c.amount))
    where id = p_id;
end;
$$;

-- Comprobantes --------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-comisiones', 'comprobantes-comisiones', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.commission_receipt_path_ok(p_path text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select p_path ~ '^[A-Za-z0-9_-]+/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'
  and exists (select 1 from public.commission_payments p where p.client_id = split_part(p_path,'/',1) and p.id::text = split_part(p_path,'/',2) and p.voided_at is null) $$;

create or replace function public.add_commission_receipt(p_payment_id uuid, p_path text, p_file_name text, p_mime text)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.commission_payments%rowtype; v uuid;
begin
  select * into p from public.commission_payments where id = p_payment_id for update;
  if not found or not public.can_pay_commissions(p.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if p.voided_at is not null then raise exception 'COMMISSION_NOT_PAID' using errcode = '22023'; end if;
  if p_path is null or p_path not like p.client_id || '/' || p.id || '/%' or not public.commission_receipt_path_ok(p_path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes-comisiones' and o.name = p_path) then
    raise exception 'RECEIPT_FILE' using errcode = '22023';
  end if;
  if (select count(*) from public.commission_payment_receipts r where r.payment_id = p.id and r.removed_at is null) >= 5 then
    raise exception 'RECEIPT_LIMIT' using errcode = '22023';
  end if;
  insert into public.commission_payment_receipts (client_id, payment_id, path, file_name, mime, created_by, created_by_name)
  values (p.client_id, p.id, p_path, left(btrim(coalesce(p_file_name,'')),200), p_mime, auth.uid(), public.current_profile_name())
  returning id into v;
  return v;
end;
$$;

create or replace function public.remove_commission_receipt(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.commission_payment_receipts%rowtype;
begin
  select * into r from public.commission_payment_receipts where id = p_id for update;
  if not found or not public.can_pay_commissions(r.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if r.removed_at is not null then raise exception 'RECEIPT_FILE' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'COMMISSION_REASON_REQUIRED' using errcode = '22023'; end if;
  update public.commission_payment_receipts set removed_at = now(),
    removed_reason = left(btrim(p_reason),400) || ' — ' || public.current_profile_name() where id = p_id;
end;
$$;

-- RLS -------------------------------------------------------------------------
alter table public.commission_payments enable row level security;
alter table public.commission_payment_receipts enable row level security;
revoke all on public.commission_payments, public.commission_payment_receipts from anon, authenticated;
grant all on public.commission_payments, public.commission_payment_receipts to service_role;
grant select on public.commission_payments, public.commission_payment_receipts to authenticated;
drop policy if exists commission_payments_select on public.commission_payments;
create policy commission_payments_select on public.commission_payments for select to authenticated using (public.can_pay_commissions(client_id));
drop policy if exists commission_payment_receipts_select on public.commission_payment_receipts;
create policy commission_payment_receipts_select on public.commission_payment_receipts for select to authenticated using (public.can_pay_commissions(client_id));

drop policy if exists comprobantes_comisiones_insert on storage.objects;
create policy comprobantes_comisiones_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes-comisiones' and public.can_pay_commissions(split_part(name,'/',1)) and public.commission_receipt_path_ok(name));
drop policy if exists comprobantes_comisiones_select on storage.objects;
create policy comprobantes_comisiones_select on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes-comisiones' and public.can_pay_commissions(split_part(name,'/',1)));

revoke all on function public.pay_commissions(uuid[], date, text, text), public.mark_commissions_paid(uuid[], date, text, text), public.unmark_commission_paid(uuid, text),
  public.refresh_commission(uuid), public.commission_receipt_path_ok(text), public.add_commission_receipt(uuid, text, text, text), public.remove_commission_receipt(uuid, text) from public, anon;
grant execute on function public.pay_commissions(uuid[], date, text, text), public.mark_commissions_paid(uuid[], date, text, text), public.unmark_commission_paid(uuid, text),
  public.refresh_commission(uuid), public.commission_receipt_path_ok(text), public.add_commission_receipt(uuid, text, text, text), public.remove_commission_receipt(uuid, text) to authenticated;
commit;
