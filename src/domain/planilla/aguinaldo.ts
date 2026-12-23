import type { EmployeePayType } from '../../types';
import { round2 } from '../../utils/currency';

export interface EmpleadoAguinaldo {
    pay_type: EmployeePayType;
}

export interface LineaAguinaldoInput {
    /** Bruto ganado en la quincena (salario, feriados, horas extra, otros). */
    gross: number;
    /** Fecha final de la quincena (YYYY-MM-DD) para ubicarla en la ventana. */
    period_end?: string;
    period_start?: string;
}

export interface AguinaldoDetalleLinea {
    period_start?: string;
    period_end?: string;
    gross: number;
}

export interface AguinaldoResultado {
    bruto: number;
    aguinaldo: number;
    lineas: AguinaldoDetalleLinea[];
}

/** Ventana del aguinaldo: 1 de diciembre del año anterior al 30 de noviembre. */
export const aguinaldoWindow = (year: number): { start: string; end: string } => ({
    start: `${year - 1}-12-01`,
    end: `${year}-11-30`,
});

export const lineInAguinaldoWindow = (line: LineaAguinaldoInput, year: number): boolean => {
    const { start, end } = aguinaldoWindow(year);
    const day = (line.period_end ?? line.period_start ?? '').slice(0, 10);
    if (!day) return true;
    return day >= start && day <= end;
};

/**
 * Aguinaldo = suma de todo lo ganado (bruto: salario, feriados, extras) del
 * 1/12 del año anterior al 30/11, ÷ 12. Sin rebajos. Servicios profesionales
 * no reciben aguinaldo. El 10% de servicio no entra en la base (pendiente de
 * confirmar con la contadora).
 */
export const calcularAguinaldoDetalle = (
    empleado: EmpleadoAguinaldo,
    lineasDelPeriodo: readonly LineaAguinaldoInput[],
    year?: number
): AguinaldoResultado => {
    if (empleado.pay_type === 'professional') {
        return { bruto: 0, aguinaldo: 0, lineas: [] };
    }

    const filtered = year === undefined
        ? lineasDelPeriodo
        : lineasDelPeriodo.filter(line => lineInAguinaldoWindow(line, year));
    const brutoSinRedondear = filtered.reduce((sum, line) => sum + Number(line.gross || 0), 0);
    const bruto = round2(brutoSinRedondear);
    return {
        bruto,
        aguinaldo: round2(brutoSinRedondear / 12),
        lineas: filtered.map(line => ({
            period_start: line.period_start,
            period_end: line.period_end,
            gross: round2(Number(line.gross || 0)),
        })),
    };
};

export const calcularAguinaldo = (
    empleado: EmpleadoAguinaldo,
    lineasDelPeriodo: readonly LineaAguinaldoInput[],
    year?: number
): number => calcularAguinaldoDetalle(empleado, lineasDelPeriodo, year).aguinaldo;
