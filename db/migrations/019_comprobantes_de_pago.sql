-- ============================================================
-- SiwaFood — 019: comprobantes de pago a proveedores
-- Ejecutar después de la 018. Idempotente, en una sola transacción.
--  * Foto, captura o PDF del banco ligado a UN pago. Varios por pago (máx. 5).
--  * Archivo en un bucket PRIVADO: <client_id>/<payment_id>/<uuid>.<ext>.
--  * No se borra ni se reemplaza: se quita con motivo y queda el registro.
--  * Lo sube quien registra pagos; lo ve quien ve cuentas por pagar.
-- ============================================================
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.vendor_payment_receipts (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  payment_id uuid not null,
  path text not null unique,
  file_name text not null default '' check (length(file_name) <= 200),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  removed_at timestamptz, removed_reason text not null default '',
  foreign key (payment_id, client_id) references public.vendor_payments(id, client_id) on delete restrict
);
create index if not exists idx_vendor_receipts_payment on public.vendor_payment_receipts (payment_id) where removed_at is null;

-- ¿La ruta <cliente>/<pago>/<archivo> es de un pago real de ese cliente?
create or replace function public.receipt_path_ok(p_path text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select p_path ~ '^[A-Za-z0-9_-]+/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'
  and exists (select 1 from public.vendor_payments p where p.client_id = split_part(p_path,'/',1) and p.id::text = split_part(p_path,'/',2) and p.voided_at is null) $$;

create or replace function public.add_payment_receipt(p_payment_id uuid, p_path text, p_file_name text, p_mime text)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.vendor_payments%rowtype; v uuid;
begin
  select * into p from public.vendor_payments where id = p_payment_id for update;
  if not found or not public.can_manage_payables(p.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if p.voided_at is not null then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
  if p_path is null or p_path not like p.client_id || '/' || p.id || '/%' or not public.receipt_path_ok(p_path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes' and o.name = p_path) then
    raise exception 'RECEIPT_FILE' using errcode = '22023';
  end if;
  if (select count(*) from public.vendor_payment_receipts r where r.payment_id = p.id and r.removed_at is null) >= 5 then
    raise exception 'RECEIPT_LIMIT' using errcode = '22023';
  end if;
  insert into public.vendor_payment_receipts (client_id, payment_id, path, file_name, mime, created_by, created_by_name)
  values (p.client_id, p.id, p_path, left(btrim(coalesce(p_file_name,'')),200), p_mime, auth.uid(), public.current_profile_name())
  returning id into v;
  return v;
end;
$$;

create or replace function public.remove_payment_receipt(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.vendor_payment_receipts%rowtype;
begin
  select * into r from public.vendor_payment_receipts where id = p_id for update;
  if not found or not public.can_manage_payables(r.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if r.removed_at is not null then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'PAYABLE_REASON' using errcode = '22023'; end if;
  update public.vendor_payment_receipts set removed_at = now(),
    removed_reason = left(btrim(p_reason),400) || ' — ' || public.current_profile_name() where id = p_id;
end;
$$;

-- RLS -------------------------------------------------------------------------
alter table public.vendor_payment_receipts enable row level security;
revoke all on public.vendor_payment_receipts from anon, authenticated;
grant all on public.vendor_payment_receipts to service_role;
grant select on public.vendor_payment_receipts to authenticated;
drop policy if exists vendor_payment_receipts_select on public.vendor_payment_receipts;
create policy vendor_payment_receipts_select on public.vendor_payment_receipts for select to authenticated using (public.can_view_payables(client_id));

-- Archivos: subir y leer. Sin update ni delete para usuarios.
drop policy if exists comprobantes_insert on storage.objects;
create policy comprobantes_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and public.can_manage_payables(split_part(name,'/',1)) and public.receipt_path_ok(name));
drop policy if exists comprobantes_select on storage.objects;
create policy comprobantes_select on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and public.can_view_payables(split_part(name,'/',1)));

revoke all on function public.receipt_path_ok(text), public.add_payment_receipt(uuid, text, text, text), public.remove_payment_receipt(uuid, text) from public, anon;
grant execute on function public.receipt_path_ok(text), public.add_payment_receipt(uuid, text, text, text), public.remove_payment_receipt(uuid, text) to authenticated;
commit;
