-- ============================================================
-- SiwaFood — 005: acotar ramas "propias" de horarios y reloj a staff
--
-- La rama de "mi horario publicado" en can_view_schedule y la de
-- "mis marcas" en clock_marks deben aplicar al rol staff (colaborador
-- vinculado a su ficha). Así kitchen_lead/floor_lead no ganan acceso
-- fuera de su área por estar vinculados a una ficha, y accountant no
-- ve horarios ni marcas.
--
-- Depende de 004_endurecer_reloj_por_area.sql. Idempotente.
-- ============================================================

create or replace function public.can_view_schedule(p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.schedules s
    where s.id = p_schedule_id
      and (
        public.is_consultant()
        or (
          s.client_id = public.current_client_id()
          and (
            public.has_role(array['owner','manager'])
            or (public.has_role(array['kitchen_lead']) and s.area = 'Cocina')
            or (public.has_role(array['floor_lead']) and s.area = 'Salón')
            or (
              public.has_role(array['staff'])
              and s.status = 'published'
              and exists (
                select 1
                from public.schedule_entries e
                where e.schedule_id = s.id
                  and e.employee_id = public.current_employee_id()
              )
            )
          )
        )
      )
  );
$$;

drop policy if exists clock_marks_select on public.clock_marks;
create policy clock_marks_select on public.clock_marks
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager'])
        or (
          public.has_role(array['staff'])
          and employee_id = public.current_employee_id()
        )
        or exists (
          select 1
          from public.employees e
          where e.id = clock_marks.employee_id
            and e.client_id = public.current_client_id()
            and (
              (public.has_role(array['kitchen_lead']) and e.area = 'Cocina')
              or (public.has_role(array['floor_lead']) and e.area = 'Salón')
            )
        )
      )
    )
  );
