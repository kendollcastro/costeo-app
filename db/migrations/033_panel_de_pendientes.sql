-- Panel de pendientes: una sola consulta con lo que falta hacer. Solo lectura, no guarda nada.
-- La ven la dueña, administración y el consultor. De la planilla no salen montos.
create or replace function public.pending_tasks(p_client_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_today date; v_from date; v_next date; r jsonb;
begin
  if not public.has_client_role(p_client_id, array['owner','manager']) then
    raise exception 'TASKS_FORBIDDEN' using errcode = '42501';
  end if;
  v_today := public.client_today(p_client_id);
  v_next := date_trunc('week', v_today)::date + 7;
  select greatest(coalesce(start_day, v_today - 62), v_today - 62) into v_from from public.cash_settings where client_id = p_client_id;
  v_from := coalesce(v_from, v_today);   -- sin configuración de caja no se piden cierres

  with closing as (
    select d.day, d.state from public.cash_closing_days(p_client_id, least(v_from, v_today - 1), v_today - 1) d
    where d.day >= v_from and d.state in ('falta','borrador','sin_actualizar')
  ), bill as (
    select b.due_date, b.currency, public.vendor_bill_balance(b.id) as balance
    from public.vendor_bills b where b.client_id = p_client_id and b.voided_at is null and b.due_date <= v_today + 3
  ), t as (
    select case state when 'falta' then 'closing_missing' when 'borrador' then 'closing_draft' else 'invu_stale' end as key,
      count(*) as n, null::numeric as crc, null::numeric as usd, min(day) as since, array_agg(day order by day) as days, null::text[] as names
    from closing group by state
    union all
    select case when due_date < v_today then 'bills_overdue' else 'bills_soon' end, count(*),
      coalesce(sum(balance) filter (where currency = 'CRC'), 0), coalesce(sum(balance) filter (where currency = 'USD'), 0), min(due_date), null, null
    from bill where balance > 1 group by 1
    union all
    select 'inbox_new', count(*), null, null, min(issue_date), null, null from public.vendor_inbox where client_id = p_client_id and status = 'nueva'
    union all
    select 'payroll_draft', count(*), null, null, min(end_date), null, null from public.payroll_periods
      where client_id = p_client_id and status in ('draft','review') and end_date <= v_today
    union all
    select 'payroll_unpaid', count(*), null, null, min(p.end_date), null, null from public.payroll_lines l join public.payroll_periods p on p.id = l.period_id
      where p.client_id = p_client_id and p.status = 'approved' and l.paid_at is null and l.net > 0
    union all
    select 'service_open', count(*), null, null, min(end_day), null, null from public.service_periods
      where client_id = p_client_id and status <> 'paid' and end_day < v_today
    union all
    -- Quien junta su comisión para comer no se paga los martes.
    select 'commissions_due', count(*), coalesce(sum(c.amount), 0), null, min(c.due_date), null, null from public.commissions c join public.commission_providers p on p.id = c.provider_id
      where c.client_id = p_client_id and c.status = 'pendiente' and c.due_date <= v_today and not coalesce(p.accumulates, false)
    union all
    select 'fixed_due', count(*), coalesce(sum(f.amount) filter (where f.currency = 'CRC'), 0), coalesce(sum(f.amount) filter (where f.currency = 'USD'), 0), null, null, array_agg(f.concept order by f.concept)
      from public.fixed_expenses f
      where f.client_id = p_client_id and f.active and f.frequency = 'mensual' and f.pay_day ~ '^\d{1,2}$'
        and case when f.pay_day ~ '^\d{1,2}$' then f.pay_day::int else 99 end <= extract(day from v_today)
        and not exists (select 1 from public.fixed_expense_payments x where x.expense_id = f.id and date_trunc('month', x.period) = date_trunc('month', v_today))
    union all
    select 'count_due', count(*), null, null, min(a.last), null, array_agg(a.area order by a.area) from (
      select p.area, (select max(c.count_day) from public.stock_counts c where c.client_id = p_client_id and c.area = p.area and c.submitted_at is not null and c.status <> 'anulado') as last
      from public.count_products p where p.client_id = p_client_id and p.active group by p.area) a
      where a.last is null or v_today - a.last >= 7
    union all
    select 'count_review', count(*), null, null, min(count_day), null, array_agg(area order by area) from public.stock_counts where client_id = p_client_id and status = 'enviado'
    union all
    select 'list_draft', count(*), null, null, min((created_at at time zone 'America/Costa_Rica')::date), null, null from public.purchase_lists where client_id = p_client_id and status = 'borrador'
    union all
    select 'orders_open', count(*), null, null, null, null, array_agg(o.vendor_name order by o.vendor_name) from public.purchase_orders o join public.purchase_lists l on l.id = o.list_id
      where o.client_id = p_client_id and l.status = 'aprobada' and o.received_at is null
    union all
    -- El horario de la otra semana se pide desde el jueves, a las áreas que lo llevan.
    select 'schedule_next', count(*), null, null, v_next, null, array_agg(a.area order by a.area) from (
      select distinct s.area from public.schedules s where s.client_id = p_client_id and s.week_start between v_next - 28 and v_next - 7) a
      where extract(isodow from v_today) >= 4
        and not exists (select 1 from public.schedules s where s.client_id = p_client_id and s.area = a.area and s.week_start = v_next and s.status = 'published')
    union all
    select 'waste_review', count(*), null, null, min(day), null, null from public.waste_entries where client_id = p_client_id and status = 'registrada'
    union all
    select 'receipts_missing', count(*), null, null, min(p.paid_date), null, null from public.vendor_payments p
      where p.client_id = p_client_id and p.voided_at is null and p.method <> 'efectivo'
        and not exists (select 1 from public.vendor_payment_receipts r where r.payment_id = p.id and r.removed_at is null)
    union all
    select 'allies_due', count(*), null, null, min(next_step_date), null, null from public.prospects
      where client_id = p_client_id and next_step_date <= v_today and status not in ('aliado','no_interesado','no_contactar')
  )
  select jsonb_build_object('today', v_today, 'tasks', coalesce(jsonb_agg(jsonb_build_object(
    'key', key, 'count', n, 'crc', crc, 'usd', usd, 'since', since, 'days', coalesce(to_jsonb(days), '[]'), 'names', coalesce(to_jsonb(names), '[]'))), '[]')) into r
  from t where n > 0;
  return r;
end;
$$;
revoke all on function public.pending_tasks(text) from public, anon;
grant execute on function public.pending_tasks(text) to authenticated, service_role;
