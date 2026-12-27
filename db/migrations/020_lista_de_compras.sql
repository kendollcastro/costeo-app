-- ============================================================
-- SiwaFood — 020: lista de compras y pedidos a proveedores
-- Ejecutar después de la 019. Idempotente, en una sola transacción.
--  * Al enviar un conteo sale UNA lista general (cocina y bar juntos).
--  * La autoriza dueña, administración o consultor; ahí se separa por proveedor.
--  * Mandar y recibir lo marca cualquiera de los cuatro roles, por si alguien falta.
--  * La app NO manda mensajes ni escribe en Invu.
--  * Los líderes ven nombre y teléfono del proveedor, nunca sus datos bancarios.
-- ============================================================
begin;
alter table public.count_products add column if not exists vendor_id uuid;
alter table public.count_products add column if not exists order_unit text not null default '';
alter table public.count_products add column if not exists units_per_order numeric(14,4);
alter table public.count_products add column if not exists in_orders boolean not null default true;
alter table public.count_products drop constraint if exists count_products_vendor_fk;
alter table public.count_products add constraint count_products_vendor_fk foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict;
alter table public.count_products drop constraint if exists count_products_order_check;
alter table public.count_products add constraint count_products_order_check check (length(order_unit) <= 40 and (units_per_order is null or units_per_order > 0));

create or replace function public.can_order(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager','kitchen_lead','floor_lead']) $$;

create table if not exists public.purchase_lists (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  status text not null default 'borrador' check (status in ('borrador','aprobada','anulada')),
  created_at timestamptz not null default now(), created_by_name text not null default '',
  approved_at timestamptz, approved_by_name text not null default '',
  log text not null default ''
);
create unique index if not exists idx_purchase_lists_draft on public.purchase_lists (client_id) where status = 'borrador';
create table if not exists public.purchase_list_counts (
  list_id uuid not null references public.purchase_lists(id) on delete cascade,
  count_id uuid not null references public.stock_counts(id) on delete restrict,
  primary key (list_id, count_id)
);
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.purchase_lists(id) on delete cascade,
  client_id text not null references public.clients(id) on delete restrict,
  vendor_id uuid, vendor_name text not null default '',   -- sin proveedor = compra de súper
  sent_at timestamptz, sent_by_name text not null default '',
  received_at timestamptz, received_by_name text not null default '', received_note text not null default '',
  foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict
);
create table if not exists public.purchase_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.purchase_lists(id) on delete cascade,
  client_id text not null references public.clients(id) on delete restrict,
  count_id uuid references public.stock_counts(id) on delete restrict,   -- null = agregado a mano
  product_id uuid references public.count_products(id) on delete restrict,
  order_id uuid references public.purchase_orders(id) on delete set null,
  area text not null default '', section text not null default '',
  name text not null check (length(btrim(name)) between 1 and 160),
  vendor_id uuid,
  qty numeric(14,4) check (qty >= 0 and qty <= 100000),                  -- null = falta decidir
  unit text not null default '' check (length(unit) <= 40),
  have_qty numeric(14,4), have_unit text not null default '', min_qty numeric(14,4), incoming_qty numeric(14,4) not null default 0,
  updated_by_name text not null default '',
  foreign key (vendor_id, client_id) references public.vendors(id, client_id) on delete restrict
);
create unique index if not exists idx_purchase_items_product on public.purchase_list_items (list_id, product_id) where product_id is not null;
create index if not exists idx_purchase_items_list on public.purchase_list_items (list_id);
create index if not exists idx_purchase_orders_list on public.purchase_orders (list_id);

create or replace function public.log_count_product() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d text[] := '{}';
begin
  if auth.uid() is null then return new; end if;               -- cargas por SQL no llenan la bitácora
  if tg_op = 'INSERT' then d := array['agregado'];
  else
    if new.active is distinct from old.active then d := d || case when new.active then 'mostrado' else 'ocultado' end; end if;
    if new.name is distinct from old.name then d := d || format('nombre: %s → %s', old.name, new.name); end if;
    if new.note is distinct from old.note then d := d || format('nota: %s → %s', coalesce(nullif(old.note,''),'—'), coalesce(nullif(new.note,''),'—')); end if;
    if new.min_qty is distinct from old.min_qty then d := d || format('mínimo: %s → %s', coalesce(trim_scale(old.min_qty)::text,'—'), coalesce(trim_scale(new.min_qty)::text,'—')); end if;
    if new.max_qty is distinct from old.max_qty then d := d || format('máximo: %s → %s', coalesce(trim_scale(old.max_qty)::text,'—'), coalesce(trim_scale(new.max_qty)::text,'—')); end if;
    if new.section is distinct from old.section then d := d || format('categoría: %s → %s', old.section, new.section); end if;
    if new.count_unit is distinct from old.count_unit then d := d || format('se cuenta en: %s → %s', old.count_unit, new.count_unit); end if;
    if new.factor is distinct from old.factor then d := d || format('factor: %s → %s', trim_scale(old.factor), trim_scale(new.factor)); end if;
    if new.vendor_id is distinct from old.vendor_id then d := d || format('proveedor: %s', coalesce((select v.name from public.vendors v where v.id = new.vendor_id),'—')); end if;
    if (new.order_unit, new.units_per_order) is distinct from (old.order_unit, old.units_per_order) then
      d := d || format('se pide en: %s%s', coalesce(nullif(new.order_unit,''),'—'), coalesce(' de ' || trim_scale(new.units_per_order)::text || ' ' || new.count_unit, '')); end if;
    if new.in_orders is distinct from old.in_orders then d := d || case when new.in_orders then 'entra en pedidos' else 'fuera de pedidos' end; end if;
    if new.invu_code is distinct from old.invu_code then d := d || format('código: %s → %s', coalesce(nullif(old.invu_code,''),'—'), coalesce(nullif(new.invu_code,''),'—')); end if;
  end if;
  if cardinality(d) > 0 then
    insert into public.count_product_log (client_id, area, product_id, product_name, detail, reason, changed_by, changed_by_name)
    values (new.client_id, new.area, new.id, new.name, array_to_string(d, ' · '),
            coalesce(current_setting('app.count_reason', true), ''), auth.uid(), public.current_profile_name());
  end if;
  return new;
end;
$$;

-- Nombre y teléfono para pedir. Sin SINPE, IBAN ni cédula.
create or replace function public.order_vendors(p_client_id text) returns table (id uuid, name text, phone text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_order(p_client_id) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  return query select v.id, v.name, coalesce(i.phone,'') from public.vendors v
    left join public.vendor_payment_info i on i.vendor_id = v.id
   where v.client_id = p_client_id and v.active order by v.name;
end;
$$;

-- Cómo se pide un producto. Cada líder, solo en su área.
create or replace function public.set_product_ordering(p_id uuid, p_vendor_id uuid, p_order_unit text, p_units_per_order numeric, p_in_orders boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.count_products%rowtype;
begin
  select * into p from public.count_products where id = p_id for update;
  if not found or not public.can_count_area(p.client_id, p.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if p_vendor_id is not null and not exists (select 1 from public.vendors v where v.id = p_vendor_id and v.client_id = p.client_id) then
    raise exception 'PURCHASE_VENDOR' using errcode = '22023';
  end if;
  if p_units_per_order <= 0 or p_units_per_order > 100000 or length(btrim(coalesce(p_order_unit,''))) > 40
     or (p_units_per_order is null) <> (btrim(coalesce(p_order_unit,'')) = '') then
    raise exception 'PURCHASE_UNIT' using errcode = '22023';
  end if;
  update public.count_products set vendor_id = p_vendor_id, order_unit = btrim(coalesce(p_order_unit,'')),
    units_per_order = p_units_per_order, in_orders = coalesce(p_in_orders, true) where id = p.id;
end;
$$;

-- Pasa un conteo enviado a la lista abierta (o abre una). Repetirlo no borra
-- lo que ya se corrigió; un conteo más nuevo de la misma área reemplaza al anterior.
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
   where x.count_id = c.id and l.status <> 'anulada' limit 1;
  if found then return v_list; end if;
  select id into v_list from public.purchase_lists where client_id = c.client_id and status = 'borrador';
  if v_list is null then
    insert into public.purchase_lists (client_id, created_by_name) values (c.client_id, public.current_profile_name()) returning id into v_list;
  end if;
  if exists (select 1 from public.purchase_list_counts x join public.stock_counts o on o.id = x.count_id
              where x.list_id = v_list and o.area = c.area and o.submitted_at > c.submitted_at) then
    raise exception 'PURCHASE_OLD' using errcode = '22023';
  end if;
  delete from public.purchase_list_items i using public.stock_counts o where i.list_id = v_list and o.id = i.count_id and o.area = c.area;
  delete from public.purchase_list_counts x using public.stock_counts o where x.list_id = v_list and o.id = x.count_id and o.area = c.area;
  insert into public.purchase_list_counts values (v_list, c.id);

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
  on conflict (list_id, product_id) where product_id is not null do nothing;
  return v_list;
end;
$$;

create or replace function public.purchase_list_for_edit(p_id uuid) returns public.purchase_lists
language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.purchase_lists%rowtype;
begin
  select * into l from public.purchase_lists where id = p_id for update;
  if not found or not public.can_order(l.client_id) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if l.status <> 'borrador' then raise exception 'PURCHASE_CLOSED' using errcode = '22023'; end if;
  return l;
end;
$$;

-- p_id null = agregar a mano. p_remember guarda el proveedor en el producto.
create or replace function public.save_purchase_item(p_list_id uuid, p_id uuid, p_name text, p_vendor_id uuid, p_qty numeric, p_unit text, p_remember boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.purchase_lists%rowtype; i public.purchase_list_items%rowtype; v uuid;
begin
  l := public.purchase_list_for_edit(p_list_id);
  if p_vendor_id is not null and not exists (select 1 from public.vendors x where x.id = p_vendor_id and x.client_id = l.client_id) then
    raise exception 'PURCHASE_VENDOR' using errcode = '22023';
  end if;
  if p_qty < 0 or p_qty > 100000 or length(btrim(coalesce(p_unit,''))) not between 1 and 40 then raise exception 'PURCHASE_UNIT' using errcode = '22023'; end if;
  if p_id is null then
    if length(btrim(coalesce(p_name,''))) not between 1 and 160 or coalesce(p_qty,0) <= 0 then raise exception 'COUNT_PRODUCT' using errcode = '22023'; end if;
    insert into public.purchase_list_items (list_id, client_id, name, vendor_id, qty, unit, updated_by_name)
    values (l.id, l.client_id, btrim(p_name), p_vendor_id, p_qty, btrim(p_unit), public.current_profile_name()) returning id into v;
    return v;
  end if;
  update public.purchase_list_items set vendor_id = p_vendor_id, qty = nullif(p_qty, 0), unit = btrim(p_unit), updated_by_name = public.current_profile_name()
   where id = p_id and list_id = l.id returning * into i;
  if not found then raise exception 'PURCHASE_CLOSED' using errcode = '22023'; end if;
  if p_remember and i.product_id is not null and public.can_count_area(l.client_id, i.area) then
    update public.count_products set vendor_id = p_vendor_id where id = i.product_id and vendor_id is distinct from p_vendor_id;
  end if;
  return i.id;
end;
$$;

create or replace function public.remove_purchase_item(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_list uuid;
begin
  select list_id into v_list from public.purchase_list_items where id = p_id;
  if not found then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  perform public.purchase_list_for_edit(v_list);
  delete from public.purchase_list_items where id = p_id;
end;
$$;

-- p_action: aprobar | reabrir | anular. Solo dueña, administración y consultor.
create or replace function public.review_purchase_list(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.purchase_lists%rowtype;
begin
  select * into l from public.purchase_lists where id = p_id for update;
  if not found or not public.can_review_stock(l.client_id) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if p_action = 'aprobar' and l.status = 'borrador' then
    if not exists (select 1 from public.purchase_list_items where list_id = l.id and qty > 0) then raise exception 'PURCHASE_EMPTY' using errcode = '22023'; end if;
    insert into public.purchase_orders (list_id, client_id, vendor_id, vendor_name)
    select l.id, l.client_id, i.vendor_id, coalesce(max(v.name),'') from public.purchase_list_items i
      left join public.vendors v on v.id = i.vendor_id where i.list_id = l.id and i.qty > 0 group by i.vendor_id;
    update public.purchase_list_items i set order_id = o.id from public.purchase_orders o
     where i.list_id = l.id and o.list_id = l.id and i.qty > 0 and o.vendor_id is not distinct from i.vendor_id;
    update public.purchase_lists set status = 'aprobada', approved_at = now(), approved_by_name = public.current_profile_name() where id = l.id;
  elsif p_action in ('reabrir','anular') and (l.status = 'aprobada' or (l.status = 'borrador' and p_action = 'anular')) then
    if exists (select 1 from public.purchase_orders where list_id = l.id and sent_at is not null) then raise exception 'PURCHASE_SENT' using errcode = '22023'; end if;
    if p_action = 'reabrir' then
      if exists (select 1 from public.purchase_lists where client_id = l.client_id and status = 'borrador') then raise exception 'PURCHASE_DRAFT' using errcode = '22023'; end if;
      delete from public.purchase_orders where list_id = l.id;
      update public.purchase_lists set status = 'borrador', approved_at = null, approved_by_name = '' where id = l.id;
    else
      update public.purchase_lists set status = 'anulada' where id = l.id;
    end if;
  else raise exception 'PURCHASE_CLOSED' using errcode = '22023';
  end if;
  update public.purchase_lists set log = log || case when log = '' then '' else E'\n' end
    || to_char(now() at time zone 'America/Costa_Rica','DD/MM/YYYY HH24:MI') || ' · ' || p_action || ' · ' || public.current_profile_name() where id = l.id;
end;
$$;

-- p_action: mandado | no_mandado | llego | no_llego.
create or replace function public.mark_purchase_order(p_id uuid, p_action text, p_note text default '') returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare o public.purchase_orders%rowtype; v_me text := public.current_profile_name();
begin
  select * into o from public.purchase_orders where id = p_id for update;
  if not found or not public.can_order(o.client_id) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.purchase_lists where id = o.list_id and status = 'aprobada') then raise exception 'PURCHASE_CLOSED' using errcode = '22023'; end if;
  if p_action = 'mandado' and o.sent_at is null then update public.purchase_orders set sent_at = now(), sent_by_name = v_me where id = o.id;
  elsif p_action = 'no_mandado' and o.sent_at is not null and o.received_at is null then update public.purchase_orders set sent_at = null, sent_by_name = '' where id = o.id;
  elsif p_action = 'llego' and o.sent_at is not null and o.received_at is null then
    update public.purchase_orders set received_at = now(), received_by_name = v_me, received_note = left(btrim(coalesce(p_note,'')),300) where id = o.id;
  elsif p_action = 'no_llego' and o.received_at is not null then update public.purchase_orders set received_at = null, received_by_name = '', received_note = '' where id = o.id;
  else raise exception 'PURCHASE_CLOSED' using errcode = '22023';
  end if;
end;
$$;

-- RLS: se lee según el rol; se escribe solo por las funciones de arriba.
do $$
declare t text;
begin
  foreach t in array array['purchase_lists','purchase_list_counts','purchase_orders','purchase_list_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
  end loop;
end $$;
create policy purchase_lists_select on public.purchase_lists for select to authenticated using (public.can_order(client_id));
create policy purchase_orders_select on public.purchase_orders for select to authenticated using (public.can_order(client_id));
create policy purchase_list_items_select on public.purchase_list_items for select to authenticated using (public.can_order(client_id));
create policy purchase_list_counts_select on public.purchase_list_counts for select to authenticated
  using (exists (select 1 from public.purchase_lists l where l.id = list_id and public.can_order(l.client_id)));

revoke all on function public.purchase_list_for_edit(uuid) from public, anon, authenticated;
revoke all on function public.can_order(text), public.order_vendors(text), public.set_product_ordering(uuid, uuid, text, numeric, boolean),
  public.add_count_to_purchase_list(uuid), public.save_purchase_item(uuid, uuid, text, uuid, numeric, text, boolean), public.remove_purchase_item(uuid),
  public.review_purchase_list(uuid, text), public.mark_purchase_order(uuid, text, text) from public, anon;
grant execute on function public.can_order(text), public.order_vendors(text), public.set_product_ordering(uuid, uuid, text, numeric, boolean),
  public.add_count_to_purchase_list(uuid), public.save_purchase_item(uuid, uuid, text, uuid, numeric, text, boolean), public.remove_purchase_item(uuid),
  public.review_purchase_list(uuid, text), public.mark_purchase_order(uuid, text, text) to authenticated;
commit;
