-- ============================================================
-- SiwaFood — 010: ventas de Invu y accesos configurables
-- Ejecutar después de la 009. Idempotente, en una sola transacción.
--
--  1. section_access: qué secciones ve cada rol. Solo el consultor las cambia.
--     role = 'all' apaga la sección para todo el restaurante.
--  2. can_view_section(): regla efectiva. La usan las tablas de ventas (RLS).
--  3. invu_daily_sales / _payments / _items: copia de solo lectura de Invu.
--     Solo escribe la sincronización (service_role).
--
-- IMPORTANTE: section_access puede abrir o cerrar "sales". Para las demás
-- secciones solo puede OCULTAR: nunca da acceso a salarios ni planilla.
-- ============================================================
begin;

-- 1. Accesos por rol ----------------------------------------------
create table if not exists public.section_access (
  client_id text not null references public.clients(id) on delete restrict,
  role text not null check (role in
    ('all','owner','manager','kitchen_lead','floor_lead','staff','accountant')),
  section text not null check (section in
    ('sales','personal','schedules','clock','service','payroll',
     'personal_accounts','aguinaldo','settlements','ccss')),
  allowed boolean not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (client_id, role, section)
);

create or replace function public.stamp_section_access()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_section_access_stamp on public.section_access;
create trigger trg_section_access_stamp before insert or update on public.section_access
  for each row execute function public.stamp_section_access();

alter table public.section_access enable row level security;
revoke all on public.section_access from anon, authenticated;
grant select, insert, update, delete on public.section_access to authenticated;

drop policy if exists section_access_select on public.section_access;
create policy section_access_select on public.section_access for select to authenticated
  using (public.is_consultant() or client_id = public.current_client_id());
drop policy if exists section_access_write on public.section_access;
create policy section_access_write on public.section_access for all to authenticated
  using (public.is_consultant()) with check (public.is_consultant());

-- 2. Regla efectiva --------------------------------------------------
create or replace function public.can_view_section(p_client_id text, p_section text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or coalesce((
    select p.client_id = p_client_id
       and not exists (
         select 1 from public.section_access a
         where a.client_id = p_client_id and a.section = p_section
           and a.role = 'all' and not a.allowed)
       and coalesce(
         (select a.allowed from public.section_access a
          where a.client_id = p_client_id and a.section = p_section and a.role = p.role),
         -- Por defecto, ventas: dueña, administración y jefaturas.
         p_section = 'sales' and p.role in ('owner','manager','kitchen_lead','floor_lead'))
    from public.profiles p where p.id = auth.uid()
  ), false);
$$;
revoke all on function public.can_view_section(text, text), public.stamp_section_access()
  from public, anon;
grant execute on function public.can_view_section(text, text) to authenticated, service_role;

-- 3. Ventas diarias ----------------------------------------------------
create table if not exists public.invu_daily_sales (
  client_id text not null references public.clients(id) on delete restrict,
  day date not null,
  orders integer not null default 0,
  guests integer not null default 0,
  gross numeric(14,2) not null default 0,
  discounts numeric(14,2) not null default 0,
  net numeric(14,2) not null default 0,             -- sin IVA, con descuentos
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,           -- con IVA, sin 10%
  service_charge numeric(14,2) not null default 0,
  voluntary_tips numeric(14,2) not null default 0,
  credit_notes integer not null default 0,
  credit_notes_net numeric(14,2) not null default 0, -- positivo; ya restado de net
  hours jsonb not null default '[]'::jsonb,          -- [{hour, orders, net}]
  synced_at timestamptz not null default now(),
  primary key (client_id, day)
);

create table if not exists public.invu_daily_payments (
  client_id text not null,
  day date not null,
  payment_type_id text not null,
  name text not null,
  orders integer not null default 0,
  amount numeric(14,2) not null default 0,           -- incluye IVA, 10% y propinas
  primary key (client_id, day, payment_type_id),
  foreign key (client_id, day) references public.invu_daily_sales(client_id, day) on delete cascade
);

create table if not exists public.invu_daily_items (
  client_id text not null,
  day date not null,
  item_id text not null,
  name text not null,
  category text not null default '',
  subcategory text not null default '',
  quantity numeric(14,4) not null default 0,
  net numeric(14,2) not null default 0,
  primary key (client_id, day, item_id),
  foreign key (client_id, day) references public.invu_daily_sales(client_id, day) on delete cascade
);

do $$
declare
  t text;
begin
  foreach t in array array['invu_daily_sales','invu_daily_payments','invu_daily_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (public.can_view_section(client_id, ''sales''))', t || '_select', t);
  end loop;
end $$;

-- Reemplaza días completos en una sola operación: si falla, no queda un día a medias.
create or replace function public.replace_invu_sales(p_client_id text, p_days jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  d jsonb;
  v_day date;
  v_count integer := 0;
begin
  if jsonb_typeof(p_days) is distinct from 'array' then
    raise exception 'p_days debe ser un arreglo';
  end if;
  for d in select * from jsonb_array_elements(p_days) loop
    v_day := (d->>'day')::date;
    delete from public.invu_daily_sales where client_id = p_client_id and day = v_day;
    insert into public.invu_daily_sales (client_id, day, orders, guests, gross, discounts, net,
      tax, total, service_charge, voluntary_tips, credit_notes, credit_notes_net, hours)
    values (p_client_id, v_day, (d->>'orders')::int, (d->>'guests')::int, (d->>'gross')::numeric,
      (d->>'discounts')::numeric, (d->>'net')::numeric, (d->>'tax')::numeric, (d->>'total')::numeric,
      (d->>'service_charge')::numeric, (d->>'voluntary_tips')::numeric, (d->>'credit_notes')::int,
      (d->>'credit_notes_net')::numeric, coalesce(d->'hours', '[]'::jsonb));
    insert into public.invu_daily_payments (client_id, day, payment_type_id, name, orders, amount)
    select p_client_id, v_day, x.payment_type_id, x.name, x.orders, x.amount
    from jsonb_to_recordset(coalesce(d->'payments', '[]'::jsonb))
      as x(payment_type_id text, name text, orders int, amount numeric);
    insert into public.invu_daily_items (client_id, day, item_id, name, category, subcategory, quantity, net)
    select p_client_id, v_day, x.item_id, x.name, coalesce(x.category,''), coalesce(x.subcategory,''), x.quantity, x.net
    from jsonb_to_recordset(coalesce(d->'items', '[]'::jsonb))
      as x(item_id text, name text, category text, subcategory text, quantity numeric, net numeric);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.replace_invu_sales(text, jsonb) from public, anon, authenticated;
grant execute on function public.replace_invu_sales(text, jsonb) to service_role;

commit;
