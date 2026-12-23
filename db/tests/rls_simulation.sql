-- ============================================================
-- SiwaFood — Simulación transaccional de RLS por rol y client_id
--
-- No requiere usuarios reales: dentro de una transacción crea dos
-- clientes de prueba (test_a / test_b) con una fila en cada tabla de
-- negocio, cambia temporalmente el primer profile al rol/client_id
-- que se prueba, consulta como `authenticated` y hace ROLLBACK total.
--
-- Ejecutar en el SQL Editor de Supabase (conexión `postgres`).
-- Resultado esperado: {"ok": true, "failures": [], ...}
--
-- Seguro de re-ejecutar: no deja datos ni cambios en profiles.
-- ============================================================

create or replace function pg_temp.run_rls_simulation() returns json
language plpgsql
as $$
declare
  v_profile uuid;
  v_order_a uuid;
  v_role text;
  v_table text;
  v_ca int;
  v_cb int;
  v_exp_a int;
  v_exp_b int;
  v_ok boolean;
  v_failures text[] := array[]::text[];
  v_writes jsonb := '{}'::jsonb;
  v_roles text[] := array['owner','manager','kitchen_lead','floor_lead','staff','accountant','consultant'];
  v_tables text[] := array['ingredients','recipes','recipe_items','settings','sales','sale_items','orders','order_items'];
begin
  begin
    select id into v_profile from public.profiles order by created_at limit 1;
    if v_profile is null then
      raise exception 'No hay ningún profile para usar en la simulación';
    end if;

    -- ---------- datos de prueba ----------
    insert into public.clients (id, name, location, currency, language, pos_provider, modules, timezone)
    values
      ('test_a', 'Test A', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica'),
      ('test_b', 'Test B', 'CR', 'crc', 'es', 'none', '[]'::jsonb, 'America/Costa_Rica');

    insert into public.ingredients (name, unit, client_id) values ('ing_a','kg','test_a'), ('ing_b','kg','test_b');
    insert into public.recipes (name, client_id) values ('rec_a','test_a'), ('rec_b','test_b');
    insert into public.recipe_items (quantity, client_id) values (1,'test_a'), (1,'test_b');
    insert into public.settings (client_id) values ('test_a'), ('test_b');
    insert into public.sales (client_id) values ('test_a'), ('test_b');
    insert into public.sale_items (recipe_name, quantity, unit_price, line_net, line_tax, client_id)
      values ('x',1,1,1,0,'test_a'), ('x',1,1,1,0,'test_b');
    insert into public.orders (client_id) values ('test_a') returning id into v_order_a;
    insert into public.orders (client_id) values ('test_b');
    insert into public.order_items (order_id, client_id, name) values (v_order_a, 'test_a', 'x');
    insert into public.order_items (order_id, client_id, name) values (v_order_a, 'test_b', 'x');

    -- ---------- matriz SELECT por rol ----------
    foreach v_role in array v_roles loop
      reset role;
      perform set_config('request.jwt.claim.sub', '', true);
      update public.profiles set role = v_role, client_id = 'test_a' where id = v_profile;
      perform set_config('request.jwt.claim.sub', v_profile::text, true);
      execute 'set local role authenticated';

      foreach v_table in array v_tables loop
        execute format('select count(*) from public.%I where client_id = %L', v_table, 'test_a') into v_ca;
        execute format('select count(*) from public.%I where client_id = %L', v_table, 'test_b') into v_cb;

        if v_role = 'consultant' then
          v_exp_a := 1; v_exp_b := 1;
        else
          v_exp_b := 0;
          v_exp_a := case
            when v_table in ('ingredients','recipes','recipe_items')
              then (v_role = any(array['owner','manager','kitchen_lead']))::int
            when v_table = 'settings'
              then (v_role = any(array['owner','manager']))::int
            when v_table in ('sales','sale_items')
              then (v_role = any(array['owner','manager','floor_lead','accountant']))::int
            when v_table in ('orders','order_items')
              then (v_role = any(array['owner','manager','kitchen_lead','floor_lead','staff','accountant']))::int
            else 0
          end;
        end if;

        if v_ca <> v_exp_a or v_cb <> v_exp_b then
          v_failures := v_failures || format('select %s como %s: test_a=%s (esperado %s), test_b=%s (esperado %s)',
            v_table, v_role, v_ca, v_exp_a, v_cb, v_exp_b);
        end if;
      end loop;
    end loop;

    -- ---------- pruebas de escritura ----------
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'staff', client_id = 'test_a' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_ok := true;
    begin
      insert into public.ingredients (name, unit, client_id) values ('hack','kg','test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if v_ok then v_failures := v_failures || 'staff pudo insertar en ingredients'::text; end if;
    v_writes := v_writes || jsonb_build_object('staff_insert_ingredient_own_denied', not v_ok);

    v_ok := true;
    begin
      insert into public.orders (client_id) values ('test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if not v_ok then v_failures := v_failures || 'staff no pudo insertar en orders'::text; end if;
    v_writes := v_writes || jsonb_build_object('staff_insert_order_own_allowed', v_ok);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'owner', client_id = 'test_a' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_ok := true;
    begin
      insert into public.ingredients (name, unit, client_id) values ('cross','kg','test_b');
    exception when insufficient_privilege then v_ok := false; end;
    if v_ok then v_failures := v_failures || 'owner pudo insertar en otro cliente'::text; end if;
    v_writes := v_writes || jsonb_build_object('owner_insert_ingredient_other_denied', not v_ok);

    update public.ingredients set name = 'hacked' where client_id = 'test_b';
    get diagnostics v_ca = row_count;
    if v_ca <> 0 then v_failures := v_failures || format('owner actualizó %s filas de otro cliente', v_ca); end if;
    v_writes := v_writes || jsonb_build_object('owner_update_other_rows', v_ca);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'accountant', client_id = 'test_a' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_ok := true;
    begin
      insert into public.sales (client_id) values ('test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if v_ok then v_failures := v_failures || 'accountant pudo insertar en sales'::text; end if;
    v_writes := v_writes || jsonb_build_object('accountant_insert_sale_denied', not v_ok);

    v_ok := true;
    begin
      insert into public.orders (client_id) values ('test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if v_ok then v_failures := v_failures || 'accountant pudo insertar en orders (debe ser solo lectura)'::text; end if;
    v_writes := v_writes || jsonb_build_object('accountant_insert_order_denied', not v_ok);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'floor_lead', client_id = 'test_a' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_ok := true;
    begin
      insert into public.sales (client_id) values ('test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if not v_ok then v_failures := v_failures || 'floor_lead no pudo insertar en sales'::text; end if;
    v_writes := v_writes || jsonb_build_object('floor_lead_insert_sale_allowed', v_ok);

    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.profiles set role = 'kitchen_lead', client_id = 'test_a' where id = v_profile;
    perform set_config('request.jwt.claim.sub', v_profile::text, true);
    execute 'set local role authenticated';

    v_ok := true;
    begin
      insert into public.sales (client_id) values ('test_a');
    exception when insufficient_privilege then v_ok := false; end;
    if v_ok then v_failures := v_failures || 'kitchen_lead pudo insertar en sales'::text; end if;
    v_writes := v_writes || jsonb_build_object('kitchen_lead_insert_sale_denied', not v_ok);

    reset role;
    raise exception 'ROLLBACK_SIMULATION';
  exception when others then
    reset role;
    if sqlerrm = 'ROLLBACK_SIMULATION' then
      return json_build_object(
        'ok', cardinality(v_failures) = 0,
        'failures', to_json(v_failures),
        'writes', v_writes
      );
    end if;
    raise;
  end;
end $$;

select pg_temp.run_rls_simulation() as result;
