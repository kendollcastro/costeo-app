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

/** Otro día que ya tiene ese lote con el mismo monto: casi siempre es el mismo papel anotado dos veces. */
export const repeatedLotDay = (
    row: LotRow,
    day: string,
    others: readonly { day: string; batches: readonly CardBatch[] }[]
): string | null => {
    if (!normal(row.batch) || !row.amount) return null;
    return others.find(other => other.day !== day && other.batches.some(item =>
        item.currency === row.currency && normal(item.batch) === normal(row.batch) && Math.abs(item.amount - (row.amount ?? 0)) < 0.01))?.day ?? null;
};
