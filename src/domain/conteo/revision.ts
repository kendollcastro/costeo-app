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
