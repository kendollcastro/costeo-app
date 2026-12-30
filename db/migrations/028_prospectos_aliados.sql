-- ============================================================
-- SiwaFood — 028: prospectos de aliados (negocios que pueden mandar clientes)
-- Ejecutar después de la 027. Idempotente, en una sola transacción.
--  * La base rechaza repetidos aunque se carguen a mano, por la tarea diaria o en lote:
--    teléfono o WhatsApp (últimos 8 dígitos), correo, web en la misma zona, nombre en la misma zona.
--  * Nada se envía solo: la app abre WhatsApp o el correo con el texto listo y anota lo que la persona confirma.
--  * "No contactar" es definitivo para los mensajes: la base no deja anotar más envíos.
--  * Al convertir en aliado se crea o enlaza el proveedor de Comisiones.
-- ============================================================
begin;

alter table public.section_access drop constraint if exists section_access_section_check;
alter table public.section_access add constraint section_access_section_check check (section in
  ('sales','results','personal','schedules','clock','service','payroll','personal_accounts','aguinaldo',
   'settlements','ccss','waste','closings','commissions','payables','inventory','prospects'));

create or replace function public.can_manage_prospects(p_client_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_consultant() or (public.has_client_role(p_client_id, array['owner','manager'])
    and not exists (select 1 from public.section_access a join public.profiles p on p.id = auth.uid()
      where a.client_id = p_client_id and a.section = 'prospects' and not a.allowed and a.role in ('all', p.role)));
$$;

create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  kind text not null default 'otro' check (kind in ('tour_operador','hotel','condo_admin','transporte','agencia_dmc','rent_a_car','surf','pesca','tienda','otro')),
  zone text not null default '' check (length(zone) <= 80),
  priority text not null default 'media' check (priority in ('alta','media','baja')),
  status text not null default 'nuevo' check (status in ('nuevo','contactado','seguimiento','respondio','aliado','no_interesado','no_contactar')),
  contact_name text not null default '' check (length(contact_name) <= 120),
  whatsapp text not null default '' check (length(whatsapp) <= 40),
  phone text not null default '' check (length(phone) <= 40),
  email text not null default '' check (length(email) <= 160),
  web text not null default '' check (length(web) <= 300),
  source text not null default '' check (length(source) <= 500),
  notes text not null default '' check (length(notes) <= 2000),
  lang text not null default 'es' check (lang in ('es','en')),
  next_step text not null default '' check (length(next_step) <= 200),
  next_step_date date,
  steps_sent smallint not null default 0,
  last_contact_at timestamptz,
  replied_at timestamptz,
  ally_at timestamptz,
  provider_id uuid references public.commission_providers(id) on delete restrict,
  maybe_duplicate_of uuid references public.prospects(id) on delete set null,
  created_by_name text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_prospects_status on public.prospects (client_id, status);
create index if not exists idx_prospects_next on public.prospects (client_id, next_step_date);

-- Una fila por dato que identifica al negocio. La llave primaria es la que impide repetidos.
create table if not exists public.prospect_keys (
  client_id text not null, key text not null,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  primary key (client_id, key)
);
create index if not exists idx_prospect_keys_prospect on public.prospect_keys (prospect_id);

create table if not exists public.prospect_events (
  id uuid primary key default gen_random_uuid(),
  client_id text not null, prospect_id uuid not null references public.prospects(id) on delete cascade,
  channel text not null check (channel in ('whatsapp','correo','llamada','visita','nota','estado')),
  direction text not null default 'salida' check (direction in ('salida','entrada')),
  body text not null default '' check (length(body) <= 4000),
  created_by_name text not null default '', created_at timestamptz not null default now()
);
create index if not exists idx_prospect_events on public.prospect_events (prospect_id, created_at desc);

create table if not exists public.prospect_templates (
  client_id text not null references public.clients(id) on delete cascade,
  step text not null check (step in ('p1','s2','s3','bienvenida')),
  channel text not null check (channel in ('whatsapp','correo')),
  lang text not null check (lang in ('es','en')),
  subject text not null default '' check (length(subject) <= 200),
  body text not null check (length(btrim(body)) between 1 and 3000),
  updated_by_name text not null default '', updated_at timestamptz not null default now(),
  primary key (client_id, step, channel, lang)
);

alter table public.commission_providers add column if not exists referral_code text;
create unique index if not exists idx_commission_providers_code on public.commission_providers (client_id, referral_code) where referral_code is not null;

-- Texto comparable: minúsculas, sin tildes ni signos.
create or replace function public.prospect_plain(p text) returns text
language sql immutable set search_path = public, pg_temp
as $$ select btrim(regexp_replace(translate(lower(coalesce(p,'')), 'áéíóúüñàèìòùâêîôûãõç', 'aeiouunaeiouaeiouaoc'), '[^a-z0-9]+', ' ', 'g')) $$;

-- Sin palabras que lleva cualquiera. Si solo quedan esas, se usa el nombre entero.
create or replace function public.prospect_name_key(p text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  select coalesce(nullif((select string_agg(w, '' order by n) from unnest(string_to_array(public.prospect_plain(p), ' ')) with ordinality q(w,n)
    where length(w) > 1 and w not in ('tour','tours','hotel','hoteles','sa','srl','ltda','the','el','la','los','las','de','del','cr','and')), ''),
    replace(public.prospect_plain(p), ' ', ''))
$$;

create or replace function public.prospect_domain(p text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  select case when d ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and d !~ '(^|\.)(facebook|instagram|tripadvisor|booking|airbnb|google|wa|linktr|tiktok|fishingbooker|hostelworld|expedia)\.[a-z.]+$' then d else '' end
  from (select split_part(split_part(regexp_replace(regexp_replace(lower(btrim(coalesce(p,''))), '^[a-z]+://', ''), '^www\.', ''), '/', 1), '?', 1) as d) q
$$;

create or replace function public.prospect_key_list(p_name text, p_zone text, p_whatsapp text, p_phone text, p_email text, p_web text) returns text[]
language sql immutable set search_path = public, pg_temp
as $$
  select array_agg(distinct k) from (
    select 'tel:' || right(d, 8) as k from (values (regexp_replace(coalesce(p_whatsapp,''),'\D','','g')), (regexp_replace(coalesce(p_phone,''),'\D','','g'))) t(d) where length(d) >= 8
    union all select 'correo:' || lower(btrim(p_email)) where btrim(coalesce(p_email,'')) <> ''
    union all select 'web:' || public.prospect_domain(p_web) || '|' || public.prospect_plain(p_zone) where public.prospect_domain(p_web) <> ''
    union all select 'nombre:' || public.prospect_name_key(p_name) || '|' || public.prospect_plain(p_zone)
  ) q
$$;

create or replace function public.sync_prospect_keys() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  delete from public.prospect_keys where prospect_id = new.id;
  insert into public.prospect_keys (client_id, key, prospect_id)
  select new.client_id, k, new.id from unnest(public.prospect_key_list(new.name, new.zone, new.whatsapp, new.phone, new.email, new.web)) k;
  return null;
exception when unique_violation then
  raise exception 'PROSPECT_DUPLICATE' using errcode = '22023';
end;
$$;
drop trigger if exists trg_prospect_keys on public.prospects;
create trigger trg_prospect_keys after insert or update of name, zone, whatsapp, phone, email, web on public.prospects
  for each row execute function public.sync_prospect_keys();

-- Interna: carga en lote. Devuelve cuántos entraron y con quién chocó cada repetido.
create or replace function public.load_prospects(p_client_id text, p_rows jsonb, p_by text default 'Búsqueda diaria') returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare x record; v_hit text; v_maybe uuid; v_name text; n integer := 0; dup jsonb := '[]'; bad jsonb := '[]';
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'PROSPECT_ROWS' using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(p_rows) as r(name text, kind text, zone text, priority text, contact_name text, whatsapp text, phone text,
      email text, web text, source text, notes text, lang text, next_step text, next_step_date date) loop
    if btrim(coalesce(x.name,'')) = '' then bad := bad || jsonb_build_array('(sin nombre)'); continue; end if;
    select p.name || case when p.status in ('no_contactar','no_interesado') then ' (' || replace(p.status,'_',' ') || ')' else '' end into v_hit
      from public.prospect_keys k join public.prospects p on p.id = k.prospect_id
      where k.client_id = p_client_id and k.key = any(public.prospect_key_list(x.name, x.zone, x.whatsapp, x.phone, x.email, x.web)) limit 1;
    if v_hit is not null then dup := dup || jsonb_build_object('name', x.name, 'of', v_hit); v_hit := null; continue; end if;
    -- Parecido, pero no igual: entra marcado para que una persona lo revise.
    v_name := public.prospect_name_key(x.name);
    select p.id into v_maybe from public.prospects p where p.client_id = p_client_id and (
        (public.prospect_domain(x.web) <> '' and public.prospect_domain(p.web) = public.prospect_domain(x.web))
        or (length(v_name) >= 6 and length(public.prospect_name_key(p.name)) >= 6
          and (strpos(public.prospect_name_key(p.name), v_name) > 0 or strpos(v_name, public.prospect_name_key(p.name)) > 0)))
      order by p.created_at limit 1;
    begin
      insert into public.prospects (client_id, name, kind, zone, priority, contact_name, whatsapp, phone, email, web, source, notes, lang, next_step, next_step_date, maybe_duplicate_of, created_by_name)
      values (p_client_id, btrim(x.name), coalesce(x.kind,'otro'), btrim(coalesce(x.zone,'')), coalesce(x.priority,'media'), btrim(coalesce(x.contact_name,'')),
        btrim(coalesce(x.whatsapp,'')), btrim(coalesce(x.phone,'')), lower(btrim(coalesce(x.email,''))), btrim(coalesce(x.web,'')), btrim(coalesce(x.source,'')),
        btrim(coalesce(x.notes,'')), coalesce(x.lang,'es'), btrim(coalesce(x.next_step,'')), x.next_step_date, v_maybe, p_by);
      n := n + 1;
    exception
      when check_violation then bad := bad || jsonb_build_array(x.name);
      when others then if sqlerrm = 'PROSPECT_DUPLICATE' then dup := dup || jsonb_build_object('name', x.name, 'of', ''); else raise; end if;
    end;
  end loop;
  return jsonb_build_object('added', n, 'duplicates', dup, 'invalid', bad);
end;
$$;

create or replace function public.get_prospects(p_client_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_manage_prospects(p_client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object(
    'prospects', coalesce((select jsonb_agg(to_jsonb(p) - 'client_id' || jsonb_build_object('maybe_name', d.name, 'code', v.referral_code) order by p.created_at desc, p.name)
      from public.prospects p left join public.prospects d on d.id = p.maybe_duplicate_of left join public.commission_providers v on v.id = p.provider_id
      where p.client_id = p_client_id), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(to_jsonb(t) - 'client_id') from public.prospect_templates t where t.client_id = p_client_id), '[]'::jsonb),
    'commissions', (select coalesce(sum(c.amount),0) from public.commissions c where c.client_id = p_client_id and c.status <> 'anulada'
      and exists (select 1 from public.prospects p where p.provider_id = c.provider_id and p.client_id = p_client_id and c.day >= (p.ally_at at time zone 'America/Costa_Rica')::date)));
end;
$$;

create or replace function public.get_prospect_events(p_id uuid) returns setof public.prospect_events
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.prospects p where p.id = p_id and public.can_manage_prospects(p.client_id)) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  return query select * from public.prospect_events e where e.prospect_id = p_id order by e.created_at desc limit 200;
end;
$$;

-- Nuevo (sin id) o edición. Un repetido se rechaza diciendo con quién.
create or replace function public.save_prospect(p_client_id text, p_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r jsonb; v uuid; x record; v_hit text;
begin
  if not public.can_manage_prospects(p_client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  select * into x from jsonb_to_record(p_data) as d(name text, kind text, zone text, priority text, contact_name text, whatsapp text, phone text,
    email text, web text, source text, notes text, lang text, next_step text, next_step_date date);
  if btrim(coalesce(x.name,'')) = '' then raise exception 'PROSPECT_NAME' using errcode = '22023'; end if;
  if p_id is null then
    r := public.load_prospects(p_client_id, jsonb_build_array(p_data), public.current_profile_name());
    if (r->>'added')::int = 0 then
      if jsonb_array_length(r->'duplicates') > 0 then raise exception 'PROSPECT_DUPLICATE:%', r->'duplicates'->0->>'of' using errcode = '22023'; end if;
      raise exception 'PROSPECT_INVALID' using errcode = '22023';
    end if;
    select prospect_id into v from public.prospect_keys where client_id = p_client_id
      and key = 'nombre:' || public.prospect_name_key(x.name) || '|' || public.prospect_plain(x.zone);
    return v;
  end if;
  select p.name into v_hit from public.prospect_keys k join public.prospects p on p.id = k.prospect_id
    where k.client_id = p_client_id and p.id <> p_id and k.key = any(public.prospect_key_list(x.name, x.zone, x.whatsapp, x.phone, x.email, x.web)) limit 1;
  if v_hit is not null then raise exception 'PROSPECT_DUPLICATE:%', v_hit using errcode = '22023'; end if;
  update public.prospects set name = btrim(x.name), kind = coalesce(x.kind,'otro'), zone = btrim(coalesce(x.zone,'')), priority = coalesce(x.priority,'media'),
    contact_name = btrim(coalesce(x.contact_name,'')), whatsapp = btrim(coalesce(x.whatsapp,'')), phone = btrim(coalesce(x.phone,'')), email = lower(btrim(coalesce(x.email,''))),
    web = btrim(coalesce(x.web,'')), source = btrim(coalesce(x.source,'')), notes = btrim(coalesce(x.notes,'')), lang = coalesce(x.lang,'es'),
    next_step = btrim(coalesce(x.next_step,'')), next_step_date = x.next_step_date, updated_at = now()
    where id = p_id and client_id = p_client_id;
  if not found then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  return p_id;
exception when check_violation then raise exception 'PROSPECT_INVALID' using errcode = '22023';
end;
$$;

-- Lo que la persona confirma que hizo. Un mensaje enviado mueve la cadencia: día 0, 3 y 7.
create or replace function public.log_prospect_event(p_id uuid, p_channel text, p_direction text, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.prospects%rowtype; today date := (now() at time zone 'America/Costa_Rica')::date; sent boolean;
begin
  select * into p from public.prospects where id = p_id for update;
  if not found or not public.can_manage_prospects(p.client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  if p_channel is null or p_channel not in ('whatsapp','correo','llamada','visita','nota') or p_direction is null or p_direction not in ('salida','entrada') then raise exception 'PROSPECT_INVALID' using errcode = '22023'; end if;
  if p.status = 'no_contactar' and p_direction = 'salida' and p_channel <> 'nota' then raise exception 'PROSPECT_OPT_OUT' using errcode = '22023'; end if;
  insert into public.prospect_events (client_id, prospect_id, channel, direction, body, created_by_name)
  values (p.client_id, p.id, p_channel, p_direction, left(btrim(coalesce(p_body,'')),4000), public.current_profile_name());
  if p_channel = 'nota' then return; end if;
  if p_direction = 'entrada' then
    update public.prospects set replied_at = coalesce(replied_at, now()), status = case when status in ('nuevo','contactado','seguimiento') then 'respondio' else status end,
      next_step_date = case when status in ('aliado','no_interesado','no_contactar') then next_step_date else today end, next_step = case when status in ('aliado','no_interesado','no_contactar') then next_step else '' end, updated_at = now() where id = p.id;
    return;
  end if;
  sent := p_channel in ('whatsapp','correo') and p.status in ('nuevo','contactado','seguimiento');
  update public.prospects set last_contact_at = now(), updated_at = now(),
    steps_sent = case when sent then least(p.steps_sent + 1, 3) else p.steps_sent end,
    status = case when p.status = 'nuevo' then 'contactado' when p.status = 'contactado' and sent and p.steps_sent >= 1 then 'seguimiento' else p.status end,
    next_step = case when p.status in ('nuevo','contactado','seguimiento') then '' else p.next_step end,
    next_step_date = case when p.status not in ('nuevo','contactado','seguimiento') then p.next_step_date
      when not sent then today + 3 when p.steps_sent = 0 then today + 3 when p.steps_sent = 1 then today + 4 else null end
    where id = p.id;
end;
$$;

create or replace function public.set_prospect_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.prospects%rowtype;
begin
  select * into p from public.prospects where id = p_id for update;
  if not found or not public.can_manage_prospects(p.client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  -- Aliado solo se pone al convertir: ahí se enlaza con Comisiones.
  if p_status is null or p_status not in ('nuevo','contactado','seguimiento','respondio','no_interesado','no_contactar') or p.provider_id is not null and p_status not in ('no_contactar') then raise exception 'PROSPECT_STATUS' using errcode = '22023'; end if;
  if p.status = p_status then return; end if;
  update public.prospects set status = p_status, updated_at = now(),
    replied_at = case when p_status = 'respondio' then coalesce(replied_at, now()) else replied_at end,
    next_step_date = case when p_status in ('no_interesado','no_contactar') then null else next_step_date end where id = p_id;
  insert into public.prospect_events (client_id, prospect_id, channel, body, created_by_name) values (p.client_id, p_id, 'estado', p.status || ' → ' || p_status, public.current_profile_name());
end;
$$;

create or replace function public.clear_prospect_warning(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.prospects set maybe_duplicate_of = null, updated_at = now() where id = p_id and public.can_manage_prospects(client_id);
  if not found then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
end;
$$;

-- p_provider_id nulo crea el proveedor al 5 %. Devuelve el código de aliado.
create or replace function public.convert_prospect(p_id uuid, p_provider_id uuid, p_person text) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.prospects%rowtype; v uuid := p_provider_id; v_code text; v_new boolean := false;
begin
  select * into p from public.prospects where id = p_id for update;
  if not found or not (public.can_manage_prospects(p.client_id) and public.can_pay_commissions(p.client_id)) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  if p.provider_id is not null or p.status = 'no_contactar' then raise exception 'PROSPECT_STATUS' using errcode = '22023'; end if;
  if v is null then
    if btrim(coalesce(p_person,'')) = '' or length(btrim(p_person)) > 120 then raise exception 'PROSPECT_NAME' using errcode = '22023'; end if;
    begin
      insert into public.commission_providers (client_id, name, company, pct) values (p.client_id, btrim(p_person), left(p.name,120), 5) returning id into v;
    exception when unique_violation then raise exception 'PROSPECT_PROVIDER_EXISTS' using errcode = '22023';
    end;
    v_new := true;
  elsif not exists (select 1 from public.commission_providers where id = v and client_id = p.client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501';
  end if;
  select referral_code into v_code from public.commission_providers where id = v;
  while v_code is null loop
    -- Sin letras ni números que se confundan al decirlos.
    select 'ORG-' || string_agg(substr('ABCDEFGHJKMNPQRTUVWXYZ2346789', 1 + floor(random() * 29)::int, 1), '') into v_code from generate_series(1,4);
    if exists (select 1 from public.commission_providers where client_id = p.client_id and referral_code = v_code) then v_code := null; end if;
  end loop;
  update public.commission_providers set referral_code = v_code where id = v and referral_code is null;
  if v_new and (p.whatsapp <> '' or p.phone <> '' or p.email <> '') then
    insert into public.commission_provider_payment (provider_id, method, phone, email) values (v, 'sinpe', coalesce(nullif(p.whatsapp,''), p.phone), p.email) on conflict (provider_id) do nothing;
  end if;
  update public.prospects set provider_id = v, status = 'aliado', ally_at = now(), next_step = '', next_step_date = null, updated_at = now() where id = p_id;
  insert into public.prospect_events (client_id, prospect_id, channel, body, created_by_name) values (p.client_id, p_id, 'estado', p.status || ' → aliado (' || v_code || ')', public.current_profile_name());
  return v_code;
end;
$$;

create or replace function public.save_prospect_template(p_client_id text, p_step text, p_channel text, p_lang text, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_manage_prospects(p_client_id) then raise exception 'PROSPECT_FORBIDDEN' using errcode = '42501'; end if;
  insert into public.prospect_templates (client_id, step, channel, lang, subject, body, updated_by_name)
  values (p_client_id, p_step, p_channel, p_lang, btrim(coalesce(p_subject,'')), btrim(coalesce(p_body,'')), public.current_profile_name())
  on conflict (client_id, step, channel, lang) do update set subject = excluded.subject, body = excluded.body, updated_by_name = excluded.updated_by_name, updated_at = now();
exception when check_violation or not_null_violation then raise exception 'PROSPECT_INVALID' using errcode = '22023';
end;
$$;

-- Las tablas no se leen directo: todo pasa por las funciones.
alter table public.prospects enable row level security;
alter table public.prospect_keys enable row level security;
alter table public.prospect_events enable row level security;
alter table public.prospect_templates enable row level security;
revoke all on public.prospects, public.prospect_keys, public.prospect_events, public.prospect_templates from anon, authenticated;
grant all on public.prospects, public.prospect_keys, public.prospect_events, public.prospect_templates to service_role;
revoke all on function public.can_manage_prospects(text), public.prospect_plain(text), public.prospect_name_key(text), public.prospect_domain(text),
  public.prospect_key_list(text, text, text, text, text, text), public.sync_prospect_keys(), public.load_prospects(text, jsonb, text), public.get_prospects(text),
  public.get_prospect_events(uuid), public.save_prospect(text, uuid, jsonb), public.log_prospect_event(uuid, text, text, text), public.set_prospect_status(uuid, text),
  public.clear_prospect_warning(uuid), public.convert_prospect(uuid, uuid, text), public.save_prospect_template(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.can_manage_prospects(text), public.get_prospects(text), public.get_prospect_events(uuid), public.save_prospect(text, uuid, jsonb),
  public.log_prospect_event(uuid, text, text, text), public.set_prospect_status(uuid, text), public.clear_prospect_warning(uuid),
  public.convert_prospect(uuid, uuid, text), public.save_prospect_template(text, text, text, text, text, text) to authenticated;
grant execute on function public.load_prospects(text, jsonb, text) to service_role;
commit;
