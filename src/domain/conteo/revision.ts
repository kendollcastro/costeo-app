import type { StockCountStatus } from '../../types';

/**
 * Cómo "corregir" un conteo según su estado:
 * - 'enviado': stock.review edita DIRECTO con save_count_lines (stock_count_for_edit
 *   lo permite), sin reabrir y sin pasar por review_stock_count.
 * - 'revisado': solo se puede reabrir.
 * - otros: no se corrige.
 */
export type CorrectionMode = 'edit' | 'reopen' | 'none';

export const resolveCorrectionAction = (status: StockCountStatus): CorrectionMode => {
    if (status === 'enviado') return 'edit';
    if (status === 'revisado') return 'reopen';
    return 'none';
};

export interface ReviewButtons {
    /** Corregir: cualquier conteo enviado, incluidas las propias. */
    canCorrect: boolean;
    /** Revisar: solo un conteo enviado y NUNCA el propio. */
    canReview: boolean;
    canReopen: boolean;
    canVoid: boolean;
}

/**
 * Estado de los botones de revisión. El `disabled` por "quien envió" va en
 * Revisar, no en Corregir (stock.review corrige también su propio conteo).
 */
export const reviewButtonState = (
    status: StockCountStatus,
    isOwn: boolean
): ReviewButtons => ({
    canCorrect: status === 'enviado',
    canReview: status === 'enviado' && !isOwn,
    canReopen: status === 'revisado',
    canVoid: status !== 'anulado',
});

export type CorrectionFinishBlocker = 'pending' | 'error' | 'invalid';

/**
 * "Terminar corrección": null si todo quedó guardado; si no, el motivo por el
 * que NO se cierra.
 */
export const correctionFinishBlocker = (input: {
    pendingCount: number;
    hasSaveError: boolean;
    invalidCount: number;
}): CorrectionFinishBlocker | null => {
    if (input.hasSaveError) return 'error';
    if (input.pendingCount > 0) return 'pending';
    if (input.invalidCount > 0) return 'invalid';
    return null;
};
