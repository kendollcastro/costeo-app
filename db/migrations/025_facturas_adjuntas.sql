-- ============================================================
-- SiwaFood — 025: factura (PDF, foto o XML) guardada junto a cada cuenta por pagar
-- Ejecutar después de la 024. Idempotente, en una sola transacción.
--  * Bucket PRIVADO "facturas": <client_id>/<bill_id>/<uuid>.<ext>.
--  * Una factura visible (kind 'doc') y un XML vigentes por cuenta. Si llega otra,
--    la anterior queda guardada como reemplazada; nada se borra.
--  * La trae del correo la función pago-documento, o la sube quien registra pagos.
--  * La ve quien ve cuentas por pagar.
-- ============================================================
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas', 'facturas', false, 10485760, array['image/jpeg','image/png','application/pdf','application/xml'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.vendor_bill_documents (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  bill_id uuid not null,
  kind text not null check (kind in ('doc','xml')),
  source text not null check (source in ('correo','manual')),
  path text not null unique,
  file_name text not null default '' check (length(file_name) <= 200),
  mime text not null check (mime in ('image/jpeg','image/png','application/pdf','application/xml')),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  replaced_at timestamptz,
  check ((kind = 'xml') = (mime = 'application/xml')),
  foreign key (bill_id, client_id) references public.vendor_bills(id, client_id) on delete restrict
);
create unique index if not exists uq_bill_document_current on public.vendor_bill_documents (bill_id, kind) where replaced_at is null;

create or replace function public.bill_document_path_ok(p_path text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select p_path ~ '^[A-Za-z0-9_-]+/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|pdf)$'
  and exists (select 1 from public.vendor_bills b where b.client_id = split_part(p_path,'/',1) and b.id::text = split_part(p_path,'/',2) and b.voided_at is null) $$;

-- Sube una persona: reemplaza la factura visible anterior.
create or replace function public.add_bill_document(p_bill_id uuid, p_path text, p_file_name text, p_mime text)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.vendor_bills%rowtype; v uuid;
begin
  select * into b from public.vendor_bills where id = p_bill_id for update;
  if not found or not public.can_manage_payables(b.client_id) then raise exception 'PAYABLE_FORBIDDEN' using errcode = '42501'; end if;
  if b.voided_at is not null then raise exception 'PAYABLE_NOT_OPEN' using errcode = '22023'; end if;
  if p_path is null or p_path not like b.client_id || '/' || b.id || '/%' or not public.bill_document_path_ok(p_path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'facturas' and o.name = p_path) then
    raise exception 'RECEIPT_FILE' using errcode = '22023';
  end if;
  update public.vendor_bill_documents set replaced_at = now() where bill_id = b.id and kind = 'doc' and replaced_at is null;
  insert into public.vendor_bill_documents (client_id, bill_id, kind, source, path, file_name, mime, created_by, created_by_name)
  values (b.client_id, b.id, 'doc', 'manual', p_path, left(btrim(coalesce(p_file_name,'')),200), p_mime, auth.uid(), public.current_profile_name())
  returning id into v;
  return v;
end;
$$;

-- RLS -------------------------------------------------------------------------
alter table public.vendor_bill_documents enable row level security;
revoke all on public.vendor_bill_documents from anon, authenticated;
grant all on public.vendor_bill_documents to service_role;
grant select on public.vendor_bill_documents to authenticated;
drop policy if exists vendor_bill_documents_select on public.vendor_bill_documents;
create policy vendor_bill_documents_select on public.vendor_bill_documents for select to authenticated using (public.can_view_payables(client_id));

-- Archivos: subir y leer. Sin update ni delete para usuarios.
drop policy if exists facturas_insert on storage.objects;
create policy facturas_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'facturas' and public.can_manage_payables(split_part(name,'/',1)) and public.bill_document_path_ok(name));
drop policy if exists facturas_select on storage.objects;
create policy facturas_select on storage.objects for select to authenticated
  using (bucket_id = 'facturas' and public.can_view_payables(split_part(name,'/',1)));

revoke all on function public.bill_document_path_ok(text), public.add_bill_document(uuid, text, text, text) from public, anon;
grant execute on function public.bill_document_path_ok(text), public.add_bill_document(uuid, text, text, text) to authenticated;
commit;
