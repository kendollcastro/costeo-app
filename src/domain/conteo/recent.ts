import type { StockCount } from '../../types';

export interface CountMovement {
    kind: 'started' | 'submitted' | 'reviewed';
    at: string;
    name: string;
}

/** Lo último que pasó con el conteo: empezó, se envió o se revisó. */
export const lastMovement = (count: StockCount): CountMovement => {
    if (count.status === 'revisado' && count.reviewed_at) return { kind: 'reviewed', at: count.reviewed_at, name: count.reviewed_by_name };
    if (count.submitted_at) return { kind: 'submitted', at: count.submitted_at, name: count.submitted_by_name };
    return { kind: 'started', at: count.started_at, name: count.started_by_name };
};

/** Lo más reciente arriba, por hora y no solo por día. */
export const sortByMovement = (counts: readonly StockCount[]): StockCount[] =>
    [...counts].sort((a, b) => new Date(lastMovement(b).at).getTime() - new Date(lastMovement(a).at).getTime());
