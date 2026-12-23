-- ============================================================
-- SiwaFood — 002: endurecer lectura (SELECT) por rol
--
-- La migración 001 dejó las lecturas atadas solo a client_id.
-- Según docs/origen/01-roles-permisos.md, staff/floor_lead no
-- deben ver recetas, inventario ni ventas, y accountant solo
-- lectura de lo financiero. Esta migración restringe los SELECT
-- por rol manteniendo el aislamiento por client_id.
--
-- Idempotente. Ejecutar después de 001_seguridad_modulos.sql.
-- ============================================================

-- ingredients / recipes / recipe_items: solo cocina y administración
do $$
declare
  t text;
begin
  foreach t in array array['ingredients', 'recipes', 'recipe_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead'])
          )
        )
    $f$, t || '_select', t);
  end loop;
end $$;

-- settings: solo administración del restaurante
drop policy if exists "settings_select" on public.settings;
create policy "settings_select" on public.settings
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and public.has_role(array['owner','manager'])
    )
  );

-- sales / sale_items: caja, administración y contadora (solo lectura)
do $$
declare
  t text;
begin
  foreach t in array array['sales', 'sale_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','floor_lead','accountant'])
          )
        )
    $f$, t || '_select', t);
  end loop;
end $$;

-- orders / order_items: roles operativos + contadora (solo lectura)
do $$
declare
  t text;
begin
  foreach t in array array['orders', 'order_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I
        for select using (
          public.is_consultant()
          or (
            client_id = public.current_client_id()
            and public.has_role(array['owner','manager','kitchen_lead','floor_lead','staff','accountant'])
          )
        )
    $f$, t || '_select', t);
  end loop;
end $$;
