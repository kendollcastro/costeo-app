-- Comisiones: encontrar una cuenta por su número de orden de Invu sin saber el día.
-- Solo lee. Mismo permiso y mismas columnas que find_commission_orders, más el día.
create or replace function public.find_commission_order(p_client_id text, p_order_id text)
returns table (day date, order_id text, num_cita text, closed_time text, invoice text, table_name text, waiter text,
  guests integer, total numeric, base numeric, registered_provider text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_day date;
begin
  if not public.can_register_commissions(p_client_id) then
    raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501';
  end if;
  select o.day into v_day from public.invu_orders o where o.client_id = p_client_id and o.order_id = p_order_id and o.kind = 'closed';
  return query select v_day, f.* from public.find_commission_orders(p_client_id, v_day) f where f.order_id = p_order_id;
end;
$$;
revoke all on function public.find_commission_order(text, text) from public, anon;
grant execute on function public.find_commission_order(text, text) to authenticated;
