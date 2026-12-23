import { round2 } from '../../utils/currency';

export interface EmpleadoLiquidacion {
    pay_type?: string;
    meal_deduction?: boolean;
    hire_date?: string | null;
}

export interface SalarioLiquidacion {
    monthly_salary: number;
    ccss_reported_monthly?: number;
}

export type SettlementReason =
    | 'renuncia'
    | 'despido'
    | 'mutuo_acuerdo'
    | 'periodo_prueba'
    | 'otro';

export interface LiquidacionInput {
    fecha_salida: string;
    motivo: SettlementReason;
    con_responsabilidad: boolean;
    /** Días salariales pendientes (ej. 6 o los días 16–18). */
    dias_pendientes: number;
    horas_regulares?: number;
    horas_extra?: number;
    feriados_trabajados?: number;
    /** Bruto acumulado en la ventana del aguinaldo; se divide entre 12. */
    ingresos_aguinaldo: number;
    /** Días de antigüedad para vacaciones y preaviso/cesantía. Si no se da, se calcula con hire_date. */
    antiguedad_dias?: number;
    vacaciones_dias?: number;
    /** Si no se indica, se usa el rebajo de comida de la ficha con el monto de config. */
    comida?: number;
    otras_deducciones?: number;
    otros_ingresos?: number;
}

export interface LiquidacionResultado {
    salario_diario: number;
    salario_hora: number;
    antiguedad_dias: number;
    antiguedad_meses: number;
    salario_pendiente: number;
    pago_horas_regulares: number;
    pago_horas_extra: number;
    pago_feriados: number;
    vacaciones_dias: number;
    vacaciones: number;
    aguinaldo: number;
    preaviso_dias: number;
    preaviso: number;
    cesantia_dias: number;
    cesantia: number;
    otros_ingresos: number;
    bruto: number;
    comida: number;
    otras_deducciones: number;
    neto: number;
    aplica_preaviso_cesantia: boolean;
}

const nonNegative = (value: number | undefined): number => {
    const number = Number(value ?? 0);
    return Number.isFinite(number) && number > 0 ? number : 0;
};

const parseDay = (value: string): number => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return Date.UTC(year, (month || 1) - 1, day || 1);
};

export const daysBetweenInclusive = (from: string, to: string): number => {
    const diff = parseDay(to) - parseDay(from);
    if (!Number.isFinite(diff) || diff < 0) return 0;
    return Math.floor(diff / 86400000) + 1;
};

/**
 * Tabla de preaviso (art. 28 Código de Trabajo):
 *  - 3 a 6 meses: 1 semana (7 días)
 *  - más de 6 meses hasta 1 año: 2 semanas (14 días)
 *  - más de 1 año: 1 mes (30 días)
 * Menos de 3 meses o renuncia: no aplica.
 */
export const preavisoDias = (antiguedadDias: number): number => {
    const months = antiguedadDias / 30;
    if (months < 3) return 0;
    if (months < 6) return 7;
    if (months < 12) return 14;
    return 30;
};

/**
 * Tabla de cesantía (art. 29 Código de Trabajo):
 *  - 3 a 6 meses: 7 días
 *  - más de 6 meses hasta 1 año: 14 días
 *  - más de 1 año: 30 días por año y fracción proporcional mayor a 3 meses.
 */
export const cesantiaDias = (antiguedadDias: number): number => {
    const months = antiguedadDias / 30;
    if (months < 3) return 0;
    if (months < 6) return 7;
    if (months < 12) return 14;
    const years = Math.floor(months / 12);
    const remainingMonths = months - years * 12;
    const proportional = remainingMonths >= 3 ? (remainingMonths / 12) * 30 : 0;
    return years * 30 + proportional;
};

/**
 * Liquidación laboral (docs/origen/02-reglas-negocio.md §7):
 *  - Siempre: salario pendiente + vacaciones proporcionales (1 día por mes
 *    trabajado = antigüedad/30 días) + aguinaldo proporcional (ingresos
 *    acumulados ÷ 12).
 *  - Solo con responsabilidad patronal, motivo distinto de renuncia y
 *    antigüedad ≥ 3 meses: preaviso y cesantía.
 *  - Se resta comida y otras deducciones.
 */
export const calcularLiquidacion = (
    empleado: EmpleadoLiquidacion,
    salarioVigente: SalarioLiquidacion,
    datos: LiquidacionInput,
    config?: { meal_amount?: number }
): LiquidacionResultado => {
    const monthly = nonNegative(salarioVigente.monthly_salary);
    const daily = monthly / 30;
    const hourly = monthly / 240;

    const antiguedadDias = datos.antiguedad_dias !== undefined
        ? nonNegative(datos.antiguedad_dias)
        : empleado.hire_date
            ? daysBetweenInclusive(empleado.hire_date, datos.fecha_salida)
            : 0;
    const antiguedadMeses = antiguedadDias / 30;

    const diasPendientes = nonNegative(datos.dias_pendientes);
    const horasRegulares = nonNegative(datos.horas_regulares);
    const horasExtra = nonNegative(datos.horas_extra);
    const feriados = nonNegative(datos.feriados_trabajados);

    const salarioPendiente = diasPendientes * daily;
    const pagoHorasRegulares = horasRegulares * hourly;
    const pagoHorasExtra = horasExtra * hourly * 1.5;
    const pagoFeriados = feriados * daily;

    const vacacionesDias = datos.vacaciones_dias !== undefined
        ? nonNegative(datos.vacaciones_dias)
        : antiguedadDias / 30;
    const vacaciones = vacacionesDias * daily;

    const aguinaldo = nonNegative(datos.ingresos_aguinaldo) / 12;

    const aplica = datos.con_responsabilidad
        && datos.motivo !== 'renuncia'
        && antiguedadDias >= 90;
    const preaviso = aplica ? preavisoDias(antiguedadDias) : 0;
    const cesantia = aplica ? cesantiaDias(antiguedadDias) : 0;
    const pagoPreaviso = preaviso * daily;
    const pagoCesantia = cesantia * daily;

    const otrosIngresos = nonNegative(datos.otros_ingresos);

    const brutoSinRedondear =
        salarioPendiente
        + pagoHorasRegulares
        + pagoHorasExtra
        + pagoFeriados
        + vacaciones
        + aguinaldo
        + pagoPreaviso
        + pagoCesantia
        + otrosIngresos;

    const comida = datos.comida !== undefined
        ? nonNegative(datos.comida)
        : empleado.meal_deduction
            ? nonNegative(config?.meal_amount ?? 5000)
            : 0;
    const otrasDeducciones = nonNegative(datos.otras_deducciones);

    const bruto = round2(brutoSinRedondear);
    const neto = round2(bruto - comida - otrasDeducciones);

    return {
        salario_diario: round2(daily),
        salario_hora: round2(hourly),
        antiguedad_dias: antiguedadDias,
        antiguedad_meses: round2(antiguedadMeses),
        salario_pendiente: round2(salarioPendiente),
        pago_horas_regulares: round2(pagoHorasRegulares),
        pago_horas_extra: round2(pagoHorasExtra),
        pago_feriados: round2(pagoFeriados),
        vacaciones_dias: round2(vacacionesDias),
        vacaciones: round2(vacaciones),
        aguinaldo: round2(aguinaldo),
        preaviso_dias: preaviso,
        preaviso: round2(pagoPreaviso),
        cesantia_dias: round2(cesantia),
        cesantia: round2(pagoCesantia),
        otros_ingresos: round2(otrosIngresos),
        bruto,
        comida: round2(comida),
        otras_deducciones: round2(otrasDeducciones),
        neto,
        aplica_preaviso_cesantia: aplica,
    };
};
