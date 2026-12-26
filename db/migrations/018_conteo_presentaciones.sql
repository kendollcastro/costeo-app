-- ============================================================
-- SiwaFood — 018: conteo por presentación y ajustes de los líderes
-- Ejecutar después de la 017. Idempotente, en una sola transacción.
--  * Un producto de Invu puede contarse en varias presentaciones
--    (porción, paquete, kg): varias filas con el mismo invu_code.
--  * "parts": un paquete mezclado se reparte entre varios productos de Invu.
--  * Cocina y salón ajustan SU lista: ocultar, mostrar, nota, mínimo, máximo y
--    agregar productos. Peso, código y factor siguen siendo de administración.
--  * Comentarios por producto en cada conteo. Todo cambio de la lista queda en
--    la bitácora. La app sigue SIN escribir en Invu.
-- ============================================================
begin;

create or replace function public.valid_count_parts(p jsonb) returns boolean
language sql immutable set search_path = public, pg_temp
as $$ select p is null or (jsonb_typeof(p) = 'array' and jsonb_array_length(p) between 1 and 30 and not exists (
  select 1 from jsonb_array_elements(p) e where coalesce(e->>'code','') = '' or coalesce(e->>'name','') = ''
    or coalesce(e->>'unit','') not in ('Litros','Kilogramo','Unidad') or jsonb_typeof(e->'qty') is distinct from 'number'
    or (e->>'qty')::numeric <= 0)) $$;

alter table public.count_products add column if not exists parts jsonb;
alter table public.stock_count_lines add column if not exists parts jsonb;   -- congelado al contar
alter table public.count_products drop constraint if exists count_products_parts_check;
alter table public.count_products add constraint count_products_parts_check check (public.valid_count_parts(parts));

create table if not exists public.stock_count_notes (
  count_id uuid not null references public.stock_counts(id) on delete cascade,
  product_id uuid not null references public.count_products(id) on delete restrict,
  note text not null check (length(btrim(note)) between 1 and 300),
  noted_by_name text not null default '', noted_at timestamptz not null default now(),
  primary key (count_id, product_id)
);
create table if not exists public.count_product_log (
  id bigint generated always as identity primary key,
  client_id text not null references public.clients(id) on delete restrict,
  area text not null, product_id uuid not null references public.count_products(id) on delete cascade,
  product_name text not null, detail text not null, reason text not null default '',
  changed_by uuid, changed_by_name text not null default '', changed_at timestamptz not null default now()
);
create index if not exists idx_count_product_log on public.count_product_log (client_id, area, changed_at desc);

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
drop trigger if exists trg_count_product_log on public.count_products;
create trigger trg_count_product_log after insert or update on public.count_products for each row execute function public.log_count_product();

-- El líder ajusta su lista. Ocultar quita la línea del conteo abierto: algo que
-- no se ve no puede quedar sumando.
create or replace function public.adjust_count_product(p_id uuid, p_active boolean, p_min numeric, p_max numeric, p_note text, p_reason text default '')
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.count_products%rowtype;
begin
  select * into p from public.count_products where id = p_id for update;
  if not found or not public.can_count_area(p.client_id, p.area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if p_active is null or p_min < 0 or p_max < 0 or p_max < p_min or p_min > 100000 or p_max > 100000 then
    raise exception 'COUNT_LIMITS' using errcode = '22023';
  end if;
  perform set_config('app.count_reason', left(btrim(coalesce(p_reason,'')),300), true);
  update public.count_products set active = p_active, min_qty = p_min, max_qty = p_max, note = left(btrim(coalesce(p_note,'')),300) where id = p.id;
  perform set_config('app.count_reason', '', true);
  if not p_active then
    delete from public.stock_count_lines l using public.stock_counts c
     where l.product_id = p.id and c.id = l.count_id and c.status = 'abierto';
  end if;
end;
$$;

-- Producto nuevo en la lista del área. Queda sin código de Invu hasta que
-- administración lo enlace; mientras tanto se cuenta, pero no suma a Invu.
create or replace function public.add_count_product(p_client_id text, p_area text, p_section text, p_name text, p_unit text, p_note text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v uuid;
begin
  if not public.can_count_area(p_client_id, p_area) then raise exception 'COUNT_FORBIDDEN' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_name,''))) not between 1 and 160 or length(btrim(coalesce(p_unit,''))) not between 1 and 40
     or length(btrim(coalesce(p_section,''))) not between 1 and 80 then raise exception 'COUNT_PRODUCT' using errcode = '22023'; end if;
  if exists (select 1 from public.count_products where client_id = p_client_id and area = p_area and lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'COUNT_DUPLICATE' using errcode = '22023';
  end if;
  insert into public.count_products (client_id, area, section, sort_order, name, count_unit, invu_unit, factor, note)
  values (p_client_id, p_area, btrim(p_section),
    coalesce((select max(sort_order) from public.count_products where client_id = p_client_id and area = p_area and section = btrim(p_section)),
             (select max(sort_order) from public.count_products where client_id = p_client_id and area = p_area), 0) + 1,
    btrim(p_name), btrim(p_unit), 'Unidad', 1, left(btrim(coalesce(p_note,'')),300)) returning id into v;
  return v;
end;
$$;

-- Comentario del producto en ESTE conteo ("2 paquetes abiertos"). Vacío = borrar.
create or replace function public.save_count_note(p_count_id uuid, p_product_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.stock_counts%rowtype;
begin
  c := public.stock_count_for_edit(p_count_id);
  if not exists (select 1 from public.count_products where id = p_product_id and client_id = c.client_id and area = c.area) then
    raise exception 'COUNT_LINES' using errcode = '22023';
  end if;
  if btrim(coalesce(p_note,'')) = '' then
    delete from public.stock_count_notes where count_id = c.id and product_id = p_product_id;
  else
    insert into public.stock_count_notes as n (count_id, product_id, note, noted_by_name)
    values (c.id, p_product_id, left(btrim(p_note),300), public.current_profile_name())
    on conflict (count_id, product_id) do update set note = excluded.note, noted_by_name = excluded.noted_by_name, noted_at = now();
  end if;
end;
$$;

-- Igual que en la 017, y además congela las partes de las mezclas.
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
  insert into public.stock_count_lines as x (count_id, product_id, qty, factor, parts, counted_at, counted_by_name)
  select c.id, p.id, l.qty, p.factor, p.parts,
         least(greatest(coalesce(l.counted_at, now()), c.started_at), now()), public.current_profile_name()
    from jsonb_to_recordset(p_lines) as l(product_id uuid, qty numeric, counted_at timestamptz)
    join public.count_products p on p.id = l.product_id where l.qty is not null
  on conflict (count_id, product_id) do update set qty = excluded.qty, factor = excluded.factor, parts = excluded.parts,
    counted_at = excluded.counted_at, counted_by_name = excluded.counted_by_name;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Totales por código de Invu: suma presentaciones y reparte las mezclas.
-- missing_presentations = presentaciones activas de ese código que nadie contó
-- (por ejemplo, contaron el filete y no el carpaccio): el total está corto.
drop function if exists public.stock_count_totals(uuid[]);
create function public.stock_count_totals(p_ids uuid[])
returns table (invu_code text, invu_name text, invu_unit text, invu_qty numeric, areas text, incomplete boolean,
  is_subrecipe boolean, unit_cost numeric, value numeric, last_counted_at timestamptz, missing_presentations integer)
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
  with li as (
    select p.id, p.area, p.shared, p.name, p.invu_code as code, p.invu_name as iname, p.invu_unit as iunit, l.qty, l.invu_qty as iq, l.parts, l.counted_at
    from public.stock_count_lines l join public.count_products p on p.id = l.product_id where l.count_id = any(p_ids)
  ), x as (
    select case when li.code = '' then 'sin:' || li.id else li.code end as k, li.code, coalesce(nullif(li.iname,''), li.name) as iname, li.iunit, li.iq, li.area, li.shared, li.counted_at
    from li where li.parts is null
    union all
    select e->>'code', e->>'code', e->>'name', e->>'unit', round(li.qty * (e->>'qty')::numeric, 4), li.area, false, li.counted_at
    from li cross join lateral jsonb_array_elements(li.parts) e where li.parts is not null
  ), falta as (
    select q.code, count(*)::integer as n from (
      select distinct p.id, coalesce(e->>'code', p.invu_code) as code
      from public.count_products p left join lateral jsonb_array_elements(p.parts) e on true
      where p.client_id = v_client and p.active and p.area in (select c.area from public.stock_counts c where c.id = any(p_ids))
        and not exists (select 1 from li where li.id = p.id)) q
    where q.code <> '' group by q.code
  ), g as (
    select x.k, max(x.code) as code, max(x.iname) as iname, max(x.iunit) as iunit, sum(x.iq) as iq,
      string_agg(distinct x.area, ' + ' order by x.area) as areas, bool_or(x.shared) and count(distinct x.area) < 2 as falta_area, max(x.counted_at) as at
    from x group by x.k
  )
  select g.code, g.iname, g.iunit, g.iq, g.areas, g.falta_area or coalesce(falta.n,0) > 0, g.code ilike 'SB%',
    c.cost, round(g.iq * c.cost, 2), g.at, coalesce(falta.n,0)
  from g left join falta on falta.code = g.code
  left join lateral (select max(k.unit_cost * case when k.unit in ('g','ml') then 1000 else 1 end) as cost from public.invu_catalog k
    where k.client_id = v_client and k.kind = 'ingredient' and k.code = g.code and k.code <> '') c on true
  order by g.iname;
end;
$$;

-- RLS -------------------------------------------------------------------------
alter table public.stock_count_notes enable row level security;
alter table public.count_product_log enable row level security;
revoke all on public.stock_count_notes, public.count_product_log from anon, authenticated;
grant all on public.stock_count_notes, public.count_product_log to service_role;
grant select on public.stock_count_notes, public.count_product_log to authenticated;
drop policy if exists stock_count_notes_select on public.stock_count_notes;
create policy stock_count_notes_select on public.stock_count_notes for select to authenticated using (public.can_see_count(count_id));
drop policy if exists count_product_log_select on public.count_product_log;
create policy count_product_log_select on public.count_product_log for select to authenticated using (public.can_count_area(client_id, area));

revoke all on function public.log_count_product() from public, anon, authenticated;
revoke all on function public.valid_count_parts(jsonb), public.adjust_count_product(uuid, boolean, numeric, numeric, text, text),
  public.add_count_product(text, text, text, text, text, text), public.save_count_note(uuid, uuid, text),
  public.save_count_lines(uuid, jsonb), public.stock_count_totals(uuid[]) from public, anon;
grant execute on function public.valid_count_parts(jsonb), public.adjust_count_product(uuid, boolean, numeric, numeric, text, text),
  public.add_count_product(text, text, text, text, text, text), public.save_count_note(uuid, uuid, text),
  public.save_count_lines(uuid, jsonb), public.stock_count_totals(uuid[]) to authenticated;
commit;
