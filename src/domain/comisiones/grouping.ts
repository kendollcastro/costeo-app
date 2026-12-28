import type { Commission } from '../../types';
import { addDays, parseISODate } from '../personal/week';
import { round2 } from '../../utils/currency';

/**
 * Martes de pago, igual que register_commission() en la migración 012:
 * el primer martes desde el día de registro (si el registro es martes, ese día).
 */
export const nextTuesday = (fromDay: string): string => {
    const date = parseISODate(fromDay);
    const isoDow = ((date.getDay() + 6) % 7) + 1; // lunes = 1 ... domingo = 7
    const offset = (2 - isoDow + 7) % 7;
    return addDays(fromDay, offset);
};

export interface PayableGroup {
    providerId: string;
    providerName: string;
    items: Commission[];
    /** Solo lo que se puede pagar: sin las órdenes que cambiaron en Invu. */
    total: number;
    payableCount: number;
    changedCount: number;
    /** El martes más viejo que se le debe. */
    dueDate: string;
    isPastDue: boolean;
}

/**
 * Una tarjeta por proveedor, juntando semanas: se le hace un solo pago.
 * Las atrasadas van primero (la más vieja arriba) y después por nombre.
 */
export const groupPayable = (
    commissions: readonly Commission[],
    providerNameOf: (providerId: string) => string,
    todayISO: string,
    changedIds: ReadonlySet<string> = new Set()
): PayableGroup[] => {
    const grouped = new Map<string, Commission[]>();
    for (const commission of commissions) {
        if (commission.status !== 'pendiente') continue;
        grouped.set(commission.provider_id, [...(grouped.get(commission.provider_id) ?? []), commission]);
    }
    return [...grouped].map(([providerId, rows]) => {
        const items = [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.closed_time.localeCompare(b.closed_time));
        const payable = items.filter(item => !changedIds.has(item.id));
        const dueDate = items.reduce((min, item) => (item.due_date < min ? item.due_date : min), items[0].due_date);
        return {
            providerId,
            providerName: providerNameOf(providerId),
            items,
            total: round2(payable.reduce((sum, item) => sum + item.amount, 0)),
            payableCount: payable.length,
            changedCount: items.length - payable.length,
            dueDate,
            isPastDue: dueDate < todayISO,
        };
    }).sort((a, b) =>
        Number(b.isPastDue) - Number(a.isPastDue)
        || a.dueDate.localeCompare(b.dueDate)
        || a.providerName.localeCompare(b.providerName));
};
