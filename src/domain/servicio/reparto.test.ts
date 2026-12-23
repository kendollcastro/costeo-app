import { describe, expect, it } from 'vitest';
import {
    empleadoElegibleServicio,
    empleadoParticipaEnDia,
    repartir,
    type RepartoAsistenciaInput,
} from './reparto';

const CONFIG = { salon_pct: 0.8, cocina_pct: 0.2 };

const asistencia = (
    day: string,
    empleados: { id: string; nombre: string; area: string }[],
    overrides: Record<
        string,
        Partial<Pick<RepartoAsistenciaInput, 'counts' | 'support_pct' | 'participates'>>
    > = {}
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

    it('ingreso el viernes sin asistencia previa guardada: recibe solo de viernes a lunes', () => {
        // Semana ficticia martes 6/1 a lunes 12/1/2026, ₡100.000 por día.
        // salon-b ingresa el viernes 9/1: antes de esa fecha no participa
        // (no hay fila guardada; la UI marca participates=false y counts=true por defecto).
        // Martes a jueves: salón 80.000 a salon-a; cocina 20.000 a cocina-a.
        // Viernes a lunes: salón 80.000 ÷ 2 = 40.000 c/u; cocina 20.000 a cocina-a.
        const week = [
            '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09',
            '2026-01-10', '2026-01-11', '2026-01-12',
        ];
        const empleados = [
            { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
            { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
            { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
        ];
        const filas = week.flatMap(day =>
            asistencia(
                day,
                empleados,
                {
                    'salon-b': {
                        participates: empleadoParticipaEnDia(day, '2026-01-09', null),
                    },
                }
            )
        );

        const result = repartir(
            week.map(day => ({ day, amount: 100000 })),
            filas,
            CONFIG
        );

        expect(totalesPorId(result)).toEqual({
            'salon-a': 400000,
            'salon-b': 160000,
            'cocina-a': 140000,
        });
        expect(result.total).toBe(700000);
        expect(result.repartido).toBe(700000);
        expect(result.diferencia).toBe(0);
        for (const empleado of result.empleados) {
            expect(empleado.dias_sin_goce).toBe(0);
        }
        const nuevo = result.empleados.find(empleado => empleado.employee_id === 'salon-b');
        expect(nuevo?.dias['2026-01-08']).toBe(0);
        expect(nuevo?.dias['2026-01-09']).toBe(40000);
    });

    it('asistencia guardada fuera del rango se ignora y no suma como sin goce', () => {
        // Fila vieja de salon-b antes de su ingreso, incluso con counts=false.
        const filas: RepartoAsistenciaInput[] = [
            ...asistencia('2026-01-06', [
                { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
                { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
                { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
            ], {
                'salon-b': { participates: false, counts: false },
            }),
            ...asistencia('2026-01-09', [
                { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
                { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
                { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
            ], {
                'salon-b': { participates: true },
            }),
        ];

        const result = repartir(
            [
                { day: '2026-01-06', amount: 100000 },
                { day: '2026-01-09', amount: 100000 },
            ],
            filas,
            CONFIG
        );

        expect(totalesPorId(result)).toEqual({
            'salon-a': 120000,
            'cocina-a': 40000,
            'salon-b': 40000,
        });
        const nuevo = result.empleados.find(empleado => empleado.employee_id === 'salon-b');
        expect(nuevo?.dias_sin_goce).toBe(0);
        expect(result.diferencia).toBe(0);
    });

    it('salida a mitad de semana: participa hasta su end_date inclusive y después queda en —', () => {
        const week = [
            '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09',
            '2026-01-10', '2026-01-11', '2026-01-12',
        ];
        const empleados = [
            { id: 'salon-a', nombre: 'colaboradora de salón A', area: 'Salón' },
            { id: 'salon-b', nombre: 'colaborador de salón B', area: 'Salón' },
            { id: 'cocina-a', nombre: 'jefa de cocina', area: 'Cocina' },
        ];
        // salon-b sale el jueves 8/1: trabaja martes, miércoles y jueves.
        const filas = week.flatMap(day =>
            asistencia(day, empleados, {
                'salon-b': {
                    participates: empleadoParticipaEnDia(day, null, '2026-01-08'),
                },
            })
        );

        const result = repartir(
            week.map(day => ({ day, amount: 100000 })),
            filas,
            CONFIG
        );

        expect(empleadoParticipaEnDia('2026-01-08', null, '2026-01-08')).toBe(true);
        expect(empleadoParticipaEnDia('2026-01-09', null, '2026-01-08')).toBe(false);
        expect(totalesPorId(result)).toEqual({
            'salon-a': 440000,
            'salon-b': 120000,
            'cocina-a': 140000,
        });
        const saliente = result.empleados.find(empleado => empleado.employee_id === 'salon-b');
        expect(saliente?.dias_sin_goce).toBe(0);
        expect(result.diferencia).toBe(0);
    });

    it('roster: incluye activos e inactivos con salida dentro o después del periodo', () => {
        const start = '2026-01-06';
        const end = '2026-01-12';
        const base = { receives_service_charge: true, active: true };
        expect(empleadoElegibleServicio({ ...base, hire_date: '2026-01-09' }, start, end)).toBe(true);
        expect(empleadoElegibleServicio({ ...base, hire_date: '2026-01-13' }, start, end)).toBe(false);
        expect(empleadoElegibleServicio(
            { ...base, active: false, end_date: '2026-01-08' },
            start,
            end
        )).toBe(true);
        expect(empleadoElegibleServicio(
            { ...base, active: false, end_date: '2026-01-20' },
            start,
            end
        )).toBe(true);
        expect(empleadoElegibleServicio(
            { ...base, active: false, end_date: '2026-01-05' },
            start,
            end
        )).toBe(false);
        expect(empleadoElegibleServicio(
            { ...base, active: false },
            start,
            end
        )).toBe(false);
        expect(empleadoElegibleServicio(
            { ...base, receives_service_charge: false },
            start,
            end
        )).toBe(false);
    });
});
