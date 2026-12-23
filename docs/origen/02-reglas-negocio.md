# Reglas de negocio — Origen (Costa Rica)

Todas validadas con pagos reales de nov–dic 2026. Moneda: colones (₡). Redondeo a 2 decimales.

## 1. Personal
- Ficha: nombre, puesto, área (Cocina / Salón / Limpieza / Apoyo / Servicios profesionales), fecha de ingreso, fecha de salida, motivo de salida, salario mensual, jornada (completa / medio tiempo / por horas), recibe 10% (sí/no), lleva rebajo de comida (sí/no), salario reportado a CCSS (puede ser 0 = no reportado), activo.
- Colaboradores con historial: se guarda el **historial de salarios** con fecha de vigencia (ej. la jefa de cocina y el colaborador A ganaban otro salario en setiembre). Todo cálculo usa el salario vigente en cada fecha.
- Servicios profesionales (ej. el consultor): monto fijo por quincena, sin CCSS, sin aguinaldo, sin vacaciones; sí puede llevar rebajo de comida.

## 2. Horarios
- Semana de lunes a domingo. Por persona y día: un turno (texto, ej. "12-8", "2-10", "12-10", "10-2/6-10") o LIBRE.
- Catálogo de turnos por área, editable. Cocina: 12-8, 1-9, 2-10, 12-10, 10-2/6-10. Salón: 10, 11, 12, 2 (hora de entrada).
- kitchen_lead hace el de cocina, floor_lead el de salón. Se publica y cada staff ve el suyo. Imprimible.
- Historial: cada semana publicada queda guardada.

## 3. Marcas de reloj
- Reloj ZKTeco; se exporta `attlog.dat` (líneas: id_usuario, fecha-hora, estado…). Se sube el archivo y se cruzan las marcas con las personas por id del reloj.
- Algunos no marcan (ej. colaborador A, jefa de cocina): se confirma a mano.

## 4. Planilla (quincenal: 1–15 y 16–fin de mes)
- Salario diario = salario mensual ÷ 30. La quincena paga 15 días **con los libres incluidos**.
- Día sin goce: se resta 1 día. Ingreso o salida a media quincena: solo los días trabajados.
- Feriado trabajado (ej. 1/12, 25/12): se suma 1 día sencillo extra (queda pagado doble).
- Hora = salario mensual ÷ 240. Hora extra = hora × 1,5.
- Por horas (ej. colaborador B): horas × (salario de referencia ÷ 240), extras a 1,5.
- Medio tiempo: salario mensual pactado (ej. ₡300.000/mes).
- **Bruto** = salario de los días + feriados + horas extra + otros.
- **Rebajos:**
  - CCSS obrera: 10,83% (2026) del **salario mensual reportado a CCSS** ÷ 2 cada quincena. Si no está reportado, 0. (La tasa va en configuración, no fija en código.)
  - Comida: ₡5.000 fijos por quincena, a quien tenga "lleva rebajo de comida".
  - Cuentas personales: consumos del empleado (en Invu, forma de pago "Cuenta Personal") confirmados; al rebajarse se marcan "Rebajado <fecha>" para no cobrarse dos veces.
  - Vales/adelantos.
- **Neto** = bruto − rebajos.
- CCSS patronal 26,83% del reportado mensual: es costo del restaurante, se muestra en reportes, no se rebaja.
- Flujo: borrador → revisión → **aprobada (owner)** → pagada (forma de pago por persona: efectivo/SINPE/transferencia) → boleta firmada.

## 5. 10% de servicio
- Fuente: Invu, por día. 10% del día = suma del cargo de servicio de las órdenes **Cerradas** menos las **Notas de crédito** del día (fecha de cobro).
- Reparto diario: 80% salón, 20% cocina (configurable). La parte de cada área se divide entre las personas del área que **cuentan ese día**.
- Cuentan los 7 días aunque sea su libre; solo un día **sin goce** va en 0.
- Solo recibe quien tiene "recibe 10%" (hoy: 3 colaboradores de salón y 2 de cocina).
- Apoyo (ej. colaborador de apoyo): porcentaje fijo configurable por día. Ej.: 4% del total del día, que sale de la parte del salón (el salón reparte el 95% de su parte).
- Periodo martes a lunes; se paga el martes siguiente. Al pagar: queda registrado por persona con forma de pago y firma.
- Diferencia de control: total del periodo − repartido debe ser 0 (si no, falta asistencia o un área quedó sin nadie ese día).

## 6. Aguinaldo
- Suma de todo lo ganado (bruto: salario, feriados, extras) del 1/12 del año anterior al 30/11, ÷ 12. Sin rebajos (solo pensión alimentaria por ley).
- Se paga a más tardar el 20/12. El 10% no entra en la base (confirmado: lo paga el cliente, Ley 9116).
- Quien sale antes recibe el proporcional en su liquidación.

## 7. Liquidación
- Siempre: salario pendiente + vacaciones proporcionales no disfrutadas (1 día por mes trabajado, al salario diario) + aguinaldo proporcional.
- Con responsabilidad patronal y antigüedad ≥ 3 meses: + preaviso y cesantía (tablas del Código de Trabajo). Renuncia o < 3 meses: no.
- Genera carta de despido (sin montos) y boleta de liquidación aparte.

## 8. Cierres de caja (diario)
- Comparar Invu vs reportado: efectivo, tarjeta ₡, tarjeta $, total.
- Invu: solo órdenes Cerradas, día = fecha de cobro, efectivo = pagos − vuelto, propinas suman en su forma de pago, tarjeta $ = monto × tipo de cambio.
- Reportado: efectivo = contado − fondo fijo + retiros; tarjetas = cierre de lote del datáfono.
- Tolerancia ₡2.000 / $5. Resultado: Cuadra / Revisar / Falta cierre / Sin ventas. Fotos del sobre y reportes.
- "Pago Gerencia" en Invu = consumo autorizado, no entra a caja.

## 9. Inventario y compras
- Ingredientes con unidad, costo, merma; conteos físicos; órdenes de compra desde facturas electrónicas XML (Hacienda CR).
- Precio unitario con IVA = MontoTotalLinea ÷ cantidad convertida. Limpieza, desechables y servicios = gasto (no inventario).
- Nunca inventar códigos de producto; las compras atrasadas se reciben antes del conteo.
- Sincronización con Invu (ingredientes, OC, conteos, ajustes) vía API, siempre con confirmación humana antes de escribir.

## 10. Cuentas por pagar, comisiones, facturación
- CxP: facturas de proveedores, vencimiento, estado, pagos, datos bancarios del proveedor (solo owner/consultant).
- Comisiones de tour operadores: por referido, sobre ventas de la mesa; registrar y pagar.
- Facturación electrónica: proveedor facture.cr (AG Tech ya no). El 10% va como línea "Otros Cargos" exenta.
