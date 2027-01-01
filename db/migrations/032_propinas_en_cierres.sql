-- Propinas voluntarias del día para Cierres. Solo lectura: no cambia ningún total.
-- Lo cobrado en una cuenta = total + 10 % de servicio + propina, así que la propina es lo que queda.
-- Si el total del día de Invu no coincide con las cuentas, la diferencia sale en un renglón sin cuenta.
create or replace function public.cash_day_tips(p_client_id text, p_day date)
returns table(order_id text, table_name text, waiter text, closed_time text, bucket text, amount numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.can_view_closings(p_client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  return query
  with per_order as (
    select o.order_id, o.table_name, o.waiter, o.closed_time,
           case when count(distinct public.cash_bucket(p->>'name')) = 1 then min(public.cash_bucket(p->>'name')) else 'mixed' end as bucket,
           round(sum((p->>'amount')::numeric) - o.total - o.net * 0.1, 2) as amount
    from public.invu_orders o cross join lateral jsonb_array_elements(o.payments) p
    where o.client_id = p_client_id and o.day = p_day and o.kind = 'closed' and o.total > 0
    group by o.order_id, o.table_name, o.waiter, o.closed_time, o.total, o.net
  ), tips as (
    select * from per_order t where t.amount > 1
  ), rest as (
    select s.voluntary_tips - coalesce((select sum(t.amount) from tips t), 0) as amount
    from public.invu_daily_sales s where s.client_id = p_client_id and s.day = p_day
  )
  select t.order_id, t.table_name, t.waiter, t.closed_time, t.bucket, t.amount from tips t
  union all
  select null, '', '', '', 'unknown', round(r.amount, 2) from rest r where abs(r.amount) > 1
  order by 4, 1;
end;
$$;
revoke all on function public.cash_day_tips(text, date) from public, anon;
grant execute on function public.cash_day_tips(text, date) to authenticated, service_role;
