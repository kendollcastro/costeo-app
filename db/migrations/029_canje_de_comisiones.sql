-- ============================================================
-- SiwaFood — 029: comisiones que se acumulan y se cambian por comida
-- Ejecutar después de la 028. Idempotente, en una sola transacción.
--  * El proveedor marcado "acumula" no se paga los martes: junta saldo.
--  * Cuando come, en Invu se cobra normal y se paga con "Canje Comisión". Aquí una persona
--    dice de quién es ese canje y se le rebaja del saldo.
--  * Saldo = comisiones pendientes - lo canjeado que todavía no completa una comisión.
--    Las comisiones que el canje ya cubrió quedan pagadas con forma "canje", de la más vieja a la más nueva.
-- ============================================================
begin;

alter table public.commission_providers add column if not exists accumulates boolean not null default false;
alter table public.commission_payments drop constraint if exists commission_payments_method_check;
alter table public.commission_payments add constraint commission_payments_method_check check (method in ('sinpe','transferencia','efectivo','canje'));

create table if not exists public.commission_credit_uses (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id) on delete restrict,
  provider_id uuid not null references public.commission_providers(id) on delete restrict,
  order_id text not null, day date not null,
  amount numeric(14,2) not null check (amount > 0),
  created_by uuid default auth.uid(), created_by_name text not null default '', created_at timestamptz not null default now(),
  voided_at timestamptz, void_reason text not null default ''
);
create unique index if not exists idx_credit_uses_order on public.commission_credit_uses (client_id, order_id) where voided_at is null;
create index if not exists idx_credit_uses_provider on public.commission_credit_uses (provider_id) where voided_at is null;

-- Lo pagado con canje en una orden, menos lo que devolvieron sus notas de crédito. Interna.
create or replace function public.order_credit_amount(p_client_id text, p_order_id text) returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select round(coalesce(sum((x->>'amount')::numeric), 0), 2)
  from public.invu_orders o
  join public.invu_orders m on m.client_id = o.client_id and (m.order_id = o.order_id or (m.kind = 'credit' and o.num_cita <> '' and m.original_num_cita = o.num_cita))
  cross join lateral jsonb_array_elements(m.payments) x
  where o.client_id = p_client_id and o.order_id = p_order_id and o.kind = 'closed' and lower(x->>'name') like '%canje%';
$$;

-- Lo canjeado que todavía no completa una comisión. Interna.
create or replace function public.provider_credit_carry(p_provider_id uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select sum(amount) from public.commission_credit_uses where provider_id = p_provider_id and voided_at is null), 0)
       - coalesce((select sum(amount) from public.commission_payments where provider_id = p_provider_id and method = 'canje' and voided_at is null), 0);
$$;

-- Marca pagadas las comisiones que el canje ya cubre, o devuelve las que dejó de cubrir. Interna.
create or replace function public.settle_provider_credit(p_provider_id uuid, p_day date, p_reference text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_carry numeric := public.provider_credit_carry(p_provider_id); r public.commissions%rowtype; v uuid; ids uuid[] := '{}'; v_total numeric := 0; v_day date := p_day; v_client text;
begin
  while v_carry < 0 loop
    v := null;
    select id into v from public.commission_payments where provider_id = p_provider_id and method = 'canje' and voided_at is null order by created_at desc, id limit 1;
    exit when v is null;
    update public.commissions set status = 'pendiente', payment_id = null, paid_date = null, paid_method = null, paid_reference = '', paid_by = null, paid_by_name = '' where payment_id = v;
    update public.commission_payments set voided_at = now(), void_reason = 'Canje corregido' where id = v;
    v_carry := public.provider_credit_carry(p_provider_id);
  end loop;
  for r in select * from public.commissions where provider_id = p_provider_id and status = 'pendiente' order by day, closed_time, id for update loop
    exit when r.amount > v_carry - v_total;
    ids := ids || r.id; v_total := v_total + r.amount; v_day := greatest(v_day, r.day); v_client := r.client_id;
  end loop;
  if v_total <= 0 then return; end if;
  insert into public.commission_payments (client_id, provider_id, paid_date, method, reference, amount, created_by, created_by_name)
  values (v_client, p_provider_id, v_day, 'canje', left(p_reference,120), v_total, auth.uid(), public.current_profile_name()) returning id into v;
  update public.commissions set status = 'pagada', payment_id = v, paid_date = v_day, paid_method = 'canje', paid_reference = left(p_reference,120),
    paid_by = auth.uid(), paid_by_name = public.current_profile_name() where id = any(ids);
end;
$$;

create or replace function public.set_provider_accumulates(p_provider_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform 1 from public.commission_providers where id = p_provider_id and public.can_pay_commissions(client_id) for update;
  if not found or p_on is null then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if not p_on then perform public.settle_provider_credit(p_provider_id, public.client_today((select client_id from public.commission_providers where id = p_provider_id)), 'Canje anterior'); end if;
  -- Con un canje a medias, pagarle las comisiones completas sería pagarle dos veces.
  if not p_on and public.provider_credit_carry(p_provider_id) <> 0 then raise exception 'COMMISSION_CREDIT_OPEN' using errcode = '22023'; end if;
  update public.commission_providers set accumulates = p_on where id = p_provider_id;
end;
$$;

create or replace function public.use_commission_credit(p_provider_id uuid, p_order_id text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.commission_providers%rowtype; o public.invu_orders%rowtype; v numeric;
begin
  select * into p from public.commission_providers where id = p_provider_id for update;
  if not found or not public.can_pay_commissions(p.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if not p.accumulates then raise exception 'COMMISSION_NOT_ACCUMULATING' using errcode = '22023'; end if;
  select * into o from public.invu_orders where client_id = p.client_id and order_id = p_order_id;
  v := public.order_credit_amount(p.client_id, p_order_id);
  if v <= 0 then raise exception 'COMMISSION_ORDER_NOT_FOUND' using errcode = '22023'; end if;
  begin
    insert into public.commission_credit_uses (client_id, provider_id, order_id, day, amount, created_by_name)
    values (p.client_id, p.id, p_order_id, o.day, v, public.current_profile_name());
  exception when unique_violation then raise exception 'COMMISSION_CREDIT_USED' using errcode = '22023';
  end;
  perform public.settle_provider_credit(p.id, o.day, 'Canje orden ' || coalesce(nullif(o.num_cita,''), o.order_id));
end;
$$;

create or replace function public.void_commission_credit(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare u public.commission_credit_uses%rowtype;
begin
  select * into u from public.commission_credit_uses where id = p_id for update;
  if not found or not public.can_pay_commissions(u.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  if u.voided_at is not null then return; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'COMMISSION_REASON_REQUIRED' using errcode = '22023'; end if;
  perform 1 from public.commission_providers where id = u.provider_id for update;
  update public.commission_credit_uses set voided_at = now(), void_reason = left(btrim(p_reason),300) || ' — ' || public.current_profile_name() where id = p_id;
  perform public.settle_provider_credit(u.provider_id, u.day, 'Canje corregido');
end;
$$;

create or replace function public.get_commission_credits(p_client_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.can_pay_commissions(p_client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object(
    'providers', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'balance', q.pending - public.provider_credit_carry(p.id), 'used', q.used,
        'uses', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'day', u.day, 'amount', u.amount, 'table_name', o.table_name, 'invoice', o.invoice,
            'changed', public.order_credit_amount(u.client_id, u.order_id) <> u.amount) order by u.day desc, u.created_at desc)
          from public.commission_credit_uses u left join public.invu_orders o on o.client_id = u.client_id and o.order_id = u.order_id where u.provider_id = p.id and u.voided_at is null), '[]'::jsonb)) order by p.name)
      from public.commission_providers p cross join lateral (select
          coalesce((select sum(c.amount) from public.commissions c where c.provider_id = p.id and c.status = 'pendiente'), 0) as pending,
          coalesce((select sum(u.amount) from public.commission_credit_uses u where u.provider_id = p.id and u.voided_at is null), 0) as used) q
      where p.client_id = p_client_id and p.accumulates), '[]'::jsonb),
    -- Canjes cobrados en Invu que nadie ha asignado.
    'unassigned', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.order_id, 'day', o.day, 'closed_time', o.closed_time, 'table_name', o.table_name, 'invoice', o.invoice,
        'waiter', o.waiter, 'total', o.total, 'amount', a.amount) order by o.day desc, o.closed_time desc)
      from public.invu_orders o cross join lateral (select public.order_credit_amount(o.client_id, o.order_id) as amount) a
      where o.client_id = p_client_id and o.kind = 'closed' and lower(o.payments::text) like '%canje%' and a.amount > 0
        and not exists (select 1 from public.commission_credit_uses u where u.client_id = o.client_id and u.order_id = o.order_id and u.voided_at is null)), '[]'::jsonb));
end;
$$;

-- Igual que en la 022, y además no deja pagarle con plata a quien acumula.
create or replace function public.pay_commissions(p_ids uuid[], p_date date, p_method text, p_reference text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.commissions%rowtype; v_provider uuid; v_client text; v_total numeric := 0; n integer := 0; v uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'COMMISSION_NOTHING_SELECTED' using errcode = '22023'; end if;
  for r in select * from public.commissions where id = any(p_ids) order by id for update loop
    if not public.can_pay_commissions(r.client_id) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
    if r.status <> 'pendiente' then raise exception 'COMMISSION_NOT_PENDING' using errcode = '22023'; end if;
    if v_provider is not null and v_provider <> r.provider_id then raise exception 'COMMISSION_ONE_PROVIDER' using errcode = '22023'; end if;
    v_provider := r.provider_id; v_client := r.client_id;
    if exists (select 1 from public.commission_providers p where p.id = r.provider_id and p.accumulates) then raise exception 'COMMISSION_ACCUMULATES' using errcode = '22023'; end if;
    if p_date is null or p_date > public.client_today(r.client_id) or p_date < r.day then
      raise exception 'COMMISSION_PAY_DATE' using errcode = '22023';
    end if;
    if p_method is null or p_method not in ('sinpe','transferencia','efectivo') then
      raise exception 'COMMISSION_PAY_METHOD' using errcode = '22023';
    end if;
    if abs(coalesce(public.commission_base(r.client_id, r.order_id), 0) - r.base) > 0.01 then
      raise exception 'COMMISSION_ORDER_CHANGED' using errcode = '22023';
    end if;
    v_total := v_total + r.amount; n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'COMMISSION_FORBIDDEN' using errcode = '42501'; end if;
  insert into public.commission_payments (client_id, provider_id, paid_date, method, reference, amount, created_by, created_by_name)
  values (v_client, v_provider, p_date, p_method, left(btrim(coalesce(p_reference,'')),120), v_total, auth.uid(), public.current_profile_name())
  returning id into v;
  update public.commissions set status = 'pagada', payment_id = v, paid_date = p_date, paid_method = p_method,
      paid_reference = left(btrim(coalesce(p_reference,'')),120), paid_by = auth.uid(), paid_by_name = public.current_profile_name()
    where id = any(p_ids);
  return v;
end;
$$;

alter table public.commission_credit_uses enable row level security;
revoke all on public.commission_credit_uses from anon, authenticated;
grant all on public.commission_credit_uses to service_role;
revoke all on function public.order_credit_amount(text, text), public.provider_credit_carry(uuid), public.settle_provider_credit(uuid, date, text),
  public.set_provider_accumulates(uuid, boolean), public.use_commission_credit(uuid, text), public.void_commission_credit(uuid, text), public.get_commission_credits(text),
  public.pay_commissions(uuid[], date, text, text) from public, anon, authenticated;
grant execute on function public.set_provider_accumulates(uuid, boolean), public.use_commission_credit(uuid, text), public.void_commission_credit(uuid, text),
  public.get_commission_credits(text), public.pay_commissions(uuid[], date, text, text) to authenticated;
commit;
