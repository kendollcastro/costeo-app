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
    /** Días de antigüedad para vacaciones y, si no hay fechas, preaviso/cesantía. */
    antiguedad_dias?: number;
    vacaciones_dias?: number;
    /** Si no se indica, se usa el rebajo de comida de la ficha con el monto de config. */
    comida?: number;
    otras_deducciones?: number;
    otros_ingresos?: number;
    /** Monto manual de cesantía cuando la antigüedad es de 1 año o más. */
    cesantia_manual?: number;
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

const parseParts = (value: string): { year: number; month: number; day: number } => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return { year: year || 0, month: month || 1, day: day || 1 };
};

const parseDay = (value: string): number => {
    const { year, month, day } = parseParts(value);
    return Date.UTC(year, month - 1, day);
};

const daysInMonth = (year: number, month: number): number =>
    new Date(Date.UTC(year, month, 0)).getUTCDate();

export const daysBetweenInclusive = (from: string, to: string): number => {
    const diff = parseDay(to) - parseDay(from);
    if (!Number.isFinite(diff) || diff < 0) return 0;
    return Math.floor(diff / 86400000) + 1;
};

/**
 * Meses calendario completos entre dos fechas (YYYY-MM-DD).
 * Si el día de aniversario no existe en el mes de salida, se usa el último
 * día de ese mes (por ejemplo, ingreso 31/01 y salida 28/02 = 1 mes).
 */
export const mesesCalendarioEntre = (from: string, to: string): number => {
    if (!from || !to) return 0;
    const start = parseParts(from);
    const end = parseParts(to);
    if (!start.year || !end.year) return 0;

    const rawMonths = (end.year - start.year) * 12 + (end.month - start.month);
    if (rawMonths <= 0) return 0;

    const anniversaryDay = Math.min(start.day, daysInMonth(end.year, end.month));
    return end.day >= anniversaryDay ? rawMonths : rawMonths - 1;
};

/**
 * Tabla de preaviso (art. 28 Código de Trabajo), en meses calendario:
 *  - 3 a 6 meses: 1 semana (7 días)
 *  - más de 6 meses hasta 1 año: 2 semanas (14 días)
 *  - más de 1 año: 1 mes (30 días)
 * Menos de 3 meses o renuncia: no aplica.
 */
export const preavisoDiasPorMeses = (antiguedadMeses: number): number => {
    const months = nonNegative(antiguedadMeses);
    if (months < 3) return 0;
    if (months < 6) return 7;
    if (months < 12) return 14;
    return 30;
};

/**
 * Tabla de cesantía (art. 29 Código de Trabajo), en meses calendario:
 *  - 3 a 6 meses: 7 días
 *  - más de 6 meses hasta 1 año: 14 días
 *  - 1 año o más: no se calcula; el monto lo define la contadora.
 */
export const cesantiaDiasPorMeses = (antiguedadMeses: number): number => {
    const months = nonNegative(antiguedadMeses);
    if (months < 3) return 0;
    if (months < 6) return 7;
    if (months < 12) return 14;
    return 0;
};

/** Compatibilidad con cálculos antiguos en días ÷ 30. */
export const preavisoDias = (antiguedadDias: number): number =>
    preavisoDiasPorMeses(nonNegative(antiguedadDias) / 30);

/** Compatibilidad con cálculos antiguos en días ÷ 30; ≥ 1 año devuelve 0. */
export const cesantiaDias = (antiguedadDias: number): number =>
    cesantiaDiasPorMeses(nonNegative(antiguedadDias) / 30);

/**
 * Meses de antigüedad para los límites de preaviso y cesantía.
 * Con fecha de ingreso y fecha de salida se usan meses calendario; si falta
 * alguna, se mantiene el comportamiento anterior de días ÷ 30.
 */
export const mesesAntiguedad = (
    empleado: Pick<EmpleadoLiquidacion, 'hire_date'>,
    datos: Pick<LiquidacionInput, 'fecha_salida' | 'antiguedad_dias'>
): number => {
    if (empleado.hire_date && datos.fecha_salida) {
        return mesesCalendarioEntre(empleado.hire_date, datos.fecha_salida);
    }
    return nonNegative(datos.antiguedad_dias) / 30;
};

/** Con 1 año o más, responsabilidad patronal y motivo distinto de renuncia. */
export const requiereCesantiaManual = (
    empleado: Pick<EmpleadoLiquidacion, 'hire_date'>,
    datos: Pick<LiquidacionInput, 'fecha_salida' | 'motivo' | 'con_responsabilidad' | 'antiguedad_dias'>
): boolean => {
    if (!datos.con_responsabilidad || datos.motivo === 'renuncia') return false;
    return mesesAntiguedad(empleado, datos) >= 12;
};

/**
 * Liquidación laboral (docs/origen/02-reglas-negocio.md §7):
 *  - Siempre: salario pendiente + vacaciones proporcionales (1 día por mes
 *    trabajado = antigüedad/30 días) + aguinaldo proporcional (ingresos
 *    acumulados ÷ 12).
 *  - Solo con responsabilidad patronal, motivo distinto de renuncia y
 *    antigüedad ≥ 3 meses calendario: preaviso y cesantía.
 *  - Con 1 año o más la cesantía no se calcula automáticamente: se usa el
 *    monto manual indicado en `cesantia_manual`.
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
    const mesesParaLimites = mesesAntiguedad(empleado, {
        fecha_salida: datos.fecha_salida,
        antiguedad_dias: datos.antiguedad_dias,
    });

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
        && mesesParaLimites >= 3;
    const requiereManual = datos.con_responsabilidad
        && datos.motivo !== 'renuncia'
        && mesesParaLimites >= 12;
    const preaviso = aplica ? preavisoDiasPorMeses(mesesParaLimites) : 0;
    const cesantiaDiasAuto = aplica && !requiereManual
        ? cesantiaDiasPorMeses(mesesParaLimites)
        : 0;
    const cesantiaManual = requiereManual && datos.cesantia_manual !== undefined
        ? nonNegative(datos.cesantia_manual)
        : 0;
    const pagoPreaviso = preaviso * daily;
    const pagoCesantia = requiereManual ? cesantiaManual : cesantiaDiasAuto * daily;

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
        cesantia_dias: round2(cesantiaDiasAuto),
        cesantia: round2(pagoCesantia),
        otros_ingresos: round2(otrosIngresos),
        bruto,
        comida: round2(comida),
        otras_deducciones: round2(otrasDeducciones),
        neto,
        aplica_preaviso_cesantia: aplica,
    };
};
