-- ============================================================
-- SiwaFood — Auth & Roles
-- Usuarios: el consultor gestiona la cartera de restaurantes.
-- Un "restaurant_admin" invitado puede VER (solo lectura) el
-- restaurante que se le asigna.
-- ============================================================

-- 1. Profiles: one row per auth user, holds display name, role
--    and (for restaurant admins) the client they can view.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  role text not null default 'consultant' check (role in ('consultant', 'restaurant_admin')),
  client_id uuid, -- restaurant the admin can view (NULL for consultants)
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

-- Helper: SECURITY DEFINER bypasses RLS inside the check, avoiding the
-- classic "infinite recursion detected in policy" error when a profiles
-- policy queries profiles itself.
create or replace function public.is_consultant()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'consultant'
  );
$$;

revoke all on function public.is_consultant() from anon, authenticated;
grant execute on function public.is_consultant() to authenticated;

-- 2. Trigger: create a profile row automatically on signup.
--    Default role is 'consultant'; an invitation flow later sets
--    role + client_id for restaurant admins.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'consultant'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3. RLS policies: a user can read/update their own profile.
drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 4. Consultants manage the restaurant admins they invite.
--    The consultant check runs through is_consultant() (security definer)
--    so the policy never queries profiles under its own RLS.
drop policy if exists "Consultants can read all profiles" on public.profiles;
create policy "Consultants can read all profiles"
  on public.profiles for select
  using (public.is_consultant());

drop policy if exists "Consultants can update invited admins" on public.profiles;
create policy "Consultants can update invited admins"
  on public.profiles for update
  using (public.is_consultant())
  with check (public.is_consultant());

-- 5. Anonymous users: no direct access.
revoke all on public.profiles from anon;

-- 6. Backfill: create profiles for users that already existed before
--    the trigger (e.g. created manually in the dashboard).
insert into public.profiles (id, email, full_name, role)
select u.id,
       coalesce(u.email, ''),
       coalesce(
         u.raw_user_meta_data ->> 'full_name',
         initcap(split_part(coalesce(u.email, ''), '@', 1))
       ),
       'consultant'
from auth.users u
on conflict (id) do nothing;

-- 7. Fix table grants for the rest of the app tables: schema.sql revokes
--    everything but never re-grants to authenticated, which makes every
--    PostgREST call fail with 401 even when RLS policies allow it.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.ingredients, public.recipes, public.recipe_items,
  public.settings, public.sales, public.sale_items
to authenticated;
