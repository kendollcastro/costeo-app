-- ============================================================
-- SiwaFood — 004: endurecer lectura de marcas de reloj por área
--
-- kitchen_lead solo ve marcas de colaboradores de Cocina de su cliente;
-- floor_lead solo ve marcas de colaboradores de Salón de su cliente.
-- owner, manager y consultant ven todas las marcas de su alcance;
-- cada colaborador ve sus propias marcas (employee_id = current_employee_id).
-- accountant no ve marcas de reloj.
--
-- Depende de 003_personal_horarios.sql. Idempotente.
-- ============================================================

drop policy if exists clock_marks_select on public.clock_marks;
create policy clock_marks_select on public.clock_marks
  for select using (
    public.is_consultant()
    or (
      client_id = public.current_client_id()
      and (
        public.has_role(array['owner','manager'])
        or employee_id = public.current_employee_id()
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
