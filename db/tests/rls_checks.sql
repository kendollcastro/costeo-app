-- ============================================================
-- SiwaFood — Chequeos manuales de RLS
-- Pegar en el SQL Editor de Supabase y ejecutar por bloques.
--
-- IMPORTANTE: el SQL Editor se conecta como `postgres`, que BYPASEA RLS.
-- Por eso cada prueba cambia al rol `authenticated` y simula el JWT del
-- usuario con `set_config('request.jwt.claims', ...)`.
--
-- Antes de correr:
--   1. Reemplazá <USER_A_UUID>   por un usuario del restaurante A.
--   2. Reemplazá <USER_B_UUID>   por un usuario del restaurante B.
--   3. Reemplazá <STAFF_UUID>    por un usuario con rol staff del restaurante A.
--   4. Reemplazá <CLIENT_A_ID>   por el clients.id del restaurante A.
--   5. Reemplazá <CLIENT_B_ID>   por el clients.id del restaurante B.
--   6. Reemplazá <CONSULTANT_UUID> por el usuario consultant.
-- ============================================================

-- ------------------------------------------------------------
-- 0. Inventario de usuarios y restaurantes
-- ------------------------------------------------------------
select p.id as user_id, p.email, p.role, p.client_id, c.name as client_name
from public.profiles p
left join public.clients c on c.id = p.client_id
order by p.role, p.email;

-- ------------------------------------------------------------
-- 1. No debe quedar ninguna política permisiva (using true / with check true)
--    Resultado esperado: 0 filas.
-- ------------------------------------------------------------
select schemaname, tablename, policyname, qual, with_check
from pg_policies
where schemaname = 'public'
  and (
    coalesce(qual, '') = 'true'
    or coalesce(with_check, '') = 'true'
    or policyname ilike 'Allow all access%'
  );

-- ------------------------------------------------------------
-- 2. Usuario del restaurante A: solo ve datos de A
-- ------------------------------------------------------------
begin;

select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<USER_A_UUID>', 'role', 'authenticated')::text,
  true
);
set local role authenticated;

select public.current_client_id() as my_client,
       public.current_role() as my_role;

-- Cada tabla debe devolver SOLO client_id = <CLIENT_A_ID>.
select 'ingredients' as table_name, client_id, count(*) as rows
from public.ingredients group by client_id
union all
select 'recipes', client_id, count(*) from public.recipes group by client_id
union all
select 'recipe_items', client_id, count(*) from public.recipe_items group by client_id
union all
select 'settings', client_id, count(*) from public.settings group by client_id
union all
select 'sales', client_id, count(*) from public.sales group by client_id
union all
select 'sale_items', client_id, count(*) from public.sale_items group by client_id
union all
select 'orders', client_id, count(*) from public.orders group by client_id
union all
select 'order_items', client_id, count(*) from public.order_items group by client_id;

-- Sondas cross-tenant: TODAS deben devolver 0 filas.
select * from public.ingredients  where client_id = '<CLIENT_B_ID>';
select * from public.recipes      where client_id = '<CLIENT_B_ID>';
select * from public.recipe_items where client_id = '<CLIENT_B_ID>';
select * from public.settings     where client_id = '<CLIENT_B_ID>';
select * from public.sales        where client_id = '<CLIENT_B_ID>';
select * from public.sale_items   where client_id = '<CLIENT_B_ID>';
select * from public.orders       where client_id = '<CLIENT_B_ID>';
select * from public.order_items  where client_id = '<CLIENT_B_ID>';

-- No debe poder insertar una fila a nombre de B (RLS WITH CHECK).
do $$
begin
  insert into public.ingredients (name, unit, price, client_id)
  values ('RLS probe cross-tenant', 'kg', 1, '<CLIENT_B_ID>');
  raise exception 'FALLO: el usuario A pudo escribir en el restaurante B';
exception
  when insufficient_privilege then
    raise notice 'OK: escritura cross-tenant bloqueada por RLS';
end $$;

rollback;

-- ------------------------------------------------------------
-- 3. Staff: no ve salarios de otras personas
-- ------------------------------------------------------------
begin;

select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<STAFF_UUID>', 'role', 'authenticated')::text,
  true
);
set local role authenticated;

select public.current_client_id() as my_client,
       public.current_role() as my_role,
       public.current_employee_id() as my_employee;

-- Solo debe aparecer, como máximo, la compensación de la propia persona.
select * from public.employee_compensation;

-- Esperado: 0 (no ve compensaciones de otros empleados).
select count(*) as other_people_salaries
from public.employee_compensation
where employee_id is distinct from public.current_employee_id();

-- Staff no puede escribir inventario (ni siquiera de su propio restaurante).
do $$
begin
  insert into public.ingredients (name, unit, price, client_id)
  values ('RLS probe staff', 'kg', 1, public.current_client_id());
  raise exception 'FALLO: staff pudo insertar en ingredients';
exception
  when insufficient_privilege then
    raise notice 'OK: staff no puede escribir ingredientes';
end $$;

-- Staff no puede ascenderse a owner.
do $$
begin
  update public.profiles set role = 'owner' where id = auth.uid();
  raise exception 'FALLO: staff pudo cambiar su propio rol';
exception
  when raise_exception then
    raise notice 'OK: cambio de rol bloqueado (%)', sqlerrm;
end $$;

rollback;

-- ------------------------------------------------------------
-- 4. Consultant: ve todos los restaurantes
-- ------------------------------------------------------------
begin;

select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<CONSULTANT_UUID>', 'role', 'authenticated')::text,
  true
);
set local role authenticated;

select public.current_role() as my_role;

-- Debe devolver filas de más de un client_id.
select client_id, count(*) as rows
from public.ingredients
group by client_id
order by client_id;

rollback;

-- ------------------------------------------------------------
-- 5. Owner de A: no ve datos de B, pero sí administra su restaurante
-- ------------------------------------------------------------
begin;

select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<USER_A_UUID>', 'role', 'authenticated')::text,
  true
);
set local role authenticated;

-- Debe devolver 0.
select count(*) as other_client_sales
from public.sales
where client_id = '<CLIENT_B_ID>';

-- Debe poder escribir en su propio restaurante.
insert into public.ingredients (name, unit, price, client_id)
values ('RLS probe own client', 'kg', 1, '<CLIENT_A_ID>')
returning id, client_id;

rollback;

-- ------------------------------------------------------------
-- 6. Diagnóstico: políticas activas por tabla
-- ------------------------------------------------------------
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'ingredients', 'recipes', 'recipe_items', 'settings',
    'sales', 'sale_items', 'orders', 'order_items', 'clients',
    'profiles', 'employees', 'employee_compensation'
  )
order by tablename, policyname;
