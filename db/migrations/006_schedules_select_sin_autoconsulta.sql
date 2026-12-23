-- ============================================================
-- SiwaFood — 006: política SELECT de schedules sin auto-consulta
--
-- `can_view_schedule(id)` consulta public.schedules; usarla como
-- política SELECT de la propia tabla hacía fallar INSERT/UPDATE ...
-- RETURNING (el patrón .insert(...).select() de Supabase): la fila
-- nueva todavía no es visible para la subconsulta dentro del mismo
-- comando y Postgres reporta 42501 "new row violates row-level
-- security policy".
--
-- La política SELECT de schedules se evalúa ahora con las columnas de
-- la fila. Para staff, la comprobación de "tiene entrada propia" usa un
-- helper security definer que evita recursión con schedule_entries.
-- schedule_entries_select usa can_view_schedule(id) para leads y staff.
--
-- Depende de 005_acotar_ramas_propias.sql. Idempotente.
-- ============================================================

create or replace function public.employee_has_schedule_entry(
  p_schedule_id uuid,
  p_employee_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.schedule_entries e
    where e.schedule_id = p_schedule_id
      and e.employee_id = p_employee_id
  );
$$;

revoke all on function public.employee_has_schedule_entry(uuid, uuid) from anon, authenticated;
grant execute on function public.employee_has_schedule_entry(uuid, uuid) to authenticated;

drop policy if exists schedules_select on public.schedules;
create policy schedules_select on public.schedules
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager'])
        or (public.has_role(array['kitchen_lead']) and area = 'Cocina')
        or (public.has_role(array['floor_lead']) and area = 'Salón')
        or (
          public.has_role(array['staff'])
          and status = 'published'
          and public.employee_has_schedule_entry(id, public.current_employee_id())
        )
      )
    )
  );

drop policy if exists schedule_entries_select on public.schedule_entries;
create policy schedule_entries_select on public.schedule_entries
  for select using (
    public.is_consultant()
    or (
      public.has_role(array['owner','manager','kitchen_lead','floor_lead'])
      and public.can_view_schedule(schedule_id)
    )
    or (
      public.has_role(array['staff'])
      and employee_id = public.current_employee_id()
      and public.can_view_schedule(schedule_id)
    )
  );
