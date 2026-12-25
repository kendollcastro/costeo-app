-- ============================================================
-- SiwaFood — 011: mermas
-- Ejecutar después de la 010. Idempotente, en una sola transacción.
--
--  1. invu_catalog: copia de solo lectura de ingredientes y platos de Invu.
--  2. waste_entries: registro diario. Nombre, unidad y costo los pone el
--     servidor desde el catálogo; el navegador no los puede escribir.
--  3. review_waste(): aprobar o rechazar. Quien registra no aprueba.
--  4. mark_waste_loaded(): anota en qué merma de Invu quedó. La app NO escribe en Invu.
-- ============================================================
begin;

-- 0. Sección "waste" en Ajustes → Accesos (solo oculta) -----------
alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','personal','schedules','clock','service','payroll',
   'personal_accounts','aguinaldo','settlements','ccss','waste'));

-- 1. Catálogo de Invu ----------------------------------------------
create table if not exists public.invu_catalog (
  client_id text not null references public.clients(id) on delete restrict,
  kind text not null check (kind in ('ingredient','menu_item')),
  invu_id integer not null,
  code text not null default '',
  name text not null,
  unit text not null check (unit in ('g','ml','u')),
  unit_cost numeric(16,6) not null default 0 check (unit_cost >= 0),
  active boolean not null default true,
  synced_at timestamptz not null default now(),
  primary key (client_id, kind, invu_id)
);

-- 2. Registro de mermas ----------------------------------------------
create table if not exists public.waste_entries (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  day date not null,
  area text not null check (area in ('Cocina','Bar')),
  kind text not null check (kind in ('ingredient','menu_item')),
  invu_id integer not null,
  quantity numeric(12,3) not null check (quantity > 0),   -- en la unidad del catálogo
  reason text not null check (reason in
    ('vencido','error_preparacion','devolucion','caida_rotura','sobrante','otro')),
  notes text not null default '' check (length(notes) <= 500),
  item_name text not null,
  unit text not null,
  unit_cost numeric(16,6) not null,
  cost numeric(14,2) not null,
  status text not null default 'registrada'
    check (status in ('registrada','aprobada','rechazada','cargada')),
  created_by uuid,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text not null default '',
  invu_shrinkage_id integer,
  loaded_at timestamptz,
  foreign key (client_id, kind, invu_id) references public.invu_catalog(client_id, kind, invu_id)
);
create index if not exists idx_waste_entries_day on public.waste_entries (client_id, day);

-- 3. Permisos -----------------------------------------------------------
create or replace function public.can_access_waste(p_client_id text, p_area text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or coalesce((
    select p.client_id = p_client_id and (
         p.role in ('owner','manager')
      or (p.role = 'kitchen_lead' and p_area = 'Cocina')
      or (p.role = 'floor_lead' and p_area = 'Bar'))
    from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.can_review_waste(p_client_id text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or coalesce((
    select p.client_id = p_client_id and p.role in ('owner','manager')
    from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.can_view_invu_catalog(p_client_id text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or coalesce((
    select p.client_id = p_client_id
       and p.role in ('owner','manager','kitchen_lead','floor_lead')
    from public.profiles p where p.id = auth.uid()), false);
$$;

-- El servidor completa y congela nombre, unidad y costo.
create or replace function public.fill_waste_entry()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  c public.invu_catalog%rowtype;
  v_today date;
begin
  if tg_op = 'UPDATE' and old.status <> 'registrada' then
    return new;  -- lo cambian solo las funciones de abajo
  end if;
  if tg_op = 'UPDATE' and new.status <> old.status then
    return new;  -- revisión: no recalcula el costo que vio quien aprueba
  end if;

  select (now() at time zone coalesce(timezone, 'America/Costa_Rica'))::date
    into v_today from public.clients where id = new.client_id;
  if new.day > v_today or new.day < v_today - 7 then
    raise exception 'WASTE_DAY_RANGE' using errcode = '22023';
  end if;
  if new.reason = 'otro' and btrim(new.notes) = '' then
    raise exception 'WASTE_NOTE_REQUIRED' using errcode = '22023';
  end if;

  select * into c from public.invu_catalog
   where client_id = new.client_id and kind = new.kind and invu_id = new.invu_id;
  if not found or (tg_op = 'INSERT' and not c.active) then
    raise exception 'WASTE_ITEM_NOT_FOUND' using errcode = '22023';
  end if;

  new.item_name := c.name;
  new.unit := c.unit;
  new.unit_cost := c.unit_cost;
  new.cost := round(new.quantity * c.unit_cost, 2);
  if tg_op = 'INSERT' then
    new.status := 'registrada';
    new.created_by := auth.uid();
    new.created_at := now();
    select coalesce(nullif(btrim(full_name), ''), email, '') into new.created_by_name
      from public.profiles where id = auth.uid();
    new.created_by_name := coalesce(new.created_by_name, '');
  end if;
  return new;
end;
$$;
drop trigger if exists trg_waste_fill on public.waste_entries;
create trigger trg_waste_fill before insert or update on public.waste_entries
  for each row execute function public.fill_waste_entry();

alter table public.invu_catalog enable row level security;
alter table public.waste_entries enable row level security;
revoke all on public.invu_catalog, public.waste_entries from anon, authenticated;
grant select on public.invu_catalog, public.waste_entries to authenticated;
grant insert (client_id, day, area, kind, invu_id, quantity, reason, notes)
  on public.waste_entries to authenticated;
grant update (day, kind, invu_id, quantity, reason, notes) on public.waste_entries to authenticated;
grant delete on public.waste_entries to authenticated;
grant select, insert, update, delete on public.invu_catalog, public.waste_entries to service_role;

drop policy if exists invu_catalog_select on public.invu_catalog;
create policy invu_catalog_select on public.invu_catalog for select to authenticated
  using (public.can_view_invu_catalog(client_id));
drop policy if exists waste_select on public.waste_entries;
create policy waste_select on public.waste_entries for select to authenticated
  using (public.can_access_waste(client_id, area));
drop policy if exists waste_insert on public.waste_entries;
create policy waste_insert on public.waste_entries for insert to authenticated
  with check (public.can_access_waste(client_id, area));
drop policy if exists waste_update on public.waste_entries;
create policy waste_update on public.waste_entries for update to authenticated
  using (status = 'registrada' and created_by = auth.uid() and public.can_access_waste(client_id, area))
  with check (status = 'registrada' and created_by = auth.uid() and public.can_access_waste(client_id, area));
drop policy if exists waste_delete on public.waste_entries;
create policy waste_delete on public.waste_entries for delete to authenticated
  using (status = 'registrada' and created_by = auth.uid() and public.can_access_waste(client_id, area));

-- 4. Revisión: todo o nada -------------------------------------------------
create or replace function public.review_waste(p_ids uuid[], p_approve boolean, p_note text default '')
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  if p_approve is null or coalesce(cardinality(p_ids), 0) = 0 then
    raise exception 'WASTE_NOTHING_SELECTED' using errcode = '22023';
  end if;
  if not p_approve and btrim(coalesce(p_note, '')) = '' then
    raise exception 'WASTE_NOTE_REQUIRED' using errcode = '22023';
  end if;
  for r in select * from public.waste_entries where id = any(p_ids) order by id for update loop
    if not public.can_review_waste(r.client_id) then
      raise exception 'WASTE_FORBIDDEN' using errcode = '42501';
    end if;
    if r.created_by is not distinct from auth.uid() then
      raise exception 'WASTE_OWN_ENTRY' using errcode = '42501';
    end if;
    if r.status <> 'registrada' then
      raise exception 'WASTE_ALREADY_REVIEWED' using errcode = '22023';
    end if;
    update public.waste_entries
       set status = case when p_approve then 'aprobada' else 'rechazada' end,
           reviewed_by = auth.uid(), reviewed_at = now(),
           review_note = left(btrim(coalesce(p_note, '')), 500)
     where id = r.id;
    n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'WASTE_ITEM_NOT_FOUND' using errcode = '22023';
  end if;
  return n;
end;
$$;

-- 5. Marcar como cargada en Invu (solo consultor) ------------------------------
create or replace function public.mark_waste_loaded(p_ids uuid[], p_invu_shrinkage_id integer)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if not public.is_consultant() then
    raise exception 'WASTE_FORBIDDEN' using errcode = '42501';
  end if;
  if p_invu_shrinkage_id is null or p_invu_shrinkage_id <= 0 or coalesce(cardinality(p_ids), 0) = 0 then
    raise exception 'WASTE_NOTHING_SELECTED' using errcode = '22023';
  end if;
  update public.waste_entries
     set status = 'cargada', invu_shrinkage_id = p_invu_shrinkage_id, loaded_at = now()
   where id = any(p_ids) and status = 'aprobada';
  get diagnostics n = row_count;
  if n <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'WASTE_NOT_APPROVED' using errcode = '22023';
  end if;
  return n;
end;
$$;

-- 6. Reemplazo del catálogo (solo sincronización) --------------------------------
create or replace function public.replace_invu_catalog(p_client_id text, p_items jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El catálogo llegó vacío';
  end if;
  -- Lo que ya no viene queda inactivo: no se borra, porque hay mermas que lo usan.
  update public.invu_catalog set active = false where client_id = p_client_id;
  insert into public.invu_catalog (client_id, kind, invu_id, code, name, unit, unit_cost, active, synced_at)
  select p_client_id, x.kind, x.invu_id, coalesce(x.code, ''), x.name, x.unit,
         coalesce(x.unit_cost, 0), true, now()
  from jsonb_to_recordset(p_items)
    as x(kind text, invu_id integer, code text, name text, unit text, unit_cost numeric)
  on conflict (client_id, kind, invu_id) do update
    set code = excluded.code, name = excluded.name, unit = excluded.unit,
        unit_cost = excluded.unit_cost, active = true, synced_at = now();
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.can_access_waste(text, text), public.can_review_waste(text),
  public.can_view_invu_catalog(text), public.fill_waste_entry(),
  public.review_waste(uuid[], boolean, text), public.mark_waste_loaded(uuid[], integer),
  public.replace_invu_catalog(text, jsonb) from public, anon, authenticated;
grant execute on function public.can_access_waste(text, text), public.can_review_waste(text),
  public.can_view_invu_catalog(text), public.review_waste(uuid[], boolean, text),
  public.mark_waste_loaded(uuid[], integer) to authenticated;
grant execute on function public.replace_invu_catalog(text, jsonb) to service_role;

commit;
