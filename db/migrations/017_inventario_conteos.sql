-- ============================================================
-- SiwaFood — 017: conteo de inventario
-- Ejecutar después de la 016. Idempotente, en una sola transacción.
--  * Cocina cuenta lo suyo y salón el bar; administración ve y revisa todo.
--  * Se cuenta en la unidad del personal; la base convierte a la de Invu.
--  * Sin contar NO es cero: al enviar avisa cuántos faltan.
--  * Quien envió el conteo no lo revisa. La app NO escribe en Invu.
-- ============================================================
begin;
alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','personal','schedules','clock','service','payroll','personal_accounts','aguinaldo',
   'settlements','ccss','waste','closings','commissions','payables','inventory'));

create or replace function public.can_review_stock(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.has_client_role(p_client_id, array['owner','manager']) $$;
create or replace function public.can_count_area(p_client_id text, p_area text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.can_review_stock(p_client_id)
  or (p_area = 'Cocina' and public.has_client_role(p_client_id, array['kitchen_lead']))
  or (p_area = 'Bar' and public.has_client_role(p_client_id, array['floor_lead'])) $$;

create table if not exists public.count_products (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  ref text,                                          -- id de la hoja original
  area text not null check (area in ('Cocina','Bar')),
  section text not null default '',
  sort_order integer not null default 0,
  name text not null check (length(btrim(name)) between 1 and 160),
  count_unit text not null check (length(btrim(count_unit)) between 1 and 40),
  invu_code text not null default '', invu_name text not null default '',
  invu_unit text not null check (invu_unit in ('Litros','Kilogramo','Unidad')),
  factor numeric(12,6) not null check (factor > 0),  -- unidades de Invu por cada unidad contada
  step numeric(8,3) not null default 1 check (step > 0),
  min_qty numeric(12,3) check (min_qty >= 0), max_qty numeric(12,3) check (max_qty >= 0),
  shared boolean not null default false,             -- lo cuentan cocina y bar
  count_last boolean not null default false,
  active boolean not null default true,
  note text not null default '',
  check (max_qty is null or min_qty is null or max_qty >= min_qty),
  unique (client_id, ref)
);
create index if not exists idx_count_products_area on public.count_products (client_id, area, sort_order);

create table if not exists public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  area text not null check (area in ('Cocina','Bar')),
  count_day date not null,
  status text not null default 'abierto' check (status in ('abierto','enviado','revisado','anulado')),
  missing integer not null default 0,
  started_by uuid, started_by_name text not null default '', started_at timestamptz not null default now(),
  submitted_by uuid, submitted_by_name text not null default '', submitted_at timestamptz,
  reviewed_by uuid, reviewed_by_name text not null default '', reviewed_at timestamptz,
  log text not null default ''
);
create unique index if not exists idx_stock_counts_open on public.stock_counts (client_id, area) where status = 'abierto';
create index if not exists idx_stock_counts_day on public.stock_counts (client_id, count_day desc);
create table if not exists public.stock_count_lines (
  count_id uuid not null references public.stock_counts(id) on delete cascade,
  product_id uuid not null references public.count_products(id) on delete restrict,
  qty numeric(12,3) not null check (qty >= 0),
  factor numeric(12,6) not null,                     -- congelado: un cambio de factor no altera conteos viejos
  invu_qty numeric(14,4) generated always as (round(qty * factor, 4)) stored,
  counted_at timestamptz not null default now(),
  counted_by_name text not null default '',
  primary key (count_id, product_id)
);
create table if not exists public.stock_count_extras (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.stock_counts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  unit text not null check (length(btrim(unit)) between 1 and 40),
  qty numeric(12,3) not null check (qty >= 0),
  note text not null default ''
);

create or replace function public.stock_count_for_edit(p_id uuid) returns public.stock_counts
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype;
begin
  select * into c from public.stock_counts where id = p_id for update;
  if not found or not public.can_count_area(c.client_id, c.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  -- Enviado: solo corrige quien revisa.
  if not (c.status = 'abierto' or (c.status = 'enviado' and public.can_review_stock(c.client_id))) then
    raise exception 'COUNT_CLOSED' using errcode = '22023';
  end if;
  return c;
end;
$$;

-- Abre el conteo del área o devuelve el que ya estaba abierto.
create or replace function public.start_stock_count(p_client_id text, p_area text) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v uuid;
begin
  if not public.can_count_area(p_client_id, p_area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  insert into public.stock_counts (client_id, area, count_day, started_by, started_by_name)
  values (p_client_id, p_area, public.client_today(p_client_id), auth.uid(), public.current_profile_name())
  on conflict (client_id, area) where status = 'abierto' do nothing returning id into v;
  if v is null then
    select id into v from public.stock_counts where client_id = p_client_id and area = p_area and status = 'abierto';
  end if;
  return v;
end;
$$;

-- Guarda varias líneas a la vez. qty null = quitar (vuelve a "sin contar").
create or replace function public.save_count_lines(p_count_id uuid, p_lines jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype; n integer;
begin
  c := public.stock_count_for_edit(p_count_id);
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 600 then
    raise exception 'COUNT_LINES' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid, qty numeric)
             left join public.count_products p on p.id = l.product_id and p.client_id = c.client_id and p.area = c.area
             where p.id is null or l.qty < 0 or l.qty > 100000)
     or (select count(*) <> count(distinct l.product_id) from jsonb_to_recordset(p_lines) as l(product_id uuid)) then
    raise exception 'COUNT_LINES' using errcode = '22023';
  end if;
  delete from public.stock_count_lines x using jsonb_to_recordset(p_lines) as l(product_id uuid, qty numeric)
   where x.count_id = c.id and x.product_id = l.product_id and l.qty is null;
  insert into public.stock_count_lines as x (count_id, product_id, qty, factor, counted_at, counted_by_name)
  select c.id, p.id, l.qty, p.factor,
         least(greatest(coalesce(l.counted_at, now()), c.started_at), now()), public.current_profile_name()
    from jsonb_to_recordset(p_lines) as l(product_id uuid, qty numeric, counted_at timestamptz)
    join public.count_products p on p.id = l.product_id where l.qty is not null
  on conflict (count_id, product_id) do update set qty = excluded.qty, factor = excluded.factor,
    counted_at = excluded.counted_at, counted_by_name = excluded.counted_by_name;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.save_count_extra(p_count_id uuid, p_name text, p_unit text, p_qty numeric, p_note text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v uuid;
begin
  perform public.stock_count_for_edit(p_count_id);
  insert into public.stock_count_extras (count_id, name, unit, qty, note)
  values (p_count_id, btrim(p_name), btrim(p_unit), p_qty, left(btrim(coalesce(p_note,'')),300)) returning id into v;
  return v;
end;
$$;
create or replace function public.delete_count_extra(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v uuid;
begin
  select count_id into v from public.stock_count_extras where id = p_id;
  if v is null then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  perform public.stock_count_for_edit(v);
  delete from public.stock_count_extras where id = p_id;
end;
$$;

create or replace function public.submit_stock_count(p_id uuid, p_allow_missing boolean default false) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype; v_missing integer;
begin
  c := public.stock_count_for_edit(p_id);
  if c.status <> 'abierto' then raise exception 'COUNT_CLOSED' using errcode = '22023'; end if;
  if not exists (select 1 from public.stock_count_lines where count_id = c.id) then raise exception 'COUNT_EMPTY' using errcode = '22023'; end if;
  select count(*) into v_missing from public.count_products p
   where p.client_id = c.client_id and p.area = c.area and p.active
     and not exists (select 1 from public.stock_count_lines l where l.count_id = c.id and l.product_id = p.id);
  if v_missing > 0 and not coalesce(p_allow_missing, false) then
    raise exception 'COUNT_MISSING:%', v_missing using errcode = '22023';
  end if;
  update public.stock_counts set status = 'enviado', missing = v_missing, submitted_at = now(),
    submitted_by = auth.uid(), submitted_by_name = public.current_profile_name() where id = c.id;
  return v_missing;
end;
$$;

-- p_action: revisar | reabrir | anular. Reabrir y anular piden motivo.
create or replace function public.review_stock_count(p_id uuid, p_action text, p_reason text default '') returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype; v_log text;
begin
  select * into c from public.stock_counts where id = p_id for update;
  if not found or not public.can_review_stock(c.client_id) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('revisar','reabrir','anular') then raise exception 'COUNT_ACTION' using errcode = '22023'; end if;
  if p_action <> 'revisar' and btrim(coalesce(p_reason,'')) = '' then raise exception 'COUNT_REASON' using errcode = '22023'; end if;
  if (p_action = 'revisar' and c.status <> 'enviado') or (p_action = 'reabrir' and c.status not in ('enviado','revisado'))
     or (p_action = 'anular' and c.status = 'anulado') then raise exception 'COUNT_CLOSED' using errcode = '22023'; end if;
  if p_action = 'revisar' and c.submitted_by = auth.uid() then raise exception 'COUNT_OWN' using errcode = '42501'; end if;
  if p_action = 'reabrir' and exists (select 1 from public.stock_counts where client_id = c.client_id and area = c.area and status = 'abierto') then
    raise exception 'COUNT_ALREADY_OPEN' using errcode = '22023';
  end if;
  v_log := concat_ws(E'\n', nullif(c.log,''), format('%s · %s · %s%s', to_char(now() at time zone 'America/Costa_Rica','DD/MM/YYYY HH24:MI'),
    p_action, public.current_profile_name(), case when btrim(coalesce(p_reason,'')) <> '' then ': ' || left(btrim(p_reason),300) else '' end));
  update public.stock_counts set log = v_log,
    status = case p_action when 'revisar' then 'revisado' when 'reabrir' then 'abierto' else 'anulado' end,
    reviewed_by = case when p_action = 'revisar' then auth.uid() end,
    reviewed_by_name = case when p_action = 'revisar' then public.current_profile_name() else '' end,
    reviewed_at = case when p_action = 'revisar' then now() end where id = c.id;
end;
$$;

-- Lo que hay que pedir: contado por debajo del mínimo, hasta llegar al máximo.
create or replace function public.stock_order_list(p_count_id uuid)
returns table (product_id uuid, section text, name text, count_unit text, qty numeric, min_qty numeric, max_qty numeric, to_order numeric)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype;
begin
  select * into c from public.stock_counts where id = p_count_id;
  if not found or not public.can_count_area(c.client_id, c.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  return query select p.id, p.section, p.name, p.count_unit, l.qty, p.min_qty, p.max_qty, greatest(coalesce(p.max_qty, p.min_qty) - l.qty, 0)
    from public.stock_count_lines l join public.count_products p on p.id = l.product_id
   where l.count_id = c.id and p.min_qty is not null and l.qty < p.min_qty order by p.section, p.sort_order;
end;
$$;

-- Suma cocina + bar por código de Invu, con valor. Un producto compartido que
-- contó una sola área sale con incomplete = true: no debe subirse a Invu.
create or replace function public.stock_count_totals(p_ids uuid[])
returns table (invu_code text, invu_name text, invu_unit text, invu_qty numeric, areas text, incomplete boolean,
  is_subrecipe boolean, unit_cost numeric, value numeric, last_counted_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_client text;
begin
  if coalesce(cardinality(p_ids),0) = 0 or exists (select 1 from unnest(p_ids) i left join public.stock_counts c on c.id = i
      where c.id is null or not public.can_review_stock(c.client_id)) then
    raise exception 'COUNT_FORBIDDEN' using errcode = '42501';
  end if;
  if (select count(distinct c.client_id) from public.stock_counts c where c.id = any(p_ids)) <> 1
     or exists (select 1 from public.stock_counts c where c.id = any(p_ids) group by c.area having count(*) > 1) then
    raise exception 'COUNT_SELECTION' using errcode = '22023';
  end if;
  select c.client_id into v_client from public.stock_counts c where c.id = p_ids[1];
  return query
  select p.invu_code, max(p.invu_name), max(p.invu_unit), sum(l.invu_qty), string_agg(distinct p.area, ' + ' order by p.area),
    bool_or(p.shared) and count(distinct p.area) < 2, p.invu_code ilike 'SB%',
    max(k.unit_cost * case when k.unit in ('g','ml') then 1000 else 1 end),
    round(sum(l.invu_qty) * max(k.unit_cost * case when k.unit in ('g','ml') then 1000 else 1 end), 2), max(l.counted_at)
  from public.stock_count_lines l join public.count_products p on p.id = l.product_id
  left join public.invu_catalog k on k.client_id = v_client and k.kind = 'ingredient' and k.code = p.invu_code and k.code <> ''
  where l.count_id = any(p_ids) group by p.invu_code order by max(p.invu_name);
end;
$$;

-- RLS -------------------------------------------------------------------------
alter table public.count_products enable row level security;
alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;
alter table public.stock_count_extras enable row level security;
revoke all on public.count_products, public.stock_counts, public.stock_count_lines, public.stock_count_extras from anon, authenticated;
grant all on public.count_products, public.stock_counts, public.stock_count_lines, public.stock_count_extras to service_role;
grant select on public.count_products, public.stock_counts, public.stock_count_lines, public.stock_count_extras to authenticated;
grant insert (client_id, area, section, sort_order, name, count_unit, invu_code, invu_name, invu_unit, factor, step, min_qty, max_qty, shared, count_last, active, note),
      update (section, sort_order, name, count_unit, invu_code, invu_name, invu_unit, factor, step, min_qty, max_qty, shared, count_last, active, note)
  on public.count_products to authenticated;
create or replace function public.can_see_count(p_count_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select public.can_count_area(client_id, area) from public.stock_counts where id = p_count_id), false) $$;
drop policy if exists count_products_select on public.count_products;
create policy count_products_select on public.count_products for select to authenticated using (public.can_count_area(client_id, area));
drop policy if exists count_products_insert on public.count_products;
create policy count_products_insert on public.count_products for insert to authenticated with check (public.can_review_stock(client_id));
drop policy if exists count_products_update on public.count_products;
create policy count_products_update on public.count_products for update to authenticated using (public.can_review_stock(client_id)) with check (public.can_review_stock(client_id));
drop policy if exists stock_counts_select on public.stock_counts;
create policy stock_counts_select on public.stock_counts for select to authenticated using (public.can_count_area(client_id, area));
drop policy if exists stock_count_lines_select on public.stock_count_lines;
create policy stock_count_lines_select on public.stock_count_lines for select to authenticated using (public.can_see_count(count_id));
drop policy if exists stock_count_extras_select on public.stock_count_extras;
create policy stock_count_extras_select on public.stock_count_extras for select to authenticated using (public.can_see_count(count_id));

revoke all on function public.stock_count_for_edit(uuid) from public, anon, authenticated;
revoke all on function public.can_review_stock(text), public.can_count_area(text, text), public.can_see_count(uuid),
  public.start_stock_count(text, text), public.save_count_lines(uuid, jsonb), public.save_count_extra(uuid, text, text, numeric, text),
  public.delete_count_extra(uuid), public.submit_stock_count(uuid, boolean), public.review_stock_count(uuid, text, text),
  public.stock_order_list(uuid), public.stock_count_totals(uuid[]) from public, anon;
grant execute on function public.can_review_stock(text), public.can_count_area(text, text), public.can_see_count(uuid),
  public.start_stock_count(text, text), public.save_count_lines(uuid, jsonb), public.save_count_extra(uuid, text, text, numeric, text),
  public.delete_count_extra(uuid), public.submit_stock_count(uuid, boolean), public.review_stock_count(uuid, text, text),
  public.stock_order_list(uuid), public.stock_count_totals(uuid[]) to authenticated;
commit;
