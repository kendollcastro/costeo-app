-- ============================================================
-- SiwaFood — 031: lotes del datáfono en los cierres
-- Ejecutar después de la 030. Idempotente, en una sola transacción.
--  * Cada monto de tarjeta puede llevar su número de lote, y un día puede
--    tener varios por moneda: [{"currency":"crc","batch":"123","amount":1000}].
--  * card_crc y card_usd siguen mandando: los lotes tienen que sumar eso.
--  * La versión anterior de la app sigue guardando, sin lotes.
-- ============================================================
begin;

alter table public.cash_closings add column if not exists card_batches jsonb not null default '[]'::jsonb;

create or replace function public.cash_build_batches(p_items jsonb, p_crc numeric, p_usd numeric) returns jsonb
language plpgsql immutable set search_path = public, pg_temp
as $$
declare i jsonb; v_out jsonb := '[]'::jsonb; v_amount numeric; v_crc numeric := 0; v_usd numeric := 0;
begin
  if p_items is null or p_items = '[]'::jsonb then return '[]'::jsonb; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 12 then
    raise exception 'CLOSING_BATCHES' using errcode = '22023';
  end if;
  for i in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(i) <> 'object' or coalesce(i->>'currency','') not in ('crc','usd') or jsonb_typeof(i->'amount') is distinct from 'number' then
      raise exception 'CLOSING_BATCHES' using errcode = '22023';
    end if;
    v_amount := (i->>'amount')::numeric;
    if v_amount < 0 or v_amount >= 1e11 then raise exception 'CLOSING_INVALID_AMOUNT' using errcode = '22023'; end if;
    if i->>'currency' = 'crc' then v_crc := v_crc + v_amount; else v_usd := v_usd + v_amount; end if;
    v_out := v_out || jsonb_build_object('currency', i->>'currency', 'batch', left(btrim(coalesce(i->>'batch','')),20), 'amount', round(v_amount,2));
  end loop;
  if abs(v_crc - p_crc) > 0.01 or abs(v_usd - p_usd) > 0.01 then
    raise exception 'CLOSING_BATCHES' using errcode = '22023';
  end if;
  return v_out;
end;
$$;

drop function if exists public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text, numeric, numeric, numeric);
CREATE OR REPLACE FUNCTION public.save_cash_closing(p_client_id text, p_day date, p_closed_by_name text, p_cash_counted numeric, p_includes_float boolean, p_withdrawals numeric, p_withdrawals_note text, p_card_crc numeric, p_card_usd numeric, p_transfers numeric, p_notes text, p_confirm boolean DEFAULT false, p_explanation text DEFAULT ''::text, p_opening_float numeric DEFAULT NULL::numeric, p_cash_usd numeric DEFAULT 0, p_usd_rate numeric DEFAULT NULL::numeric, p_card_batches jsonb DEFAULT NULL::jsonb)
 RETURNS cash_closings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c public.cash_closings%rowtype;
  s record; v record; w record; v_float numeric; v_rate numeric; v_tol numeric; v_tol_usd numeric; v_batches jsonb;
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

  v_batches := public.cash_build_batches(p_card_batches, p_card_crc, p_card_usd);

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
      cash_usd, cash_usd_rate, card_batches)
  values (p_client_id, p_day, left(btrim(coalesce(p_closed_by_name,'')),120), p_cash_counted, p_includes_float, v_float,
      coalesce(p_withdrawals,0), left(btrim(coalesce(p_withdrawals_note,'')),500), p_card_crc, p_card_usd, p_transfers,
      left(btrim(coalesce(p_notes,'')),1000), left(btrim(coalesce(p_explanation,'')),1000),
      auth.uid(), public.current_profile_name(), coalesce(p_cash_usd,0), v_rate, v_batches)
  on conflict (client_id, day) do update set
      closed_by_name = excluded.closed_by_name, cash_counted = excluded.cash_counted,
      includes_float = excluded.includes_float, opening_float = excluded.opening_float,
      withdrawals = excluded.withdrawals, withdrawals_note = excluded.withdrawals_note,
      card_crc = excluded.card_crc, card_usd = excluded.card_usd, transfers = excluded.transfers,
      notes = excluded.notes, explanation = excluded.explanation, cash_usd = excluded.cash_usd,
      cash_usd_rate = excluded.cash_usd_rate, card_batches = excluded.card_batches, updated_at = now()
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
$function$;

revoke all on function public.cash_build_batches(jsonb, numeric, numeric), public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text, numeric, numeric, numeric, jsonb) from public, anon;
grant execute on function public.save_cash_closing(text, date, text, numeric, boolean, numeric, text, numeric, numeric, numeric, text, boolean, text, numeric, numeric, numeric, jsonb) to authenticated;
commit;
