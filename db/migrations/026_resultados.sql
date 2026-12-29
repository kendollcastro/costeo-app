-- ============================================================
-- SiwaFood — 026: resultados del restaurante (lo que entró contra lo que salió)
-- Ejecutar después de la 025. Idempotente, en una sola transacción.
--  * Solo lee ventas, facturas, bandeja del correo, gastos fijos y comisiones; no los cambia.
--  * Guarda dos cosas: la categoría de cada proveedor (o de una factura suelta) y
--    los montos del mes que se escriben a mano (gastos, planilla, tipo de cambio).
--  * Lo ven dueña, administración, contador y consultor. Escriben los que registran pagos.
-- ============================================================
begin;

alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','results','personal','schedules','clock','service','payroll','personal_accounts','aguinaldo',
   'settlements','ccss','waste','closings','commissions','payables','inventory'));

create or replace function public.can_view_results(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or (public.has_client_role(p_client_id, array['owner','manager','accountant'])
    and not exists (select 1 from public.section_access a join public.profiles p on p.id = auth.uid()
      where a.client_id = p_client_id and a.section = 'results' and not a.allowed and a.role in ('all', p.role)));
$$;

create table if not exists public.purchase_categories (
  client_id text not null references public.clients(id) on delete restrict,
  scope text not null check (scope in ('vendor','doc')),
  key text not null check (length(key) between 1 and 200),
  category text not null check (category in ('comida','bebida','limpieza','servicio','otro','personal')),
  updated_by_name text not null default '', updated_at timestamptz not null default now(),
  primary key (client_id, scope, key)
);
create table if not exists public.month_costs (
  client_id text not null references public.clients(id) on delete restrict,
  month date not null check (extract(day from month) = 1),
  key text not null check (length(key) between 1 and 60),   -- 'planilla', 'dolar' o el id del gasto fijo
  amount numeric(14,2) not null check (amount >= 0),
  updated_by_name text not null default '', updated_at timestamptz not null default now(),
  primary key (client_id, month, key)
);

-- Un proveedor es su cédula; sin cédula, su nombre. Interna.
create or replace function public.purchase_vendor_key(p_tax_id text, p_name text) returns text
language sql immutable set search_path = public, pg_temp
as $$ select coalesce(nullif(ltrim(regexp_replace(coalesce(p_tax_id,''),'\D','','g'),'0'),''), 'n:' || lower(btrim(p_name))) $$;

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
  )
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(to_jsonb(s) order by s.month) from sales s), '[]'::jsonb),
    'docs', coalesce((select jsonb_agg(jsonb_build_object('key',d.key,'vendor_key',d.vk,'vendor',coalesce(n.name,d.vendor),'number',d.number,
        'date',d.date,'currency',d.currency,'total',d.total,'kind',d.kind,'vendor_category',vc.category,'doc_category',dc.category) order by d.date desc, d.key)
      from docs d left join names n on n.k = d.vk
      left join public.purchase_categories vc on vc.client_id = p_client_id and vc.scope = 'vendor' and vc.key = d.vk
      left join public.purchase_categories dc on dc.client_id = p_client_id and dc.scope = 'doc' and dc.key = d.key), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'concept',e.concept,'currency',e.currency,'amount',e.amount,'frequency',e.frequency) order by e.concept)
      from public.fixed_expenses e where e.client_id = p_client_id and e.active), '[]'::jsonb),
    'expense_payments', coalesce((select jsonb_agg(to_jsonb(q)) from (select to_char(period,'YYYY-MM') as month, expense_id, sum(amount) as amount
      from public.fixed_expense_payments where client_id = p_client_id and period between p_from and p_to group by 1,2) q), '[]'::jsonb),
    -- El último tipo de cambio anterior al periodo también viene: sirve hasta que se escriba otro.
    'costs', coalesce((select jsonb_agg(jsonb_build_object('month',to_char(m.month,'YYYY-MM'),'key',m.key,'amount',m.amount)) from public.month_costs m
      where m.client_id = p_client_id and m.month <= p_to and (m.month >= p_from or m.key = 'dolar')), '[]'::jsonb),
    'commissions', coalesce((select jsonb_agg(to_jsonb(q)) from (select to_char(day,'YYYY-MM') as month, sum(amount) as amount
      from public.commissions where client_id = p_client_id and status <> 'anulada' and day between p_from and p_to group by 1) q), '[]'::jsonb),
    'mail_from', (select min(issue_date) from public.vendor_inbox where client_id = p_client_id)
  ) into r;
  return r;
end;
$$;

-- Nulo quita la categoría.
create or replace function public.set_purchase_category(p_client_id text, p_scope text, p_key text, p_category text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not (public.can_manage_payables(p_client_id) and public.can_view_results(p_client_id)) then raise exception 'RESULTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_category is null then
    delete from public.purchase_categories where client_id = p_client_id and scope = p_scope and key = p_key;
    return;
  end if;
  insert into public.purchase_categories (client_id, scope, key, category, updated_by_name)
  values (p_client_id, p_scope, p_key, p_category, public.current_profile_name())
  on conflict (client_id, scope, key) do update set category = excluded.category, updated_by_name = excluded.updated_by_name, updated_at = now();
end;
$$;

-- p_items: [{"key": "...", "amount": 0}]. Sin monto (null) borra lo escrito.
create or replace function public.set_month_costs(p_client_id text, p_month date, p_items jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not (public.can_manage_payables(p_client_id) and public.can_view_results(p_client_id)) then raise exception 'RESULTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100
     or exists (select 1 from jsonb_to_recordset(p_items) as x(key text, amount numeric)
       where x.key is null or x.amount < 0 or x.amount > 1000000000 or (x.key = 'dolar' and x.amount not between 100 and 2000)
         or (x.key not in ('planilla','dolar') and not exists (select 1 from public.fixed_expenses e where e.client_id = p_client_id and e.id::text = x.key))) then
    raise exception 'RESULTS_COST' using errcode = '22023';
  end if;
  delete from public.month_costs m using jsonb_to_recordset(p_items) as x(key text, amount numeric)
    where m.client_id = p_client_id and m.month = p_month and m.key = x.key and x.amount is null;
  insert into public.month_costs (client_id, month, key, amount, updated_by_name)
  select p_client_id, p_month, x.key, x.amount, public.current_profile_name()
    from jsonb_to_recordset(p_items) as x(key text, amount numeric) where x.amount is not null
  on conflict (client_id, month, key) do update set amount = excluded.amount, updated_by_name = excluded.updated_by_name, updated_at = now();
end;
$$;

-- Las tablas no se leen directo: todo pasa por las funciones.
alter table public.purchase_categories enable row level security;
alter table public.month_costs enable row level security;
revoke all on public.purchase_categories, public.month_costs from anon, authenticated;
grant all on public.purchase_categories, public.month_costs to service_role;
revoke all on function public.can_view_results(text), public.purchase_vendor_key(text, text), public.get_results(text, date, date),
  public.set_purchase_category(text, text, text, text), public.set_month_costs(text, date, jsonb) from public, anon, authenticated;
grant execute on function public.can_view_results(text), public.get_results(text, date, date),
  public.set_purchase_category(text, text, text, text), public.set_month_costs(text, date, jsonb) to authenticated;
commit;
