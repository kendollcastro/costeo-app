import { describe, expect, it } from 'vitest';
import { repartir, type RepartoAsistenciaInput } from './reparto';

const CONFIG = { salon_pct: 0.8, cocina_pct: 0.2 };

const asistencia = (
    day: string,
    empleados: { id: string; nombre: string; area: string }[],
    overrides: Record<string, Partial<Pick<RepartoAsistenciaInput, 'counts' | 'support_pct'>>> = {}
): RepartoAsistenciaInput[] =>
    empleados.map(empleado => ({
        employee_id: empleado.id,
        day,
        name: empleado.nombre,
        area: empleado.area,
        receives_service_charge: true,
        counts: true,
        support_pct: null,
        ...(overrides[empleado.id] ?? {}),
    }));

const totalesPorId = (result: ReturnType<typeof repartir>) =>
    Object.fromEntries(result.empleados.map(empleado => [empleado.employee_id, empleado.total]));

describe('reparto del 10% — casos públicos con personas y montos ficticios', () => {
    it('reparte 80/20 entre salón y cocina y la diferencia de control da 0', () => {
        // Total del día ficticio: ₡100.000.
        // Salón 80% = ₡80.000 ÷ 2 personas = ₡40.000 cada una.
        // Cocina 20% = ₡20.000 ÷ 1 persona = ₡20.000.
        // Repartido = 40.000 × 2 + 20.000 = ₡100.000; diferencia = 0.
        const filas = asistencia('2026-01-05', [
            { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
            { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
            { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
        ]);

        const result = repartir(
            [{ day: '2026-01-05', amount: 100000 }],
            filas,
            CONFIG
        );

        expect(result.total).toBe(100000);
        expect(result.repartido).toBe(100000);
        expect(result.diferencia).toBe(0);
        expect(result.sin_asignar).toBe(0);
        expect(result.dias[0]).toMatchObject({
            salon_pool: 80000,
            cocina_pool: 20000,
            apoyo_total: 0,
            salon_count: 2,
            cocina_count: 1,
        });
        expect(totalesPorId(result)).toEqual({
            'salon-a': 40000,
            'salon-b': 40000,
            'cocina-a': 20000,
        });
    });

    it('apoyo con porcentaje: sale de la parte del salón', () => {
        // Total del día ficticio: ₡100.000.
        // Apoyo 5% del total = ₡5.000 (se descuenta de salón).
        // Salón = 80% de 100.000 − 5.000 = 80.000 − 5.000 = ₡75.000 ÷ 2 = ₡37.500 c/u.
        // Cocina = 20% de 100.000 = ₡20.000 entre 1 = ₡20.000.
        // Repartido = 37.500 × 2 + 20.000 + 5.000 = ₡100.000; diferencia = 0.
        const filas = asistencia(
            '2026-01-05',
            [
                { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
                { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
                { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
                { id: 'apoyo-a', nombre: 'colaborador de apoyo', area: 'Apoyo' },
            ],
            { 'apoyo-a': { support_pct: 5 } }
        );

        const result = repartir(
            [{ day: '2026-01-05', amount: 100000 }],
            filas,
            CONFIG
        );

        expect(result.diferencia).toBe(0);
        expect(result.dias[0]).toMatchObject({
            total: 100000,
            salon_pool: 75000,
            cocina_pool: 20000,
            apoyo_total: 5000,
            sin_asignar: 0,
        });
        expect(totalesPorId(result)).toEqual({
            'salon-a': 37500,
            'salon-b': 37500,
            'cocina-a': 20000,
            'apoyo-a': 5000,
        });
    });

    it('día sin goce en el 10%: esa persona queda en 0 y el área reparte entre quienes cuentan', () => {
        // Total del día ficticio: ₡100.000.
        // Salón 80% = ₡80.000; salon-a no cuenta (sin goce), así que salon-b recibe todo: ₡80.000.
        // Cocina 20% = ₡20.000 entre 1 = ₡20.000.
        // Repartido = 0 + 80.000 + 20.000 = ₡100.000; diferencia = 0.
        const filas = asistencia(
            '2026-01-05',
            [
                { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
                { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
                { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
            ],
            { 'salon-a': { counts: false } }
        );

        const result = repartir(
            [{ day: '2026-01-05', amount: 100000 }],
            filas,
            CONFIG
        );

        const totales = totalesPorId(result);
        const sinGoce = result.empleados.find(empleado => empleado.employee_id === 'salon-a');

        expect(totales['salon-a']).toBe(0);
        expect(totales['salon-b']).toBe(80000);
        expect(totales['cocina-a']).toBe(20000);
        expect(sinGoce?.dias_sin_goce).toBe(1);
        expect(sinGoce?.dias['2026-01-05']).toBe(0);
        expect(result.repartido).toBe(100000);
        expect(result.diferencia).toBe(0);
    });
});
