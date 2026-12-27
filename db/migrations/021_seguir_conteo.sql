-- ============================================================
-- SiwaFood — 021: seguir un conteo que ya se envió
-- Ejecutar después de la 020. Idempotente, en una sola transacción.
--  * Quien cuenta el área puede retomar un conteo enviado, de hoy o de ayer,
--    mientras nadie lo haya revisado. Queda en la bitácora del conteo.
--  * Al volver a enviarlo, la lista de compras se actualiza.
-- ============================================================
begin;
alter table public.purchase_list_counts add column if not exists submitted_at timestamptz;

create or replace function public.continue_stock_count(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype;
begin
  select * into c from public.stock_counts where id = p_id for update;
  if not found or not public.can_count_area(c.client_id, c.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if c.status <> 'enviado' or c.count_day < public.client_today(c.client_id) - 1 then raise exception 'COUNT_CLOSED' using errcode = '22023'; end if;
  if exists (select 1 from public.stock_counts where client_id = c.client_id and area = c.area and status = 'abierto') then
    raise exception 'COUNT_ALREADY_OPEN' using errcode = '22023';
  end if;
  update public.stock_counts set status = 'abierto', log = concat_ws(E'\n', nullif(c.log,''),
    format('%s · seguir · %s: enviado a las %s con %s productos', to_char(now() at time zone 'America/Costa_Rica','DD/MM/YYYY HH24:MI'),
      public.current_profile_name(), to_char(c.submitted_at at time zone 'America/Costa_Rica','HH24:MI'),
      (select count(*) from public.stock_count_lines where count_id = c.id))) where id = c.id;
  -- La lista de compras hecha con lo anterior queda por actualizar al volver a enviarlo.
  update public.purchase_list_counts set submitted_at = null where count_id = c.id;
end;
$$;

create or replace function public.add_count_to_purchase_list(p_count_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype; v_list uuid;
begin
  select * into c from public.stock_counts where id = p_count_id;
  if not found or not public.can_count_area(c.client_id, c.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if c.status not in ('enviado','revisado') then raise exception 'PURCHASE_COUNT' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('purchase:' || c.client_id));
  select l.id into v_list from public.purchase_lists l join public.purchase_list_counts x on x.list_id = l.id
   where x.count_id = c.id and l.status <> 'anulada' and x.submitted_at = c.submitted_at limit 1;
  if found then return v_list; end if;
  select id into v_list from public.purchase_lists where client_id = c.client_id and status = 'borrador';
  if v_list is null then
    insert into public.purchase_lists (client_id, created_by_name) values (c.client_id, public.current_profile_name()) returning id into v_list;
  end if;
  if exists (select 1 from public.purchase_list_counts x join public.stock_counts o on o.id = x.count_id
              where x.list_id = v_list and o.area = c.area and o.submitted_at > c.submitted_at) then
    raise exception 'PURCHASE_OLD' using errcode = '22023';
  end if;
  delete from public.purchase_list_items i using public.stock_counts o where i.list_id = v_list and o.id = i.count_id and o.area = c.area
     and (o.id <> c.id or i.updated_by_name = '');   -- el mismo conteo, retomado: lo ya corregido se respeta
  delete from public.purchase_list_counts x using public.stock_counts o where x.list_id = v_list and o.id = x.count_id and o.area = c.area;
  insert into public.purchase_list_counts (list_id, count_id, submitted_at) values (v_list, c.id, c.submitted_at);

  insert into public.purchase_list_items (list_id, client_id, count_id, product_id, area, section, name, vendor_id, qty, unit, have_qty, have_unit, min_qty, incoming_qty)
  select v_list, c.client_id, c.id, s.id, s.area, s.section, s.name, s.vendor_id,
    nullif(greatest(s.need - s.coming, 0), 0), s.unit, s.have, s.count_unit, s.min_qty, s.coming
  from (
    select p.*, l.qty as have, u.unit,
      -- Hacia arriba: en unidad de compra si hay equivalencia; si no, en la de conteo.
      case when p.min_qty is null then null
           when u.converts then ceil(round(n.falta / p.units_per_order, 4))
           when p.count_unit in ('kg','litro') then ceil(round(n.falta * 10, 4)) / 10
           else ceil(round(n.falta, 4)) end as need,
      coalesce((select sum(i.qty) from public.purchase_list_items i join public.purchase_orders o on o.id = i.order_id
         join public.purchase_lists pl on pl.id = i.list_id
        where i.product_id = p.id and i.unit = u.unit and pl.status = 'aprobada' and o.received_at is null
          and pl.approved_at > now() - interval '7 days'), 0) as coming
    from public.stock_count_lines l join public.count_products p on p.id = l.product_id
    cross join lateral (select p.order_unit <> '' and p.units_per_order is not null as converts) k
    cross join lateral (select k.converts, case when k.converts then p.order_unit else p.count_unit end as unit) u
    cross join lateral (select coalesce(p.max_qty, p.min_qty) - l.qty as falta) n
   where l.count_id = c.id and p.active and p.in_orders and p.invu_code not ilike 'SB%'
     and ((p.min_qty is not null and l.qty < p.min_qty) or (p.min_qty is null and l.qty = 0))
  ) s
  on conflict (list_id, product_id) where product_id is not null do update set have_qty = excluded.have_qty, incoming_qty = excluded.incoming_qty;
  return v_list;
end;
$$;

revoke all on function public.continue_stock_count(uuid), public.add_count_to_purchase_list(uuid) from public, anon;
grant execute on function public.continue_stock_count(uuid), public.add_count_to_purchase_list(uuid) to authenticated;
commit;
