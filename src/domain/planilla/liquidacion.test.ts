import { describe, expect, it } from 'vitest';
import { translations } from '../../i18n/translations';
import {
    calcularLiquidacion,
    cesantiaDias,
    cesantiaDiasPorMeses,
    mesesCalendarioEntre,
    mesesAntiguedad,
    preavisoDias,
    preavisoDiasPorMeses,
    requiereCesantiaManual,
} from './liquidacion';

// Personas y montos ficticios redondos.
const SALARIO = { monthly_salary: 300000 }; // ₡10.000 por día.
const BASE = {
    fecha_salida: '2029-12-01',
    motivo: 'despido' as const,
    con_responsabilidad: true,
    dias_pendientes: 0,
    ingresos_aguinaldo: 0,
    vacaciones_dias: 0,
    comida: 0,
};

describe('liquidación — meses calendario', () => {
    it('cuenta meses calendario completos desde el ingreso', () => {
        expect(mesesCalendarioEntre('2029-09-01', '2029-11-30')).toBe(2);
        expect(mesesCalendarioEntre('2029-09-01', '2029-12-01')).toBe(3);
        expect(mesesCalendarioEntre('2030-01-31', '2030-02-28')).toBe(1);
        expect(mesesCalendarioEntre('2030-01-31', '2030-02-27')).toBe(0);
    });

    it('ingreso 1/9 y salida 30/11 no llega a 3 meses; salida 1/12 sí', () => {
        const noviembre = calcularLiquidacion(
            { hire_date: '2029-09-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-11-30',
            }
        );
        expect(noviembre.antiguedad_dias).toBe(91);
        expect(noviembre.antiguedad_meses).toBe(3.03);
        expect(noviembre.aplica_preaviso_cesantia).toBe(false);
        expect(noviembre.preaviso_dias).toBe(0);
        expect(noviembre.cesantia_dias).toBe(0);
        expect(noviembre.preaviso).toBe(0);
        expect(noviembre.cesantia).toBe(0);

        const diciembre = calcularLiquidacion(
            { hire_date: '2029-09-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-12-01',
            }
        );
        expect(diciembre.aplica_preaviso_cesantia).toBe(true);
        expect(diciembre.preaviso_dias).toBe(7);
        expect(diciembre.cesantia_dias).toBe(7);
        expect(diciembre.preaviso).toBe(70000);
        expect(diciembre.cesantia).toBe(70000);
    });

    it('mantiene el cálculo de vacaciones por días ÷ 30', () => {
        const result = calcularLiquidacion(
            { hire_date: '2029-09-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-12-01',
                vacaciones_dias: undefined,
            }
        );
        expect(result.vacaciones_dias).toBe(3.07); // 92 días ÷ 30.
        expect(result.vacaciones).toBe(30666.67);
    });

    it('con antiguedad_dias y sin hire_date conserva días ÷ 30', () => {
        const casiTres = calcularLiquidacion(
            {},
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2030-01-01',
                antiguedad_dias: 89,
            }
        );
        expect(casiTres.aplica_preaviso_cesantia).toBe(false);
        expect(casiTres.preaviso_dias).toBe(0);

        const tresMeses = calcularLiquidacion(
            {},
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2030-01-01',
                antiguedad_dias: 90,
            }
        );
        expect(tresMeses.aplica_preaviso_cesantia).toBe(true);
        expect(tresMeses.preaviso_dias).toBe(7);
        expect(tresMeses.cesantia_dias).toBe(7);

        expect(mesesAntiguedad({}, { fecha_salida: '2030-01-01', antiguedad_dias: 90 })).toBe(3);
    });

    it('expone las tablas por meses y los compatibles en días ÷ 30', () => {
        expect(preavisoDiasPorMeses(2)).toBe(0);
        expect(preavisoDiasPorMeses(3)).toBe(7);
        expect(preavisoDiasPorMeses(7)).toBe(14);
        expect(preavisoDiasPorMeses(12)).toBe(30);
        expect(cesantiaDiasPorMeses(3)).toBe(7);
        expect(cesantiaDiasPorMeses(7)).toBe(14);
        expect(cesantiaDiasPorMeses(12)).toBe(0);
        expect(preavisoDias(90)).toBe(7);
        expect(cesantiaDias(90)).toBe(7);
        expect(cesantiaDias(360)).toBe(0);
    });
});

describe('liquidación — cesantía manual de 1 año o más', () => {
    it('requiere cesantía manual solo con 1 año, responsabilidad y motivo distinto de renuncia', () => {
        const doceMeses = { hire_date: '2028-12-01' };
        const datos = { fecha_salida: '2029-12-01', motivo: 'despido' as const, con_responsabilidad: true };
        expect(requiereCesantiaManual(doceMeses, datos)).toBe(true);
        expect(requiereCesantiaManual(doceMeses, {
            ...datos,
            fecha_salida: '2029-11-30',
        })).toBe(false);
        expect(requiereCesantiaManual(doceMeses, { ...datos, motivo: 'renuncia' })).toBe(false);
        expect(requiereCesantiaManual(doceMeses, { ...datos, con_responsabilidad: false })).toBe(false);
        expect(requiereCesantiaManual({}, {
            fecha_salida: '2030-01-01',
            motivo: 'despido',
            con_responsabilidad: true,
            antiguedad_dias: 360,
        })).toBe(true);
    });

    it('calcula preaviso pero deja la cesantía en cero hasta ingresar el monto manual', () => {
        const result = calcularLiquidacion(
            { hire_date: '2028-12-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-12-01',
            }
        );
        expect(result.aplica_preaviso_cesantia).toBe(true);
        expect(result.preaviso_dias).toBe(30);
        expect(result.preaviso).toBe(300000);
        expect(result.cesantia_dias).toBe(0);
        expect(result.cesantia).toBe(0);
        expect(result.bruto).toBe(300000);
        expect(result.neto).toBe(300000);
    });

    it('suma el monto manual de cesantía al bruto y al neto', () => {
        const result = calcularLiquidacion(
            { hire_date: '2028-12-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-12-01',
                cesantia_manual: 250000,
            }
        );
        expect(result.preaviso_dias).toBe(30);
        expect(result.preaviso).toBe(300000);
        expect(result.cesantia_dias).toBe(0);
        expect(result.cesantia).toBe(250000);
        expect(result.bruto).toBe(550000);
        expect(result.neto).toBe(550000);
    });

    it('acepta 0 solo cuando se ingresa explícitamente y mantiene el preaviso', () => {
        const result = calcularLiquidacion(
            { hire_date: '2028-12-01' },
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2029-12-01',
                cesantia_manual: 0,
            }
        );
        expect(result.cesantia_dias).toBe(0);
        expect(result.cesantia).toBe(0);
        expect(result.preaviso_dias).toBe(30);
        expect(result.preaviso).toBe(300000);
        expect(result.bruto).toBe(300000);
        expect(result.neto).toBe(300000);
    });

    it('muestra el aviso exacto de cesantía manual', () => {
        expect(translations.es['settlements.manualSeveranceNote']).toBe(
            'Más de un año: la cesantía la calcula la contadora'
        );
        expect(translations.en['settlements.manualSeveranceNote'].length).toBeGreaterThan(0);
    });

    it('también pide monto manual cuando solo se da antiguedad_dias sin hire_date', () => {
        const result = calcularLiquidacion(
            {},
            SALARIO,
            {
                ...BASE,
                fecha_salida: '2030-01-01',
                antiguedad_dias: 360,
                cesantia_manual: 100000,
            }
        );
        expect(result.preaviso_dias).toBe(30);
        expect(result.cesantia_dias).toBe(0);
        expect(result.cesantia).toBe(100000);
        expect(result.bruto).toBe(400000);
    });
});
