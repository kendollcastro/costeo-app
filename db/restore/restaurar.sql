-- Devuelve los datos de un respaldo. REEMPLAZA todo lo que haya en el esquema public.
-- Uso: psql "$DESTINO" -v ON_ERROR_STOP=1 -v archivo=respaldo.json -v confirmo=REEMPLAZAR -f db/restore/restaurar.sql
-- (antes: gunzip -k respaldo.json.gz). La base ya debe tener db/schema.sql y las migraciones.
-- Corre en una sola transacción: si algo no calza, no cambia nada.
\set contenido `cat :archivo`
begin;
set local statement_timeout = 0;
-- Sin validar relaciones ni disparar automatismos mientras entran las tablas.
set local session_replication_role = replica;
create temp table respaldo on commit drop as select :'contenido'::jsonb as d, :'confirmo'::text as ok;
do $$
declare d jsonb; ok text; t text; cols text; n bigint; seq record;
begin
  select r.d, r.ok into d, ok from respaldo r;
  if ok <> 'REEMPLAZAR' or d->>'format' <> '1' then raise exception 'Falta -v confirmo=REEMPLAZAR o el archivo no es un respaldo'; end if;
  for t in select jsonb_object_keys(d->'tables') loop
    if to_regclass(format('public.%I', t)) is null then raise exception 'La base no tiene la tabla %: faltan migraciones', t; end if;
  end loop;
  select string_agg(format('public.%I', c.relname), ', ') into t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';
  execute 'truncate ' || t;
  for t in select jsonb_object_keys(d->'tables') loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
      from information_schema.columns where table_schema = 'public' and table_name = t and is_generated = 'NEVER';
    execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I, $1)', t, cols, cols, t) using d->'tables'->t;
    execute format('select count(*) from public.%I', t) into n;
    if n <> (d->'counts'->>t)::bigint then raise exception 'La tabla % quedó con % filas y el respaldo trae %', t, n, d->'counts'->>t; end if;
  end loop;
  for seq in select s.relname as name, c.relname as tab, a.attname as col from pg_class s join pg_depend p on p.objid = s.oid and p.deptype in ('a','i')
      join pg_class c on c.oid = p.refobjid join pg_attribute a on a.attrelid = c.oid and a.attnum = p.refobjsubid
      where s.relkind = 'S' and s.relnamespace = 'public'::regnamespace loop
    execute format('select setval(%L, coalesce((select max(%I) from public.%I), 0) + 1, false)', 'public.' || quote_ident(seq.name), seq.col, seq.tab);
  end loop;
  raise notice 'Listo: % filas del respaldo del %', d->>'row_count', d->>'made_at';
end $$;
commit;
