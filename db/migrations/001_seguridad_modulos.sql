-- ============================================================
-- SiwaFood — 001: Seguridad multi-restaurante, roles y módulos
-- Ejecutar completo en el SQL Editor de Supabase.
-- Es idempotente: se puede correr varias veces sin efectos raros.
--
-- Qué hace:
--   1. Crea/actualiza clients (pos_provider, modules, timezone).
--   2. Migra profiles.role a la lista nueva (restaurant_admin -> owner).
--   3. Agrega client_id + created_by a las tablas de negocio.
--   4. Reemplaza TODAS las políticas "Allow all access ..." (using true)
--      por políticas por client_id y rol.
--   5. Crea helpers security definer: current_client_id(), current_role(),
--      is_consultant(), has_role(text[]), current_employee_id().
--   6. Crea employees / employee_compensation con RLS para que staff no
--      vea salarios de otras personas.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ------------------------------------------------------------
-- 1. clients: restaurantes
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

alter table public.clients
  add column if not exists pos_provider text not null default 'none',
  add column if not exists modules jsonb not null default '[]'::jsonb,
  add column if not exists timezone text not null default 'America/Costa_Rica',
  add column if not exists created_by uuid default auth.uid();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'clients_pos_provider_check'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
      add constraint clients_pos_provider_check
      check (pos_provider in ('none', 'invu'));
  end if;
end $$;

-- El cliente histórico de las filas que aún no tienen dueño.
insert into public.clients (id, name, location, currency, language, chef_name, modules)
values (
  'default',
  'Horizon Hill',
  'Costa Rica',
  'usd',
  'en',
  'Chef',
  '["dashboard","pos","inventory","recipes","profitability"]'::jsonb
)
on conflict (id) do nothing;

alter table public.clients enable row level security;

-- ------------------------------------------------------------
-- 2. profiles: roles nuevos
-- ------------------------------------------------------------
-- profiles.client_id nació como uuid en migration_auth, pero clients.id es
-- text. Si una corrida anterior dejó creada la política profiles_client_read,
-- Postgres no deja cambiar el tipo mientras dependa de ella. Por eso se
-- elimina antes (se vuelve a crear más abajo) y solo se altera si aún es uuid.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'client_id'
      and data_type = 'uuid'
  ) then
    drop policy if exists "profiles_client_read" on public.profiles;
    alter table public.profiles
      alter column client_id type text using client_id::text;
  end if;
end $$;

alter table public.profiles drop constraint if exists profiles_role_check;

update public.profiles
set role = 'owner'
where role = 'restaurant_admin';

update public.profiles
set role = 'staff'
where role not in (
  'consultant', 'owner', 'manager', 'kitchen_lead',
  'floor_lead', 'staff', 'accountant'
);

alter table public.profiles
  add constraint profiles_role_check
  check (role in (
    'consultant', 'owner', 'manager', 'kitchen_lead',
    'floor_lead', 'staff', 'accountant'
  ));

-- Nadie que no sea consultor puede cambiarse el rol o el restaurante.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_consultant()
     and (
       new.role is distinct from old.role
       or new.client_id is distinct from old.client_id
     ) then
    raise exception 'Only consultants can change role or client_id';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_fields on public.profiles;
create trigger trg_protect_profile_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- Un usuario nuevo entra como staff sin restaurante hasta que lo inviten.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'staff'
  );
  return new;
end;
$$;

-- ------------------------------------------------------------
-- 3. Tablas de negocio: client_id + created_by
-- ------------------------------------------------------------
-- Si existía una API key de IA en settings, se elimina.
alter table public.settings drop column if exists gemini_api_key;

do $$
declare
  t text;
begin
  foreach t in array array[
    'ingredients', 'recipes', 'recipe_items',
    'settings', 'sales', 'sale_items'
  ] loop
    execute format('alter table public.%I add column if not exists client_id text', t);
    execute format('update public.%I set client_id = ''default'' where client_id is null', t);
    execute format('alter table public.%I alter column client_id set default ''default''', t);
    execute format('alter table public.%I alter column client_id set not null', t);
    execute format('alter table public.%I add column if not exists created_by uuid default auth.uid()', t);

    if not exists (
      select 1 from pg_constraint
      where conname = t || '_client_id_fkey'
        and conrelid = format('public.%I', t)::regclass
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (client_id) references public.clients(id) on delete cascade',
        t, t || '_client_id_fkey'
      );
    end if;

    execute format(
      'create index if not exists %I on public.%I (client_id)',
      'idx_' || t || '_client_id', t
    );
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Comandas y clientes ya existían; solo falta created_by.
do $$
declare
  t text;
begin
  foreach t in array array['clients', 'orders', 'order_items'] loop
    execute format('alter table public.%I add column if not exists created_by uuid default auth.uid()', t);
  end loop;
end $$;

-- ------------------------------------------------------------
-- 4. Personal y compensación (base para planilla / CCSS)
--    No hay pantallas todavía; solo tablas y RLS.
-- ------------------------------------------------------------
create table if not exists public.employees (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  full_name text not null,
  position text,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz default now(),
  unique (client_id, user_id)
);

create table if not exists public.employee_compensation (
  id uuid primary key default uuid_generate_v4(),
  client_id text not null references public.clients(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  monthly_salary numeric(12,2) not null default 0,
  ccss_reported_salary numeric(12,2),
  iban text,
  effective_from date not null default current_date,
  created_by uuid default auth.uid(),
  created_at timestamptz default now(),
  unique (employee_id, effective_from)
);

alter table public.employees enable row level security;
alter table public.employee_compensation enable row level security;

create index if not exists idx_employees_client on public.employees (client_id);
create index if not exists idx_employee_compensation_client on public.employee_compensation (client_id);

-- ------------------------------------------------------------
-- 5. Helpers security definer
--    SECURITY DEFINER evita recursión de RLS al consultar profiles.
-- ------------------------------------------------------------
create or replace function public.current_client_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select client_id::text
  from public.profiles
  where id = auth.uid();
$$;

create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid();
$$;

create or replace function public.is_consultant()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role = 'consultant' from public.profiles where id = auth.uid()),
    false
  );
$$;

create or replace function public.has_role(allowed text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role = any(allowed) from public.profiles where id = auth.uid()),
    false
  );
$$;

create or replace function public.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.employees
  where user_id = auth.uid()
  limit 1;
$$;

revoke all on function public.current_client_id() from anon, authenticated;
revoke all on function public.current_role() from anon, authenticated;
revoke all on function public.is_consultant() from anon, authenticated;
revoke all on function public.has_role(text[]) from anon, authenticated;
revoke all on function public.current_employee_id() from anon, authenticated;

grant execute on function public.current_client_id() to authenticated;
grant execute on function public.current_role() to authenticated;
grant execute on function public.is_consultant() to authenticated;
grant execute on function public.has_role(text[]) to authenticated;
grant execute on function public.current_employee_id() to authenticated;

-- ------------------------------------------------------------
-- 6. Borrar políticas inseguras "Allow all access ..." (using true)
-- ------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and (
        policyname ilike 'Allow all access%'
        or coalesce(qual, '') = 'true'
        or coalesce(with_check, '') = 'true'
      )
  loop
    execute format('drop policy if exists %I on %I.%I',
      p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- Políticas viejas que reemplazamos con nombres nuevos.
drop policy if exists "consultant_full_access" on public.orders;
drop policy if exists "admin_own_restaurant" on public.orders;
drop policy if exists "consultant_full_access" on public.order_items;
drop policy if exists "admin_own_restaurant" on public.order_items;
drop policy if exists "admin_own_restaurant" on public.clients;
drop policy if exists "admins_read_own_client_row" on public.clients;

-- ------------------------------------------------------------
-- 7. Políticas por client_id + rol
--
--    Lectura: consultor ve todo; el resto solo su client_id.
--    Escritura: según el rol operativo de cada tabla.
-- ------------------------------------------------------------

-- ingredients / recipes / recipe_items: cocina y administración
do $$
declare
  t text;
begin
  foreach t in array array['ingredients', 'recipes', 'recipe_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or client_id = public.current_client_id()
        )
    $f$, t || '_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($f$
      create policy %I on public.%I
        for all using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead'])
          )
        )
        with check (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead'])
          )
        )
    $f$, t || '_write', t);
  end loop;
end $$;

-- settings: solo administración del restaurante
drop policy if exists "settings_select" on public.settings;
create policy "settings_select" on public.settings
  for select using (
    public.is_consultant()
    or client_id = public.current_client_id()
  );

drop policy if exists "settings_write" on public.settings;
create policy "settings_write" on public.settings
  for all using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  )
  with check (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

-- sales / sale_items: caja y administración
do $$
declare
  t text;
begin
  foreach t in array array['sales', 'sale_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or client_id = public.current_client_id()
        )
    $f$, t || '_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($f$
      create policy %I on public.%I
        for all using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','floor_lead'])
          )
        )
        with check (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','floor_lead'])
          )
        )
    $f$, t || '_write', t);
  end loop;
end $$;

-- orders / order_items: operación completa (meseros, cocina, caja)
do $$
declare
  t text;
begin
  foreach t in array array['orders', 'order_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or client_id = public.current_client_id()
        )
    $f$, t || '_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($f$
      create policy %I on public.%I
        for all using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead','floor_lead','staff'])
          )
        )
        with check (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead','floor_lead','staff'])
          )
        )
    $f$, t || '_write', t);
  end loop;
end $$;

-- clients: cada restaurante ve su fila; solo el consultor crea/borra
drop policy if exists "clients_select" on public.clients;
create policy "clients_select" on public.clients
  for select using (
    public.is_consultant()
    or id = public.current_client_id()
  );

drop policy if exists "clients_insert" on public.clients;
create policy "clients_insert" on public.clients
  for insert with check (public.is_consultant());

drop policy if exists "clients_update" on public.clients;
create policy "clients_update" on public.clients
  for update using (
    public.is_consultant()
    or (id = public.current_client_id() and public.has_role(array['owner','manager']))
  )
  with check (
    public.is_consultant()
    or (id = public.current_client_id() and public.has_role(array['owner','manager']))
  );

drop policy if exists "clients_delete" on public.clients;
create policy "clients_delete" on public.clients
  for delete using (public.is_consultant());

-- profiles: cada quien lo suyo; consultor todo; owner/manager ven su equipo
drop policy if exists "profiles_client_read" on public.profiles;
create policy "profiles_client_read" on public.profiles
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

-- employees: administración ve el equipo; cada persona ve su ficha
drop policy if exists "employees_select" on public.employees;
create policy "employees_select" on public.employees
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager','accountant','kitchen_lead','floor_lead'])
        or user_id = auth.uid()
      )
    )
  );

drop policy if exists "employees_write" on public.employees;
create policy "employees_write" on public.employees
  for all using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  )
  with check (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

-- employee_compensation: salarios SOLO consultant/owner/accountant y la
-- propia persona. manager, kitchen_lead, floor_lead y staff no ven salarios.
drop policy if exists "employee_compensation_select" on public.employee_compensation;
create policy "employee_compensation_select" on public.employee_compensation
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','accountant'])
        or employee_id = public.current_employee_id()
      )
    )
  );

drop policy if exists "employee_compensation_write" on public.employee_compensation;
create policy "employee_compensation_write" on public.employee_compensation
  for all using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner'])
    )
  )
  with check (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner'])
    )
  );

-- ------------------------------------------------------------
-- 8. Grants (RLS filtra filas; los grants permiten llegar a la tabla)
-- ------------------------------------------------------------
grant usage on schema public to anon, authenticated;

revoke all on
  public.ingredients, public.recipes, public.recipe_items,
  public.settings, public.sales, public.sale_items,
  public.orders, public.order_items, public.clients,
  public.employees, public.employee_compensation
from anon;

grant select, insert, update, delete on
  public.ingredients, public.recipes, public.recipe_items,
  public.settings, public.sales, public.sale_items,
  public.orders, public.order_items, public.clients,
  public.employees, public.employee_compensation
to authenticated;
