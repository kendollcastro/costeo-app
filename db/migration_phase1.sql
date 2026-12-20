-- ============================================================
-- SiwaFood — Fase 1: Fundamento Realtime (comandas / KDS / meseros)
-- Ejecutar completo en el SQL Editor. Es idempotente.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tabla clients (espejo de la app; los clientes locales usan
--    ids tipo texto, por eso el id NO es uuid generado).
-- ------------------------------------------------------------
create table if not exists public.clients (
  id text primary key,
  name text not null,
  location text,
  currency text not null default 'usd',
  language text not null default 'en',
  chef_name text,
  created_at timestamptz default now()
);

alter table public.clients enable row level security;

-- ------------------------------------------------------------
-- 2. Helpers de sesión (SECURITY DEFINER evita recursión RLS)
-- ------------------------------------------------------------
create or replace function public.current_client_id()
returns text
language sql stable security definer set search_path = public
as $$
  select client_id::text from public.profiles where id = auth.uid();
$$;

-- ------------------------------------------------------------
-- 3. Comandas: orders (encabezado) y order_items (líneas).
--    client_id es text para ser compatible con los ids locales
--    existentes ('default', uuidv4, etc.). Snapshot de nombre/
--    precio por línea: las tablets no dependen del inventario.
-- ------------------------------------------------------------
create table if not exists public.orders (
  id uuid default uuid_generate_v4() primary key,
  client_id text not null,
  table_number text,
  guest_count int,
  channel text not null default 'dine_in', -- dine_in | takeaway | delivery
  waiter_name text,
  status text not null default 'open'
    check (status in ('open','sent','preparing','ready','delivered','paid','cancelled')),
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.order_items (
  id uuid default uuid_generate_v4() primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  client_id text not null,
  recipe_id uuid,
  name text not null,
  quantity int not null default 1,
  unit_price numeric not null default 0,
  tax_percent numeric not null default 13,
  station text not null default 'kitchen' -- kitchen | bar | pastry | other
    check (station in ('kitchen','bar','pastry','other')),
  status text not null default 'queued'
    check (status in ('queued','preparing','ready','delivered','void')),
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_orders_client_status on public.orders (client_id, status);
create index if not exists idx_orders_created on public.orders (created_at desc);
create index if not exists idx_order_items_order on public.order_items (order_id);
create index if not exists idx_order_items_station_status on public.order_items (station, status);
create index if not exists idx_order_items_client on public.order_items (client_id);

-- updated_at automático
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_orders_touch on public.orders;
create trigger trg_orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_order_items_touch on public.order_items;
create trigger trg_order_items_touch before update on public.order_items
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------
-- 4. RLS: consultores ven todo; admins solo su restaurante.
--    Aplica también a clients, orders y order_items.
-- ------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['orders','order_items'] loop
    execute format('drop policy if exists "consultant_full_access" on public.%I', t);
    execute format($f$
      create policy "consultant_full_access" on public.%I
        for all using (public.is_consultant())
        with check (public.is_consultant())
    $f$, t);
    execute format('drop policy if exists "admin_own_restaurant" on public.%I', t);
    execute format($f$
      create policy "admin_own_restaurant" on public.%I
        for all using (client_id::text = public.current_client_id())
        with check (client_id::text = public.current_client_id())
    $f$, t);
  end loop;
end $$;

-- clients no tiene columna client_id: el admin ve la fila de su propio restaurante
drop policy if exists "admin_own_restaurant" on public.clients;
drop policy if exists "admins_read_own_client_row" on public.clients;
create policy "admins_read_own_client_row" on public.clients
  for select using (id::text = public.current_client_id());

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.clients, public.orders, public.order_items to authenticated;

-- ------------------------------------------------------------
-- 5. Realtime: sincronización live entre tablets / KDS / caja.
--    (ignora error si ya está en la publicación)
-- ------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.order_items;
exception when duplicate_object then null;
end $$;
