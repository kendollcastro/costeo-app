import type { EmployeePayType } from '../../types';
import { round2 } from '../../utils/currency';
import type { PayrollConfigRange } from './config';

export interface EmpleadoPlanilla {
    pay_type: EmployeePayType;
    meal_deduction: boolean;
}

export interface SalarioVigente {
    monthly_salary: number;
    ccss_reported_monthly: number;
}

export interface MarcasPlanilla {
    /** Días base de la quincena. 15 en una quincena completa; menor si entró/salió a mitad. */
    dias_periodo?: number;
    dias_sin_goce?: number;
    feriados_trabajados?: number;
    /** Horas regulares trabajadas: solo se pagan en pay_type = 'hourly'. */
    horas_regulares?: number;
    /** Horas extra (se pagan a 1,5 en todos los tipos por hora/mensual). */
    horas_extra?: number;
}

export interface AjustesPlanilla {
    otros_ingresos?: number;
    cuentas_personales?: number;
    adelantos?: number;
    otras_deducciones?: number;
    /** Monto fijo por quincena para servicios profesionales. */
    monto_fijo?: number;
}

export interface LineaCalculada {
    pay_type: EmployeePayType;
    dias_periodo: number;
    dias_sin_goce: number;
    dias_pagados: number;
    salario_diario: number;
    salario_hora: number;
    pago_regular: number;
    pago_feriados: number;
    pago_horas_regulares: number;
    pago_horas_extra: number;
    otros_ingresos: number;
    bruto: number;
    ccss: number;
    comida: number;
    cuentas_personales: number;
    adelantos: number;
    otras_deducciones: number;
    total_deducciones: number;
    neto: number;
}

const nonNegative = (value: number | undefined): number => {
    const number = Number(value ?? 0);
    return Number.isFinite(number) && number > 0 ? number : 0;
};

/**
 * CCSS obrera: tasa configurable sobre el salario mensual reportado.
 * Se redondea el monto mensual a 2 decimales y la quincena es la mitad
 * redondeada a 2 decimales (ej. ₡300.000 reportados → ₡16.245,00).
 */
export const calcularCcssQuincena = (ccssReportedMonthly: number, employeeRate: number): number => {
    const reported = nonNegative(ccssReportedMonthly);
    if (reported <= 0) return 0;
    const monthly = round2(reported * employeeRate);
    return round2(monthly / 2);
};

/**
 * Cálculo puro de una línea de planilla quincenal.
 *
 * Reglas (docs/origen/02-reglas-negocio.md §4):
 *  - Salario diario = mensual ÷ 30. La quincena completa paga 15 días
 *    (los libres incluidos); el día sin goce resta un día.
 *  - Ingreso/salida a media quincena: `dias_periodo` trae solo los días que
 *    corresponden (se calcula en la UI a partir de las fechas de la ficha).
 *  - Feriado trabajado: suma un día sencillo extra.
 *  - Hora = mensual ÷ 240; hora extra = hora × 1,5.
 *  - Por horas: horas regulares × hora + horas extra × hora × 1,5.
 *  - Servicios profesionales: monto fijo por quincena, sin CCSS ni aguinaldo.
 *  - CCSS obrera: tasa × reportado mensual ÷ 2 (0 si no reportado).
 *  - Comida: monto fijo por quincena si la ficha lleva rebajo.
 *  - Neto = bruto − CCSS − comida − cuentas personales − vales − otras.
 */
export const calcularLinea = (
    empleado: EmpleadoPlanilla,
    salarioVigente: SalarioVigente,
    marcas: MarcasPlanilla,
    ajustes: AjustesPlanilla,
    config: Pick<PayrollConfigRange, 'ccss_employee_rate' | 'meal_amount'>
): LineaCalculada => {
    const monthly = nonNegative(salarioVigente.monthly_salary);
    const daily = monthly / 30;
    const hourly = monthly / 240;
    const diasPeriodo = marcas.dias_periodo === undefined ? 15 : nonNegative(marcas.dias_periodo);
    const diasSinGoce = Math.min(nonNegative(marcas.dias_sin_goce), diasPeriodo);
    const feriados = nonNegative(marcas.feriados_trabajados);
    const horasRegulares = nonNegative(marcas.horas_regulares);
    const horasExtra = nonNegative(marcas.horas_extra);
    const otros = nonNegative(ajustes.otros_ingresos);

    let pagoRegular = 0;
    let pagoFeriados = 0;
    let pagoHorasRegulares = 0;
    let pagoHorasExtra = 0;
    let brutoSinRedondear = 0;
    let ccss = 0;
    let diasPagados = 0;

    if (empleado.pay_type === 'professional') {
        pagoRegular = ajustes.monto_fijo !== undefined
            ? nonNegative(ajustes.monto_fijo)
            : monthly;
        diasPagados = diasPeriodo;
        brutoSinRedondear = pagoRegular + otros;
    } else if (empleado.pay_type === 'hourly') {
        pagoHorasRegulares = horasRegulares * hourly;
        pagoHorasExtra = horasExtra * hourly * 1.5;
        pagoFeriados = feriados * daily;
        diasPagados = diasPeriodo;
        brutoSinRedondear = pagoHorasRegulares + pagoHorasExtra + pagoFeriados + otros;
        ccss = calcularCcssQuincena(salarioVigente.ccss_reported_monthly, config.ccss_employee_rate);
    } else {
        diasPagados = Math.max(0, diasPeriodo - diasSinGoce);
        pagoRegular = diasPagados * daily;
        pagoFeriados = feriados * daily;
        pagoHorasExtra = horasExtra * hourly * 1.5;
        brutoSinRedondear = pagoRegular + pagoFeriados + pagoHorasExtra + otros;
        ccss = calcularCcssQuincena(salarioVigente.ccss_reported_monthly, config.ccss_employee_rate);
    }

    const comida = empleado.meal_deduction ? nonNegative(config.meal_amount) : 0;
    const cuentasPersonales = nonNegative(ajustes.cuentas_personales);
    const adelantos = nonNegative(ajustes.adelantos);
    const otrasDeducciones = nonNegative(ajustes.otras_deducciones);

    const bruto = round2(brutoSinRedondear);
    const totalDeducciones = round2(
        ccss + comida + cuentasPersonales + adelantos + otrasDeducciones
    );
    const neto = round2(bruto - totalDeducciones);

    return {
        pay_type: empleado.pay_type,
        dias_periodo: diasPeriodo,
        dias_sin_goce: diasSinGoce,
        dias_pagados: diasPagados,
        salario_diario: round2(daily),
        salario_hora: round2(hourly),
        pago_regular: round2(pagoRegular),
        pago_feriados: round2(pagoFeriados),
        pago_horas_regulares: round2(pagoHorasRegulares),
        pago_horas_extra: round2(pagoHorasExtra),
        otros_ingresos: round2(otros),
        bruto,
        ccss,
        comida: round2(comida),
        cuentas_personales: round2(cuentasPersonales),
        adelantos: round2(adelantos),
        otras_deducciones: round2(otrasDeducciones),
        total_deducciones: totalDeducciones,
        neto,
    };
};
