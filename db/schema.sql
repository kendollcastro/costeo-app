-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Ingredients Table
create table public.ingredients (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  unit text not null, -- kg, g, l, ml, und, pack
  price numeric not null default 0, -- Purchase Price
  yield_percent numeric not null default 100, -- Merma % (100 = no waste)
  created_at timestamptz default now()
);

-- Recipes Table
create table public.recipes (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  target_cost_percent numeric not null default 30, -- Target Food Cost %
  tax_percent numeric not null default 13, -- IVA
  portions numeric not null default 1, -- Number of portions per batch
  created_at timestamptz default now()
);

-- Recipe Items (Many-to-Many link)
create table public.recipe_items (
  id uuid default uuid_generate_v4() primary key,
  recipe_id uuid references public.recipes(id) on delete cascade,
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  quantity numeric not null, -- Quantity used in recipe
  created_at timestamptz default now()
);

-- Settings / Global Constants (Optional, for now hardcoded or single row)
create table public.settings (
  id uuid default uuid_generate_v4() primary key,
  chef_name text default 'Chef',
  restaurant_name text default 'Horizon Hill',
  location text default 'Costa Rica',
  currency text default 'usd', -- 'usd' or 'crc'
  language text default 'en', -- 'en' or 'es'
  default_tax_rate numeric default 13,
  updated_at timestamptz default now()
);

-- Sales (POS transactions)
create table public.sales (
  id uuid default uuid_generate_v4() primary key,
  subtotal_net numeric not null default 0, -- Sum of line_net (before IVA)
  tax_total numeric not null default 0, -- Sum of line_tax (IVA)
  service_charge numeric not null default 0, -- 10% propina saloneros (OtrosCargos, not taxable income)
  total numeric not null default 0, -- subtotal_net + tax_total + service_charge
  channel text not null default 'dine_in', -- dine_in | takeaway | delivery
  payment_method text not null default 'cash', -- cash | card | sinpe
  amount_received numeric, -- cash tendered
  change_due numeric, -- change given
  invoice_status text not null default 'not_requested', -- not_requested | pending | sent | accepted | rejected | error
  invoice_kind text not null default 'none', -- none | ticket (TE) | invoice (FE)
  fiscal_key text, -- clave unica de 50 dígitos (Hacienda CR)
  consecutive text, -- consecutivo del comprobante
  invoice_provider text, -- 'hacienda' or third-party API name
  invoice_issued_at timestamptz,
  invoice_error text,
  created_at timestamptz default now()
);

-- Sale Items (snapshot of recipe price/tax at time of sale)
create table public.sale_items (
  id uuid default uuid_generate_v4() primary key,
  sale_id uuid references public.sales(id) on delete cascade,
  recipe_id uuid references public.recipes(id) on delete restrict,
  recipe_name text not null,
  quantity numeric not null,
  unit_price numeric not null, -- net price snapshot
  tax_percent numeric not null default 13, -- IVA snapshot
  line_net numeric not null, -- quantity * unit_price
  line_tax numeric not null, -- line_net * tax_percent / 100
  created_at timestamptz default now()
);

-- Enable Row Level Security (RLS)
alter table public.ingredients enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.settings enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

-- SECURITY WARNING:
-- The app currently does NOT use Supabase (it runs on localStorage as a mock).
-- This schema is a reference for a future migration. The policies below are
-- placeholders and are NOT production-safe: they allow full anonymous read/write
-- access to every table.
--
-- Before going live, these MUST be replaced with auth-gated policies, e.g.:
--   create policy "Own access to ingredients" on public.ingredients
--     for all using (auth.role() = 'authenticated')
--     with check (auth.role() = 'authenticated');
--
-- Restrict table access by default (deny everything until policies are defined):
revoke all on public.ingredients from anon, authenticated;
revoke all on public.recipes from anon, authenticated;
revoke all on public.recipe_items from anon, authenticated;
revoke all on public.settings from anon, authenticated;
revoke all on public.sales from anon, authenticated;
revoke all on public.sale_items from anon, authenticated;

-- Grant DML to authenticated users. NOTE: GRANT controls table access while
-- RLS policies filter rows; both are required for PostgREST calls to work.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.ingredients, public.recipes, public.recipe_items,
  public.settings, public.sales, public.sale_items
to authenticated;

-- Create policies (Allow all for anon/authenticated for now for simplicity)
create policy "Allow all access to ingredients" on public.ingredients for all using (true);
create policy "Allow all access to recipes" on public.recipes for all using (true);
create policy "Allow all access to recipe_items" on public.recipe_items for all using (true);
create policy "Allow all access to settings" on public.settings for all using (true);
create policy "Allow all access to sales" on public.sales for all using (true);
create policy "Allow all access to sale_items" on public.sale_items for all using (true);

-- Seed Data (Ingredients)
insert into public.ingredients (name, unit, price, yield_percent) values
('Lomo de Res', 'kg', 12000, 85),
('Cebolla Morada', 'kg', 1500, 90),
('Ajo Pelado', 'kg', 3000, 100),
('Aceite de Oliva', 'l', 8500, 100),
('Sal Kosher', 'kg', 2000, 100);
