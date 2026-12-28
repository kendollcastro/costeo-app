-- ============================================================
-- SiwaFood — 024: reajuste de formas de pago en el cierre
-- Ejecutar después de la 023. Idempotente.
--  * Una cuenta marcada como efectivo en Invu que en realidad se cobró con
--    tarjeta (o al revés) deja el día en rojo aunque la plata esté completa.
--  * El reajuste dice "esta cuenta se cobró con otra forma de pago". Los montos
--    salen de Invu, nunca de la pantalla. Invu no se toca: invu_* guarda lo
--    original y diff_* ya va con el reajuste.
-- ============================================================
begin;
alter table public.cash_closings add column if not exists adjustments jsonb not null default '[]'::jsonb;
alter table public.cash_closings add column if not exists adjusted_by_name text not null default '';
alter table public.cash_closings add column if not exists adjusted_at timestamptz;
alter table public.cash_closings drop constraint if exists cash_closings_adjustments_array;
alter table public.cash_closings add constraint cash_closings_adjustments_array check (jsonb_typeof(adjustments) = 'array');

-- Valida lo pedido ({order_id, from, to}) contra las cuentas del día y le pone los montos de Invu.
create or replace function public.cash_build_adjustments(p_client_id text, p_day date, p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  i jsonb; o record; v_amount numeric; v_factor numeric; v_out jsonb := '[]'; v_seen text[] := '{}'; v_key text;
  buckets constant text[] := array['cash','card_crc','card_usd','transfer'];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'CLOSING_ADJUSTMENT_INVALID' using errcode = '22023';
  end if;
  v_factor := coalesce((select usd_factor from public.cash_settings where client_id = p_client_id), 0.0023);
  for i in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(i) <> 'object' or coalesce(i->>'from','') <> all (buckets) or coalesce(i->>'to','') <> all (buckets)
       or i->>'from' = i->>'to' then
      raise exception 'CLOSING_ADJUSTMENT_INVALID' using errcode = '22023';
    end if;
    v_key := coalesce(i->>'order_id','') || '|' || (i->>'from');
    if v_key = any (v_seen) then raise exception 'CLOSING_ADJUSTMENT_INVALID' using errcode = '22023'; end if;
    v_seen := v_seen || v_key;
    select x.order_id, x.invoice, x.table_name, x.payments into o from public.invu_orders x
      where x.client_id = p_client_id and x.day = p_day and x.kind = 'closed' and x.order_id = i->>'order_id';
    if not found then raise exception 'CLOSING_ADJUSTMENT_STALE' using errcode = '22023'; end if;
    select round(coalesce(sum((q->>'amount')::numeric), 0), 2) into v_amount
      from jsonb_array_elements(coalesce(o.payments, '[]'::jsonb)) q
      where public.cash_bucket(q->>'name') = i->>'from';
    if v_amount <= 0 then raise exception 'CLOSING_ADJUSTMENT_STALE' using errcode = '22023'; end if;
    v_out := v_out || jsonb_build_object('order_id', o.order_id, 'from', i->>'from', 'to', i->>'to', 'amount', v_amount,
      'amount_usd', round(v_amount * v_factor, 2), 'table_name', o.table_name, 'invoice', o.invoice);
  end loop;
  return v_out;
end;
$$;

-- Totales de Invu con los reajustes aplicados.
create or replace function public.cash_adjusted_totals(p_client_id text, p_day date, p_adj jsonb)
returns table (cash numeric, card_crc numeric, card_usd numeric, transfers numeric)
language sql stable security definer set search_path = public, pg_temp
as $$
  with m as (
    select b.bucket, sum(case when a->>'to' = b.bucket then 1 else -1 end
             * (case when b.bucket = 'card_usd' then a->>'amount_usd' else a->>'amount' end)::numeric) as delta
    from jsonb_array_elements(p_adj) a
    cross join lateral (values (a->>'from'), (a->>'to')) b(bucket)
    group by b.bucket)
  select v.cash + coalesce((select delta from m where bucket = 'cash'), 0),
         v.card_crc + coalesce((select delta from m where bucket = 'card_crc'), 0),
         v.card_usd + coalesce((select delta from m where bucket = 'card_usd'), 0),
         v.transfers + coalesce((select delta from m where bucket = 'transfer'), 0)
  from public.cash_invu_totals(p_client_id, p_day) v;
$$;

create or replace function public.set_cash_closing_adjustments(p_id uuid, p_items jsonb)
returns public.cash_closings language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.cash_closings%rowtype; v_items jsonb;
begin
  select * into c from public.cash_closings where id = p_id for update;
  if not found or not public.can_manage_closings(c.client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  if c.status <> 'borrador' then raise exception 'CLOSING_CONFIRMED' using errcode = '22023'; end if;
  v_items := public.cash_build_adjustments(c.client_id, c.day, p_items);
  update public.cash_closings set adjustments = v_items, updated_at = now(),
      adjusted_by_name = case when v_items = '[]'::jsonb then '' else public.current_profile_name() end,
      adjusted_at = case when v_items = '[]'::jsonb then null else now() end
    where id = c.id returning * into c;
  return c;
end;
$$;

-- Igual que en la 016; al confirmar compara contra Invu ya reajustado.
create or replace function public.save_cash_closing(
  p_client_id text, p_day date, p_closed_by_name text, p_cash_counted numeric, p_includes_float boolean,
  p_withdrawals numeric, p_withdrawals_note text, p_card_crc numeric, p_card_usd numeric,
  p_transfers numeric, p_notes text, p_confirm boolean default false, p_explanation text default '',
  p_opening_float numeric default null, p_cash_usd numeric default 0, p_usd_rate numeric default null)
returns public.cash_closings language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  c public.cash_closings%rowtype;
  s record; v record; w record; v_float numeric; v_rate numeric; v_tol numeric; v_tol_usd numeric;
begin
  if not public.can_manage_closings(p_client_id) then
    raise exception 'CLOSING_FORBIDDEN' using errcode = '42501';
  end if;
  if p_day is null or p_day > public.client_today(p_client_id) then
    raise exception 'CLOSING_DAY_RANGE' using errcode = '22023';
  end if;
  if p_cash_counted is null or p_card_crc is null or p_card_usd is null or p_includes_float is null then
    raise exception 'CLOSING_MISSING_AMOUNT' using errcode = '22023';
  end if;
  if least(p_cash_counted, p_card_crc, p_card_usd, coalesce(p_withdrawals,0), coalesce(p_transfers,0),
        coalesce(p_opening_float,0), coalesce(p_cash_usd,0), coalesce(p_usd_rate,0)) < 0
     or greatest(p_cash_counted, p_card_crc, p_card_usd, coalesce(p_withdrawals,0), coalesce(p_transfers,0),
        coalesce(p_opening_float,0), coalesce(p_cash_usd,0), coalesce(p_usd_rate,0)) >= 1e11 then
    raise exception 'CLOSING_INVALID_AMOUNT' using errcode = '22023';
  end if;
  if coalesce(p_withdrawals, 0) > 0 and btrim(coalesce(p_withdrawals_note, '')) = '' then
    raise exception 'CLOSING_WITHDRAWAL_NOTE' using errcode = '22023';
  end if;

  select opening_float, tolerance_crc, tolerance_usd, cash_usd_rate into s from public.cash_settings where client_id = p_client_id;
  v_float := case when p_includes_float then coalesce(p_opening_float, s.opening_float, 0) else 0 end;
  v_rate := coalesce(p_usd_rate, s.cash_usd_rate, 0);
  if coalesce(p_cash_usd, 0) > 0 and v_rate <= 0 then
    raise exception 'CLOSING_USD_RATE' using errcode = '22023';
  end if;
  v_tol := coalesce(s.tolerance_crc, 2000);
  v_tol_usd := coalesce(s.tolerance_usd, 5);

  insert into public.cash_closings as t (client_id, day, closed_by_name, cash_counted, includes_float, opening_float,
      withdrawals, withdrawals_note, card_crc, card_usd, transfers, notes, explanation, created_by, created_by_name,
      cash_usd, cash_usd_rate)
  values (p_client_id, p_day, left(btrim(coalesce(p_closed_by_name,'')),120), p_cash_counted, p_includes_float, v_float,
      coalesce(p_withdrawals,0), left(btrim(coalesce(p_withdrawals_note,'')),500), p_card_crc, p_card_usd, p_transfers,
      left(btrim(coalesce(p_notes,'')),1000), left(btrim(coalesce(p_explanation,'')),1000),
      auth.uid(), public.current_profile_name(), coalesce(p_cash_usd,0), v_rate)
  on conflict (client_id, day) do update set
      closed_by_name = excluded.closed_by_name, cash_counted = excluded.cash_counted,
      includes_float = excluded.includes_float, opening_float = excluded.opening_float,
      withdrawals = excluded.withdrawals, withdrawals_note = excluded.withdrawals_note,
      card_crc = excluded.card_crc, card_usd = excluded.card_usd, transfers = excluded.transfers,
      notes = excluded.notes, explanation = excluded.explanation, cash_usd = excluded.cash_usd,
      cash_usd_rate = excluded.cash_usd_rate, updated_at = now()
    where t.status = 'borrador'
  returning * into c;
  if not found then
    raise exception 'CLOSING_CONFIRMED' using errcode = '22023';
  end if;
  if not coalesce(p_confirm, false) then return c; end if;

  if not public.cash_day_synced(p_client_id, p_day) then
    raise exception 'CLOSING_SYNC_NEEDED' using errcode = '22023';
  end if;
  select * into v from public.cash_invu_totals(p_client_id, p_day);
  -- Se vuelve a leer Invu: si allá ya corrigieron la cuenta, el reajuste sobra.
  c.adjustments := public.cash_build_adjustments(p_client_id, p_day, c.adjustments);
  select * into w from public.cash_adjusted_totals(p_client_id, p_day, c.adjustments);
  c.diff_cash := c.cash_counted + round(c.cash_usd * c.cash_usd_rate, 2) - c.opening_float + c.withdrawals - w.cash;
  c.diff_card_crc := c.card_crc - w.card_crc;
  c.diff_card_usd := c.card_usd - w.card_usd;
  c.diff_transfers := c.transfers - w.transfers;
  c.result := case when abs(c.diff_cash) <= v_tol and abs(c.diff_card_crc) <= v_tol
                    and abs(c.diff_card_usd) <= v_tol_usd and abs(coalesce(c.diff_transfers, 0)) <= v_tol
              then 'cuadra' else 'revisar' end;
  if c.result = 'revisar' and c.explanation = '' then
    raise exception 'CLOSING_EXPLANATION_REQUIRED' using errcode = '22023';
  end if;
  update public.cash_closings set status = 'confirmado',
      invu_cash = v.cash, invu_card_crc = v.card_crc, invu_card_usd = v.card_usd, invu_transfers = v.transfers,
      diff_cash = c.diff_cash, diff_card_crc = c.diff_card_crc, diff_card_usd = c.diff_card_usd,
      diff_transfers = c.diff_transfers, result = c.result, adjustments = c.adjustments,
      confirmed_by = auth.uid(), confirmed_by_name = public.current_profile_name(), confirmed_at = now()
    where id = c.id returning * into c;
  insert into public.cash_closing_events (client_id, closing_id, action, reason, snapshot, created_by, created_by_name)
  values (c.client_id, c.id, 'confirmado', c.explanation, to_jsonb(c), auth.uid(), c.confirmed_by_name);
  return c;
end;
$$;
revoke all on function public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text, numeric, numeric, numeric) from public, anon;
grant execute on function public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text, numeric, numeric, numeric) to authenticated;
revoke all on function public.cash_build_adjustments(text, date, jsonb), public.cash_adjusted_totals(text, date, jsonb) from public, anon, authenticated;
revoke all on function public.set_cash_closing_adjustments(uuid, jsonb) from public, anon;
grant execute on function public.set_cash_closing_adjustments(uuid, jsonb) to authenticated;
commit;
