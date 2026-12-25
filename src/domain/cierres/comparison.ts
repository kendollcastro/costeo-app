import { round2 } from '../../utils/currency';

/**
 * Días anteriores a start_day sin cierre no se listan ni se cuentan
 * ("llevar cierres desde" en cash_settings). Los que sí tienen cierre
 * guardado se quedan aunque sean anteriores.
 */
export const filterDaysFromStart = <T extends { day: string; closing: unknown }>(
    days: readonly T[],
    startDay: string | null | undefined
): T[] => {
    if (!startDay) return [...days];
    return days.filter(day => day.day >= startDay || day.closing !== null && day.closing !== undefined);
};

/**
 * Comparación de un cierre contra Invu. Espejo exacto de save_cash_closing()
 * (migración 016):
 * - diff_cash = contado + redondeo(US$ × tipo de cambio, 2) − fondo (solo si el
 *   conteo lo incluye) + retiros − Invu
 * - diff_card_crc = datáfono ₡ − Invu
 * - diff_card_usd = datáfono $ − Invu (ya convertido por usd_factor en el SQL)
 * - diff_transfers = SINPE/transferencias − Invu (null si no se registró)
 * - cuadra si cada diferencia cabe en su tolerancia (transferencias con 0
 *   cuando no hay monto registrado).
 */
export interface ClosingComparisonInput {
    cashCounted: number;
    /** Billetes en dólares contados aparte (US$). */
    cashUsd: number;
    /** Tipo de cambio ₡ por US$ para esos billetes. */
    usdRate: number;
    includesFloat: boolean;
    openingFloat: number;
    withdrawals: number;
    cardCrc: number;
    cardUsd: number;
    transfers: number | null;
    invuCash: number;
    invuCardCrc: number;
    invuCardUsd: number;
    invuTransfers: number;
    toleranceCrc: number;
    toleranceUsd: number;
}

export interface ClosingComparison {
    diffCash: number;
    diffCardCrc: number;
    diffCardUsd: number;
    diffTransfers: number | null;
    result: 'cuadra' | 'revisar';
}

export const compareClosing = (input: ClosingComparisonInput): ClosingComparison => {
    const floatAmount = input.includesFloat ? (Number(input.openingFloat) || 0) : 0;
    const usdInColones = round2((Number(input.cashUsd) || 0) * (Number(input.usdRate) || 0));
    const diffCash = round2(
        (Number(input.cashCounted) || 0) + usdInColones - floatAmount
        + (Number(input.withdrawals) || 0) - (Number(input.invuCash) || 0)
    );
    const diffCardCrc = round2((Number(input.cardCrc) || 0) - (Number(input.invuCardCrc) || 0));
    const diffCardUsd = round2((Number(input.cardUsd) || 0) - (Number(input.invuCardUsd) || 0));
    const diffTransfers = input.transfers === null || input.transfers === undefined
        ? null
        : round2(Number(input.transfers) - (Number(input.invuTransfers) || 0));

    const toleranceCrc = Number(input.toleranceCrc) || 0;
    const toleranceUsd = Number(input.toleranceUsd) || 0;
    const result: ClosingComparison['result'] =
        Math.abs(diffCash) <= toleranceCrc
        && Math.abs(diffCardCrc) <= toleranceCrc
        && Math.abs(diffCardUsd) <= toleranceUsd
        && Math.abs(diffTransfers ?? 0) <= toleranceCrc
            ? 'cuadra'
            : 'revisar';

    return { diffCash, diffCardCrc, diffCardUsd, diffTransfers, result };
};

// ---------- Pista: posible cobro en el lote del otro día ----------

export type BatchMethod = 'cash' | 'cardCrc' | 'cardUsd' | 'transfers';

export interface BatchHintDay {
    day: string;
    /** ¿Tuvo ventas según Invu? (órdenes > 0 o algún monto de Invu). */
    hasSales: boolean;
    diffCash: number | null;
    diffCardCrc: number | null;
    diffCardUsd: number | null;
    diffTransfers: number | null;
}

export interface BatchShiftHint {
    /** Día anterior (el del primer lote). */
    fromDay: string;
    /** Día siguiente (donde apareció lo que faltaba). */
    toDay: string;
    method: BatchMethod;
    diffFrom: number;
    diffTo: number;
}

const METHOD_TOLERANCE: Record<BatchMethod, 'crc' | 'usd'> = {
    cash: 'crc',
    cardCrc: 'crc',
    cardUsd: 'usd',
    transfers: 'crc',
};

const methodDiff = (day: BatchHintDay, method: BatchMethod): number | null => {
    switch (method) {
        case 'cash':
            return day.diffCash;
        case 'cardCrc':
            return day.diffCardCrc;
        case 'cardUsd':
            return day.diffCardUsd;
        case 'transfers':
            return day.diffTransfers;
    }
};

/**
 * Busca pares de días consecutivos con ventas cuyas diferencias de la misma
 * forma de pago son opuestas (una sobra, la otra falta) y casi se anulan:
 * la pista clásica de "ese cobro quedó en el lote del otro día".
 * Ambas diferencias deben superar la tolerancia (si no, no hay nada que
 * explicar) y la suma debe quedar dentro de la tolerancia.
 */
export const findBatchShiftHints = (
    days: readonly BatchHintDay[],
    tolerances: { toleranceCrc: number; toleranceUsd: number }
): BatchShiftHint[] => {
    const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
    const hints: BatchShiftHint[] = [];

    for (let i = 0; i < sorted.length - 1; i += 1) {
        const from = sorted[i];
        const to = sorted[i + 1];
        if (!from.hasSales || !to.hasSales) continue;

        for (const method of Object.keys(METHOD_TOLERANCE) as BatchMethod[]) {
            const diffFrom = methodDiff(from, method);
            const diffTo = methodDiff(to, method);
            if (diffFrom === null || diffTo === null) continue;
            const tolerance = METHOD_TOLERANCE[method] === 'usd'
                ? tolerances.toleranceUsd
                : tolerances.toleranceCrc;
            const opposite = (diffFrom > 0 && diffTo < 0) || (diffFrom < 0 && diffTo > 0);
            if (!opposite) continue;
            if (Math.abs(diffFrom) <= tolerance || Math.abs(diffTo) <= tolerance) continue;
            if (Math.abs(diffFrom + diffTo) > tolerance) continue;
            hints.push({
                fromDay: from.day,
                toDay: to.day,
                method,
                diffFrom,
                diffTo,
            });
        }
    }

    return hints;
};
