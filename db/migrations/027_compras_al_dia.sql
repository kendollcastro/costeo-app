-- ============================================================
-- SiwaFood — 027: compras al día
-- Ejecutar después de la 026. Idempotente, en una sola transacción.
--  * Compras sin factura electrónica (feria, pulpería): se anotan a mano y suman en Resultados.
--  * Las facturas del correo se traen solas varias veces al día. Quedan en la bandeja:
--    a Cuentas por pagar solo entran cuando una persona las confirma.
--  * Queda anotada la última revisión del correo, para saber si dejó de funcionar.
-- ============================================================
begin;

create table if not exists public.manual_purchases (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  day date not null,
  vendor text not null check (length(btrim(vendor)) between 1 and 120),
  amount numeric(14,2) not null check (amount > 0 and amount <= 100000000),
  category text not null check (category in ('comida','bebida','limpieza','servicio','otro')),
  note text not null default '' check (length(note) <= 200),
  created_by uuid default auth.uid(), created_by_name text not null default '', created_at timestamptz not null default now(),
  voided_at timestamptz, voided_by_name text not null default ''
);
create index if not exists idx_manual_purchases_day on public.manual_purchases (client_id, day);

create table if not exists public.inbox_checks (
  client_id text primary key references public.clients(id) on delete cascade,
  last_try timestamptz not null default now(), last_ok timestamptz, last_error text not null default ''
);

create or replace function public.add_manual_purchase(p_client_id text, p_day date, p_vendor text, p_amount numeric, p_category text, p_note text default '') returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r uuid; today date := (now() at time zone 'America/Costa_Rica')::date;
begin
  if not (public.can_manage_payables(p_client_id) and public.can_view_results(p_client_id)) then raise exception 'RESULTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_day is null or p_day > today or p_day < today - 400 or p_amount is null or p_amount <= 0 or p_amount > 100000000
     or length(btrim(coalesce(p_vendor,''))) not between 1 and 120 or length(coalesce(p_note,'')) > 200
     or p_category is null or p_category not in ('comida','bebida','limpieza','servicio','otro') then
    raise exception 'RESULTS_PURCHASE' using errcode = '22023';
  end if;
  insert into public.manual_purchases (client_id, day, vendor, amount, category, note, created_by_name)
  values (p_client_id, p_day, btrim(p_vendor), round(p_amount,2), p_category, btrim(coalesce(p_note,'')), public.current_profile_name()) returning id into r;
  return r;
end;
$$;

-- No se borra: queda quién la quitó y cuándo.
create or replace function public.void_manual_purchase(p_client_id text, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not (public.can_manage_payables(p_client_id) and public.can_view_results(p_client_id)) then raise exception 'RESULTS_FORBIDDEN' using errcode = '42501'; end if;
  update public.manual_purchases set voided_at = now(), voided_by_name = public.current_profile_name()
    where client_id = p_client_id and id = p_id and voided_at is null;
  if not found then raise exception 'RESULTS_PURCHASE' using errcode = '22023'; end if;
end;
$$;

-- Solo la función del correo. Un error no borra la última revisión buena.
create or replace function public.mark_inbox_check(p_client_id text, p_error text) returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into public.inbox_checks (client_id, last_try, last_ok, last_error)
  values (p_client_id, now(), case when p_error = '' then now() end, left(p_error,60))
  on conflict (client_id) do update set last_try = now(), last_error = excluded.last_error,
    last_ok = coalesce(excluded.last_ok, public.inbox_checks.last_ok);
$$;

create or replace function public.get_results(p_client_id text, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare r jsonb;
begin
  if not public.can_view_results(p_client_id) then raise exception 'RESULTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'RESULTS_RANGE' using errcode = '22023'; end if;
  with pays as (
    -- Gerencia y cuentas personales no son plata que entra: se saca su parte de cada orden.
    select o.day, o.net,
      (select sum((x->>'amount')::numeric) from jsonb_array_elements(o.payments) x) as paid,
      (select sum((x->>'amount')::numeric) from jsonb_array_elements(o.payments) x where public.cash_bucket(x->>'name') = 'internal') as internal
    from public.invu_orders o where o.client_id = p_client_id and o.day between p_from and p_to
  ), sales as (
    select to_char(day,'YYYY-MM') as month, round(sum(net),2) as net,
      round(sum(case when coalesce(paid,0) <> 0 then net * least(1, greatest(0, coalesce(internal,0) / paid)) else 0 end),2) as internal,
      max(day) as last_day
    from pays group by 1
  ), names as (
    select distinct on (k) k, name from (
      select public.purchase_vendor_key(v.tax_id, v.name) as k, v.name, v.active, v.created_at from public.vendors v where v.client_id = p_client_id) q
    order by k, active desc, created_at
  ), docs as (
    select coalesce(nullif(b.hacienda_key,''), 'b:' || b.id) as key, public.purchase_vendor_key(v.tax_id, v.name) as vk, v.name as vendor,
      b.invoice_number as number, b.issue_date as date, b.currency, b.total, 'credito' as kind
    from public.vendor_bills b join public.vendors v on v.id = b.vendor_id
    where b.client_id = p_client_id and b.voided_at is null and b.issue_date between p_from and p_to
    union all
    select coalesce(nullif(c.hacienda_key,''), 'c:' || c.id), public.purchase_vendor_key(v.tax_id, v.name), v.name,
      c.credit_number, c.issue_date, 'CRC', -c.amount, 'nota'
    from public.vendor_credits c join public.vendors v on v.id = c.vendor_id
    where c.client_id = p_client_id and c.issue_date between p_from and p_to
    union all
    select i.hacienda_key, public.purchase_vendor_key(i.vendor_tax_id, i.vendor_name), i.vendor_name,
      substr(i.hacienda_key,22,20), i.issue_date, i.currency, case when i.doc_type = 'nota_credito' then -i.total else i.total end,
      case when i.doc_type = 'nota_credito' then 'nota' else 'contado' end
    from public.vendor_inbox i
    where i.client_id = p_client_id and i.issue_date between p_from and p_to
      -- Incluye las anuladas a propósito: si se anuló en Cuentas por pagar, no vuelve a entrar por el correo.
      and not exists (select 1 from public.vendor_bills b where b.client_id = i.client_id and b.hacienda_key = i.hacienda_key)
      and not exists (select 1 from public.vendor_credits c where c.client_id = i.client_id and c.hacienda_key = i.hacienda_key)
    union all
    select 'm:' || m.id, public.purchase_vendor_key('', m.vendor), m.vendor, m.note, m.day, 'CRC', m.amount, 'manual'
    from public.manual_purchases m
    where m.client_id = p_client_id and m.voided_at is null and m.day between p_from and p_to
  )
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(to_jsonb(s) order by s.month) from sales s), '[]'::jsonb),
    'docs', coalesce((select jsonb_agg(jsonb_build_object('key',d.key,'vendor_key',d.vk,'vendor',coalesce(n.name,d.vendor),'number',d.number,
        'date',d.date,'currency',d.currency,'total',d.total,'kind',d.kind,'vendor_category',vc.category,'doc_category',coalesce(dc.category, mp.category)) order by d.date desc, d.key)
      from docs d left join names n on n.k = d.vk
      left join public.purchase_categories vc on vc.client_id = p_client_id and vc.scope = 'vendor' and vc.key = d.vk
      left join public.purchase_categories dc on dc.client_id = p_client_id and dc.scope = 'doc' and dc.key = d.key
      left join public.manual_purchases mp on d.kind = 'manual' and mp.client_id = p_client_id and 'm:' || mp.id = d.key), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'concept',e.concept,'currency',e.currency,'amount',e.amount,'frequency',e.frequency) order by e.concept)
      from public.fixed_expenses e where e.client_id = p_client_id and e.active), '[]'::jsonb),
    'expense_payments', coalesce((select jsonb_agg(to_jsonb(q)) from (select to_char(period,'YYYY-MM') as month, expense_id, sum(amount) as amount
      from public.fixed_expense_payments where client_id = p_client_id and period between p_from and p_to group by 1,2) q), '[]'::jsonb),
    -- El último tipo de cambio anterior al periodo también viene: sirve hasta que se escriba otro.
    'costs', coalesce((select jsonb_agg(jsonb_build_object('month',to_char(m.month,'YYYY-MM'),'key',m.key,'amount',m.amount)) from public.month_costs m
      where m.client_id = p_client_id and m.month <= p_to and (m.month >= p_from or m.key = 'dolar')), '[]'::jsonb),
    'commissions', coalesce((select jsonb_agg(to_jsonb(q)) from (select to_char(day,'YYYY-MM') as month, sum(amount) as amount
      from public.commissions where client_id = p_client_id and status <> 'anulada' and day between p_from and p_to group by 1) q), '[]'::jsonb),
    'mail_checked', (select jsonb_build_object('at', k.last_ok, 'failing', k.last_error <> '') from public.inbox_checks k where k.client_id = p_client_id),
    'mail_from', (select min(issue_date) from public.vendor_inbox where client_id = p_client_id)
  ) into r;
  return r;
end;
$$;

-- Usa la misma dirección y llave que ya están en Vault para invu-sync.
create or replace function public.trigger_facturas_sync() returns bigint
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_url text; v_key text; r bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'invu_sync_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'invu_sync_service_role_key' limit 1;
  if coalesce(v_key,'') = '' or coalesce(v_url,'') not like '%/invu-sync%' then
    raise warning 'facturas-sync: faltan la dirección o la llave en Vault';
    return null;
  end if;
  select net.http_post(url := replace(v_url, '/invu-sync', '/facturas-sync'), body := jsonb_build_object('source','cron'),
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || v_key), timeout_milliseconds := 140000) into r;
  return r;
end;
$$;

alter table public.manual_purchases enable row level security;
alter table public.inbox_checks enable row level security;
revoke all on public.manual_purchases, public.inbox_checks from anon, authenticated;
grant all on public.manual_purchases, public.inbox_checks to service_role;
revoke all on function public.add_manual_purchase(text, date, text, numeric, text, text), public.void_manual_purchase(text, uuid),
  public.mark_inbox_check(text, text), public.trigger_facturas_sync(), public.get_results(text, date, date) from public, anon, authenticated;
grant execute on function public.add_manual_purchase(text, date, text, numeric, text, text), public.void_manual_purchase(text, uuid),
  public.get_results(text, date, date) to authenticated;
grant execute on function public.mark_inbox_check(text, text), public.trigger_facturas_sync() to service_role;

-- 5:40 a. m., 11:40 a. m., 3:40 p. m. y 8:40 p. m. de Costa Rica (UTC-6).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'facturas-sync';
    perform cron.schedule('facturas-sync', '40 2,11,17,21 * * *', 'select public.trigger_facturas_sync();');
  end if;
end $$;
commit;
