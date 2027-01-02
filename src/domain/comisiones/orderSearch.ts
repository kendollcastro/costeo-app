import { normalizeForSearch } from '../mermas/catalog';
import type { CommissionOrderCandidate } from '../../types';

/** "1344", "#1344" u "Orden 1344" → "1344"; cualquier otro texto → "". */
export const orderNumber = (query: string): string => /^\s*(?:(?:orden|order)\s*)?#?\s*(\d{1,9})\s*$/i.exec(query)?.[1] ?? '';

/**
 * Con un número busca la orden de Invu (también mientras se escribe) y la mesa;
 * con texto, la mesa o el mesero. La factura y la cita no entran: se parecen al
 * número de orden y confunden.
 */
export const matchesOrder = (order: Pick<CommissionOrderCandidate, 'order_id' | 'table_name' | 'waiter'>, query: string): boolean => {
    const number = orderNumber(query);
    const place = normalizeForSearch(`${order.table_name} ${order.waiter}`);
    if (number) return order.order_id.startsWith(number) || order.table_name.split(/\s+/).includes(number);
    return place.includes(normalizeForSearch(query));
};
