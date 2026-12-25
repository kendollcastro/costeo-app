/**
 * Ventas diarias a partir de las órdenes de Invu (ordenesAllAdv).
 * Funciones puras, sin APIs de Deno. Validadas contra el resumen v2 de Invu.
 *
 * - Día y hora = cierre de la orden (hora de Costa Rica).
 * - Venta neta = total − IVA, ya con descuentos. No incluye 10% ni propinas.
 * - Las notas de crédito restan en el día en que se hicieron.
 * - Pagos = pagos − vuelto + 10% y propinas tomados con esa forma de pago.
 */
import { isRecord, orderCloseDay, round2, extractServiceAmount, type JsonRecord } from './parse.ts';

export interface SalesHour { hour: number; orders: number; net: number }
export interface SalesPayment { payment_type_id: string; name: string; orders: number; amount: number }
export interface SalesItem {
    item_id: string; name: string; category: string; subcategory: string; quantity: number; net: number;
}
export interface SalesDay {
    day: string;
    orders: number;
    guests: number;
    gross: number;
    discounts: number;
    net: number;
    tax: number;
    total: number;
    service_charge: number;
    voluntary_tips: number;
    credit_notes: number;
    credit_notes_net: number;
    hours: SalesHour[];
    payments: SalesPayment[];
    items: SalesItem[];
}

const num = (value: unknown): number => {
    const parsed = typeof value === 'string' ? Number(value.replace(/,/g, '')) : Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
};
const text = (value: unknown): string =>
    typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
/** Invu manda algunos nombres con UTF-8 leído como Latin-1 ("DÃ³lares"). Si no se puede reparar, queda igual. */
export const label = (value: unknown): string => {
    const raw = text(value);
    if (!/[\u00c2\u00c3]/.test(raw) || [...raw].some(char => char.charCodeAt(0) > 255)) return raw;
    try {
        return new TextDecoder('utf-8', { fatal: true })
            .decode(Uint8Array.from(raw, char => char.charCodeAt(0)));
    } catch {
        return raw;
    }
};
const records = (value: unknown): JsonRecord[] => (Array.isArray(value) ? value.filter(isRecord) : []);

interface Bucket extends Omit<SalesDay, 'day' | 'hours' | 'payments' | 'items'> {
    hours: Map<number, SalesHour>;
    payments: Map<string, SalesPayment>;
    items: Map<string, SalesItem>;
}

const emptyBucket = (): Bucket => ({
    orders: 0, guests: 0, gross: 0, discounts: 0, net: 0, tax: 0, total: 0,
    service_charge: 0, voluntary_tips: 0, credit_notes: 0, credit_notes_net: 0,
    hours: new Map(), payments: new Map(), items: new Map(),
});

const addPayment = (bucket: Bucket, id: string, name: string, amount: number, orders = 0): void => {
    const row = bucket.payments.get(id) ?? { payment_type_id: id, name: name || 'Sin tipo', orders: 0, amount: 0 };
    row.amount += amount;
    row.orders += orders;
    bucket.payments.set(id, row);
};

const addOrder = (bucket: Bucket, order: JsonRecord, sign: 1 | -1): void => {
    const total = num(order.total);
    const tax = num(order.tax);
    const net = total - tax;
    const gross = num(order.subtotal);
    // Invu deja órdenes cerradas en 0 (mesas divididas): no cuentan como orden.
    const counts = Math.abs(total) > 0.005;

    bucket.gross += sign * gross;
    bucket.discounts += sign * (gross - net);
    bucket.net += sign * net;
    bucket.tax += sign * tax;
    bucket.total += sign * total;

    const service = extractServiceAmount(order);
    const tips = records(order.propinas)
        .filter(tip => tip.is_donation !== true)
        .reduce((sum, tip) => sum + num(tip.monto), 0);
    bucket.service_charge += sign * service;
    bucket.voluntary_tips += sign * (tips - service);

    if (sign === 1) {
        if (counts) {
            bucket.orders += 1;
            bucket.guests += Math.max(0, Math.trunc(num(order.comensales)));
        }
    } else {
        bucket.credit_notes += 1;
        bucket.credit_notes_net += net;
    }

    const hourMatch = text(order.fecha_cierre_date).match(/[ T](\d{2}):/);
    if (hourMatch) {
        const hour = Number(hourMatch[1]);
        const row = bucket.hours.get(hour) ?? { hour, orders: 0, net: 0 };
        row.net += sign * net;
        if (sign === 1 && counts) row.orders += 1;
        bucket.hours.set(hour, row);
    }

    const seen = new Set<string>();
    for (const payment of records(order.pagos)) {
        const id = text(payment.id_tipo_pago) || 'none';
        addPayment(bucket, id, label(payment.descTipoPago), sign * num(payment.monto), sign === 1 && !seen.has(id) ? 1 : 0);
        seen.add(id);
    }
    for (const tip of records(order.propinas)) {
        if (num(tip.monto) === 0) continue;
        addPayment(bucket, text(tip.idTipoPago) || 'none', label(tip.tipoPago), sign * num(tip.monto));
    }
    const change = records(order.vueltos).filter(row => num(row.monto) !== 0);
    if (change.length > 0) {
        for (const row of change) {
            addPayment(bucket, text(row.id_tipo_pago) || 'none', label(row.descTipoPago), -sign * Math.abs(num(row.monto)));
        }
    } else if (isRecord(order.vuelto) && num(order.vuelto.total_vuelto) !== 0) {
        const cash = records(order.pagos).find(row => /efectivo/i.test(text(row.descTipoPago))) ?? records(order.pagos)[0];
        if (cash) {
            addPayment(bucket, text(cash.id_tipo_pago) || 'none', label(cash.descTipoPago), -sign * Math.abs(num(order.vuelto.total_vuelto)));
        }
    }

    // El descuento de la orden completa se reparte entre sus platos.
    const lines = records(order.items).filter(line => num(line.status_venta_item) !== 1);
    const lineNet = (line: JsonRecord): number =>
        isRecord(line.totales_item) ? num(line.totales_item.subtotal_after_discounts) : 0;
    const linesNet = lines.reduce((sum, line) => sum + lineNet(line), 0);
    const factor = linesNet > 0 ? net / linesNet : 1;
    for (const line of lines) {
        const id = text(line.id_item);
        if (!id) continue;
        const row = bucket.items.get(id) ?? {
            item_id: id,
            name: label(line.desc_item) || id,
            // En la API de Invu los dos nombres vienen invertidos.
            category: label(line.sub_categoria),
            subcategory: label(line.categoria),
            quantity: 0,
            net: 0,
        };
        row.quantity += sign * num(line.cantidad);
        row.net += sign * lineNet(line) * factor;
        bucket.items.set(id, row);
    }
};

export class SalesAccumulator {
    private readonly buckets = new Map<string, Bucket>();

    constructor(days: readonly string[]) {
        for (const day of days) this.buckets.set(day, emptyBucket());
    }

    add(orders: readonly JsonRecord[], kind: 'closed' | 'credit'): void {
        for (const order of orders) {
            const day = orderCloseDay(order);
            const bucket = day ? this.buckets.get(day) : undefined;
            if (bucket) addOrder(bucket, order, kind === 'closed' ? 1 : -1);
        }
    }

    result(): SalesDay[] {
        return [...this.buckets.entries()].map(([day, b]) => ({
            day,
            orders: b.orders,
            guests: b.guests,
            gross: round2(b.gross),
            discounts: round2(b.discounts),
            net: round2(b.net),
            tax: round2(b.tax),
            total: round2(b.total),
            service_charge: round2(b.service_charge),
            voluntary_tips: round2(b.voluntary_tips),
            credit_notes: b.credit_notes,
            credit_notes_net: round2(b.credit_notes_net),
            hours: [...b.hours.values()].map(h => ({ ...h, net: round2(h.net) })).sort((x, y) => x.hour - y.hour),
            payments: [...b.payments.values()]
                .map(p => ({ ...p, amount: round2(p.amount) }))
                .filter(p => p.amount !== 0 || p.orders > 0),
            items: [...b.items.values()]
                .map(i => ({ ...i, net: round2(i.net) }))
                .filter(i => i.quantity !== 0 || i.net !== 0),
        }));
    }
}
