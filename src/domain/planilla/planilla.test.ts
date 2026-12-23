import { describe, expect, it } from 'vitest';
import { calcularLinea } from './calcularLinea';
import { calcularCcssMensual } from './ccss';

const CONFIG = {
    ccss_employee_rate: 0.1083,
    ccss_employer_rate: 0.2683,
    meal_amount: 5000,
};

describe('planilla — casos públicos con personas y montos ficticios', () => {
    it('quincena completa: paga 15 días con los libres incluidos', () => {
        // Salario mensual ficticio: ₡300.000.
        // Día = 300.000 ÷ 30 = ₡10.000.
        // Quincena completa = 15 × 10.000 = ₡150.000; sin CCSS ni comida.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: false },
            { monthly_salary: 300000, ccss_reported_monthly: 0 },
            { dias_periodo: 15 },
            {},
            CONFIG
        );

        expect(line.dias_pagados).toBe(15);
        expect(line.salario_diario).toBe(10000);
        expect(line.pago_regular).toBe(150000);
        expect(line.bruto).toBe(150000);
        expect(line.neto).toBe(150000);
    });

    it('día sin goce: descuenta un día del salario quincenal', () => {
        // 15 días base − 2 días sin goce = 13 días pagados.
        // 13 × (300.000 ÷ 30) = 13 × 10.000 = ₡130.000.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: false },
            { monthly_salary: 300000, ccss_reported_monthly: 0 },
            { dias_periodo: 15, dias_sin_goce: 2 },
            {},
            CONFIG
        );

        expect(line.dias_pagados).toBe(13);
        expect(line.pago_regular).toBe(130000);
        expect(line.bruto).toBe(130000);
        expect(line.neto).toBe(130000);
    });

    it('feriado trabajado: suma un día sencillo extra', () => {
        // Quincena completa: 15 × 10.000 = ₡150.000.
        // Feriado trabajado: 1 × 10.000 = ₡10.000 extra.
        // Bruto = 150.000 + 10.000 = ₡160.000.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: false },
            { monthly_salary: 300000, ccss_reported_monthly: 0 },
            { dias_periodo: 15, feriados_trabajados: 1 },
            {},
            CONFIG
        );

        expect(line.pago_regular).toBe(150000);
        expect(line.pago_feriados).toBe(10000);
        expect(line.bruto).toBe(160000);
    });

    it('horas extra: hora = mensual ÷ 240 y extra = hora × 1,5', () => {
        // Hora = 300.000 ÷ 240 = ₡1.250.
        // 4 horas extra = 4 × 1.250 × 1,5 = ₡7.500.
        // Bruto = quincena completa ₡150.000 + extras ₡7.500 = ₡157.500.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: false },
            { monthly_salary: 300000, ccss_reported_monthly: 0 },
            { dias_periodo: 15, horas_extra: 4 },
            {},
            CONFIG
        );

        expect(line.salario_hora).toBe(1250);
        expect(line.pago_horas_extra).toBe(7500);
        expect(line.bruto).toBe(157500);
    });

    it('CCSS obrera: 10,83% del reportado mensual, mitad por quincena', () => {
        // 300.000 × 10,83% = ₡32.490 al mes.
        // Mitad de quincena = 32.490 ÷ 2 = ₡16.245.
        // Bruto ₡150.000 − CCSS ₡16.245 = neto ₡133.755.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: false },
            { monthly_salary: 300000, ccss_reported_monthly: 300000 },
            { dias_periodo: 15 },
            {},
            CONFIG
        );

        expect(line.ccss).toBe(16245);
        expect(line.bruto).toBe(150000);
        expect(line.neto).toBe(133755);
    });

    it('rebajo de comida: monto fijo por quincena', () => {
        // Quincena completa ₡150.000 − comida ₡5.000 = neto ₡145.000.
        const line = calcularLinea(
            { pay_type: 'monthly', meal_deduction: true },
            { monthly_salary: 300000, ccss_reported_monthly: 0 },
            { dias_periodo: 15 },
            {},
            CONFIG
        );

        expect(line.comida).toBe(5000);
        expect(line.total_deducciones).toBe(5000);
        expect(line.neto).toBe(145000);
    });

    it('reporte CCSS mensual: obrero 10,83% y patronal 26,83% por persona', () => {
        // Colaborador A: 300.000 × 10,83% = ₡32.490; × 26,83% = ₡80.490.
        // Colaborador B: 200.000 × 10,83% = ₡21.660; × 26,83% = ₡53.660.
        // Totales: reportado ₡500.000; obrero ₡54.150; patronal ₡134.150.
        const resumen = calcularCcssMensual(
            [
                { employee_id: 'a', name: 'colaborador A', reported_monthly: 300000 },
                { employee_id: 'b', name: 'colaborador B', reported_monthly: 200000 },
            ],
            CONFIG
        );

        expect(resumen.lineas[0].employee_amount).toBe(32490);
        expect(resumen.lineas[0].employer_amount).toBe(80490);
        expect(resumen.lineas[1].employee_amount).toBe(21660);
        expect(resumen.lineas[1].employer_amount).toBe(53660);
        expect(resumen.total_reported).toBe(500000);
        expect(resumen.total_employee).toBe(54150);
        expect(resumen.total_employer).toBe(134150);
    });
});
