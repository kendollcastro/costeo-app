import { round2 } from '../../utils/currency';
import type { CardBatch } from '../../types';

export type CardCurrency = CardBatch['currency'];
/** Un renglón del formulario: el monto puede estar todavía vacío. */
export interface LotRow { currency: CardCurrency; batch: string; amount: number | null }

export const MAX_LOTS = 6;

/** Renglones para editar: los lotes guardados o, en cierres viejos, el total sin lote. Siempre hay uno por moneda. */
export const lotRows = (batches: readonly CardBatch[], cardCrc: number | null, cardUsd: number | null): LotRow[] =>
    (['crc', 'usd'] as const).flatMap((currency): LotRow[] => {
        const own = batches.filter(item => item.currency === currency);
        return own.length > 0 ? own.map(item => ({ ...item })) : [{ currency, batch: '', amount: currency === 'crc' ? cardCrc : cardUsd }];
    });

/** Total de una moneda; null si no se ha anotado ningún monto. */
export const lotTotal = (rows: readonly LotRow[], currency: CardCurrency): number | null => {
    const own = rows.filter(row => row.currency === currency && row.amount !== null);
    return own.length === 0 ? null : round2(own.reduce((sum, row) => sum + (row.amount ?? 0), 0));
};

/** Lo que se guarda: un renglón en cero y sin lote no dice nada. */
export const lotsToSave = (rows: readonly LotRow[]): CardBatch[] =>
    rows.filter(row => row.amount !== null && (row.amount > 0 || row.batch.trim() !== ''))
        .map(row => ({ currency: row.currency, batch: row.batch.trim(), amount: row.amount ?? 0 }));

const normal = (batch: string): string => batch.trim().replace(/^0+(?=\d)/, '');

const daysApart = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Otro día que ya tiene ese lote. Con el mismo monto casi siempre es el mismo papel anotado dos veces.
 * Con otro monto y a pocos días, el datáfono no cerró y el lote siguió acumulando (los números se reinician, por eso el límite).
 */
export const repeatedLot = (
    row: LotRow,
    day: string,
    others: readonly { day: string; batches: readonly CardBatch[] }[]
): { day: string; sameAmount: boolean } | null => {
    if (!normal(row.batch) || !row.amount) return null;
    const matches = others.filter(other => other.day !== day).flatMap(other => other.batches
        .filter(item => item.currency === row.currency && normal(item.batch) === normal(row.batch))
        .map(item => ({ day: other.day, sameAmount: Math.abs(item.amount - (row.amount ?? 0)) < 0.01 })));
    return matches.find(item => item.sameAmount) ?? matches.find(item => daysApart(item.day, day) <= 3) ?? null;
};
