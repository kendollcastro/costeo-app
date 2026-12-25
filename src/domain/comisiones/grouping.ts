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
    key: string;
    dueDate: string;
    providerId: string;
    providerName: string;
    items: Commission[];
    total: number;
    count: number;
    /** Martes ya pasado: se muestra primero y marcado. */
    isPastDue: boolean;
}

/**
 * Agrupa las comisiones pendientes por martes de pago y proveedor, con
 * totales. Los martes anteriores (vencidos) van primero, marcados; después
 * por fecha ascendente y nombre de proveedor.
 */
export const groupPayable = (
    commissions: readonly Commission[],
    providerNameOf: (providerId: string) => string,
    todayISO: string
): PayableGroup[] => {
    const grouped = new Map<string, PayableGroup>();

    for (const commission of commissions) {
        if (commission.status !== 'pendiente') continue;
        const key = `${commission.due_date}|${commission.provider_id}`;
        const current = grouped.get(key) ?? {
            key,
            dueDate: commission.due_date,
            providerId: commission.provider_id,
            providerName: providerNameOf(commission.provider_id),
            items: [],
            total: 0,
            count: 0,
            isPastDue: commission.due_date < todayISO,
        };
        current.items.push(commission);
        current.total += Number(commission.amount) || 0;
        current.count += 1;
        grouped.set(key, current);
    }

    return [...grouped.values()]
        .map(group => ({ ...group, total: round2(group.total) }))
        .sort((a, b) =>
            Number(b.isPastDue) - Number(a.isPastDue)
            || a.dueDate.localeCompare(b.dueDate)
            || a.providerName.localeCompare(b.providerName)
        );
};
