-- Simulación de la 031 con reversa.
begin;
do $$
declare v_c text; v_owner uuid; v_lead uuid; c public.cash_closings%rowtype;
begin
  select client_id, id into v_c, v_owner from public.profiles where role = 'owner' limit 1;
  select id into v_lead from public.profiles where role = 'kitchen_lead' and client_id = v_c limit 1;
  delete from public.cash_closing_events where closing_id in (select id from public.cash_closings where client_id = v_c and day = '2026-01-05');
  delete from public.cash_closings where client_id = v_c and day = '2026-01-05';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  c := public.save_cash_closing(v_c, '2026-01-05', 'Ana', 0, false, 0, '', 1500, 20, null, '', p_card_batches =>
    '[{"currency":"crc","batch":" 000123 ","amount":1000},{"currency":"crc","batch":"000124","amount":500},{"currency":"usd","batch":"9","amount":20}]');
  if jsonb_array_length(c.card_batches) <> 3 or c.card_batches->0->>'batch' <> '000123' then raise exception 'F1'; end if;
  begin perform public.save_cash_closing(v_c, '2026-01-05', 'Ana', 0, false, 0, '', 1500, 0, null, '', p_card_batches => '[{"currency":"crc","batch":"1","amount":900}]');
    raise exception 'F2'; exception when others then if sqlerrm <> 'CLOSING_BATCHES' then raise; end if; end;
  begin perform public.save_cash_closing(v_c, '2026-01-05', 'Ana', 0, false, 0, '', 900, 0, null, '', p_card_batches => '[{"currency":"eur","batch":"1","amount":900}]');
    raise exception 'F3'; exception when others then if sqlerrm <> 'CLOSING_BATCHES' then raise; end if; end;
  -- La app anterior no manda lotes: guarda y no deja unos que ya no suman.
  c := public.save_cash_closing(v_c, '2026-01-05', 'Ana', 0, false, 0, '', 700, 0, null, '');
  if c.card_batches <> '[]'::jsonb then raise exception 'F4'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_lead, 'role', 'authenticated')::text, true);
  begin perform public.save_cash_closing(v_c, '2026-01-05', 'x', 0, false, 0, '', 0, 0, null, ''); raise exception 'F5'; exception when insufficient_privilege then null; end;
  raise notice '031 OK';
end $$;
rollback;
