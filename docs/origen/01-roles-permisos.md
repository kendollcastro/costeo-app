# Roles y permisos — Origen

Principio: **quien registra no aprueba**. Cada registro guarda `created_by`; cada aprobación guarda `approved_by` y `approved_at`.

| Rol | Referencia | Puede |
|---|---|---|
| consultant | consultor | Todo en todos los restaurantes; configuración, integraciones, invitar usuarios. No aprueba pagos de Origen. |
| owner | dueña y representante legal | Todo en su restaurante. **Aprueba** planilla, reparto del 10%, liquidaciones, pagos de CxP. |
| manager | (futuro) | Igual que owner menos aprobar pagos. |
| kitchen_lead | jefa de cocina | Horarios de cocina, conteos de inventario, compras/recepción, recetas y costeo, ver asistencia de cocina. |
| floor_lead | responsable de salón | Horarios de salón, asistencia diaria del 10%, cierres de caja, cuentas personales, comisiones de tour operadores. |
| staff | Colaboradores | Ver SOLO lo suyo: horario, boletas, 10% recibido, aguinaldo, vacaciones. Nada de otros. |
| accountant | Contadora (externa) | Solo lectura: planilla, CCSS, aguinaldo, liquidaciones, facturación, CxP. |

## Datos sensibles (acceso mínimo)
- Salarios, monto reportado a CCSS, cédulas/pasaportes, IBAN: solo owner, consultant, accountant (lectura) y la propia persona (lo suyo).
- kitchen_lead y floor_lead NO ven salarios.

## Implementación
- `profiles.role` pasa a la lista de arriba; un usuario puede pertenecer a un restaurante (`client_id`). Para el futuro, tabla `memberships (user_id, client_id, role)` si alguien trabaja en varios restaurantes.
- `staff` se vincula a su ficha de empleado con `employees.user_id`.
- Todas las políticas RLS usan helpers `security definer`: `current_client_id()`, `current_role()`, `is_consultant()`, `current_employee_id()`.
