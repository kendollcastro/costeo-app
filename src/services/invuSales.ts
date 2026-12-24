import { supabase } from './supabase';
import type {
    InvuDailyItem,
    InvuDailyPayment,
    InvuDailySales,
    InvuSalesHour,
} from '../types';
import type { InvuSyncResult } from './service';
import { HISTORY_WINDOW_DAYS } from '../domain/ventas/periods';

type Row = Record<string, unknown>;

const PAGE_SIZE = 1000;
const MAX_PAGES = 200;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown, fallback = ''): string =>
    typeof value === 'string' ? value : value == null ? fallback : String(value);

const asNumber = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

const mapHours = (value: unknown): InvuSalesHour[] => {
    if (!Array.isArray(value)) return [];
    const result: InvuSalesHour[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const record = entry as Row;
        result.push({
            hour: asNumber(record.hour),
            orders: asNumber(record.orders),
            net: asNumber(record.net),
        });
    }
    return result;
};

export const mapDailySalesRow = (row: Row): InvuDailySales => ({
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    orders: asNumber(row.orders),
    guests: asNumber(row.guests),
    gross: asNumber(row.gross),
    discounts: asNumber(row.discounts),
    net: asNumber(row.net),
    tax: asNumber(row.tax),
    total: asNumber(row.total),
    service_charge: asNumber(row.service_charge),
    voluntary_tips: asNumber(row.voluntary_tips),
    credit_notes: asNumber(row.credit_notes),
    credit_notes_net: asNumber(row.credit_notes_net),
    hours: mapHours(row.hours),
    synced_at: asString(row.synced_at),
});

export const mapDailyPaymentRow = (row: Row): InvuDailyPayment => ({
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    payment_type_id: asString(row.payment_type_id),
    name: asString(row.name),
    orders: asNumber(row.orders),
    amount: asNumber(row.amount),
});

export const mapDailyItemRow = (row: Row): InvuDailyItem => ({
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    item_id: asString(row.item_id),
    name: asString(row.name),
    category: asString(row.category),
    subcategory: asString(row.subcategory),
    quantity: asNumber(row.quantity),
    net: asNumber(row.net),
});

export const getDailySales = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<InvuDailySales[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await db()
            .from('invu_daily_sales')
            .select('*')
            .eq('client_id', clientId)
            .gte('day', startDay)
            .lte('day', endDay)
            .order('day', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapDailySalesRow);
};

export const getDailyPayments = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<InvuDailyPayment[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await db()
            .from('invu_daily_payments')
            .select('*')
            .eq('client_id', clientId)
            .gte('day', startDay)
            .lte('day', endDay)
            .order('day', { ascending: true })
            .order('payment_type_id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapDailyPaymentRow);
};

/** PostgREST corta en 1.000 filas: los platos se leen paginados en orden determinista. */
export const getDailyItems = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<InvuDailyItem[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await db()
            .from('invu_daily_items')
            .select('*')
            .eq('client_id', clientId)
            .gte('day', startDay)
            .lte('day', endDay)
            .order('day', { ascending: true })
            .order('item_id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapDailyItemRow);
};

export interface SalesRangeData {
    sales: InvuDailySales[];
    payments: InvuDailyPayment[];
    items: InvuDailyItem[];
}

export const getSalesRangeData = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<SalesRangeData> => {
    const [sales, payments, items] = await Promise.all([
        getDailySales(clientId, startDay, endDay),
        getDailyPayments(clientId, startDay, endDay),
        getDailyItems(clientId, startDay, endDay),
    ]);
    return { sales, payments, items };
};

const functionErrorMessage = async (error: unknown): Promise<string> => {
    const err = error as { message?: string; context?: Response } | null;
    let detail = err?.message ?? '';
    const context = err?.context;
    if (context && typeof context.json === 'function') {
        try {
            const payload = (await context.json()) as Row;
            if (typeof payload.error === 'string' && payload.error.trim()) {
                detail = payload.error;
            }
        } catch {
            // El cuerpo de error no era JSON; se conserva el mensaje original.
        }
    }
    return detail || 'No se pudo actualizar desde Invu';
};

const invokeInvuSync = async (body: Row): Promise<InvuSyncResult> => {
    const { data, error } = await db().functions.invoke('invu-sync', { body });
    if (error) {
        throw new Error(await functionErrorMessage(error));
    }

    const payload = (data ?? {}) as Row;
    if (payload.ok !== true) {
        const detail = typeof payload.error === 'string' && payload.error.trim()
            ? payload.error
            : 'No se pudo actualizar desde Invu';
        throw new Error(detail);
    }
    return payload as unknown as InvuSyncResult;
};

/**
 * "Actualizar desde Invu": sincroniza ventas + servicio + cuentas personales recientes.
 * Debe llamarse SIN sales_only.
 */
export const syncInvuSales = async (
    clientId: string,
    days = 10
): Promise<InvuSyncResult> => {
    return invokeInvuSync({ client_id: clientId, days });
};

/**
 * Carga de historial de ventas: siempre con sales_only: true para no importar
 * cuentas personales viejas como pendientes ni tocar el 10% de servicio.
 */
export const syncInvuSalesHistoryWindow = async (
    clientId: string,
    endDay: string,
    days = HISTORY_WINDOW_DAYS
): Promise<InvuSyncResult> => {
    return invokeInvuSync({
        client_id: clientId,
        sales_only: true,
        end_day: endDay,
        days,
    });
};
