import { supabase } from './supabase';
import type { OrderVendor, PurchaseItem, PurchaseList, PurchaseListStatus, PurchaseOrder } from '../types';

type Row = Record<string, unknown>;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};
const str = (value: unknown): string => (value == null ? '' : String(value));
const orNull = (value: unknown): string | null => (value == null || value === '' ? null : String(value));
const numOrNull = (value: unknown): number | null => {
    if (value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

const mapList = (row: Row): PurchaseList => ({
    id: str(row.id),
    status: str(row.status) as PurchaseListStatus,
    created_at: str(row.created_at),
    created_by_name: str(row.created_by_name),
    approved_at: orNull(row.approved_at),
    approved_by_name: str(row.approved_by_name),
    count_ids: ((row.purchase_list_counts ?? []) as Row[]).map(item => str(item.count_id)),
});

const mapItem = (row: Row): PurchaseItem => ({
    id: str(row.id),
    list_id: str(row.list_id),
    order_id: orNull(row.order_id),
    product_id: orNull(row.product_id),
    area: str(row.area),
    section: str(row.section),
    name: str(row.name),
    vendor_id: orNull(row.vendor_id),
    qty: numOrNull(row.qty),
    unit: str(row.unit),
    have_qty: numOrNull(row.have_qty),
    have_unit: str(row.have_unit),
    min_qty: numOrNull(row.min_qty),
    incoming_qty: numOrNull(row.incoming_qty) ?? 0,
});

const mapOrder = (row: Row): PurchaseOrder => ({
    id: str(row.id),
    list_id: str(row.list_id),
    vendor_id: orNull(row.vendor_id),
    vendor_name: str(row.vendor_name),
    sent_at: orNull(row.sent_at),
    sent_by_name: str(row.sent_by_name),
    received_at: orNull(row.received_at),
    received_by_name: str(row.received_by_name),
    received_note: str(row.received_note),
});

/** Últimas 20 listas, sin las anuladas. */
export const getPurchaseLists = async (clientId: string): Promise<PurchaseList[]> => {
    const { data, error } = await db().from('purchase_lists').select('*, purchase_list_counts(count_id)')
        .eq('client_id', clientId).neq('status', 'anulada').order('created_at', { ascending: false }).range(0, 19);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapList);
};

export const getPurchaseDetail = async (listId: string): Promise<{ items: PurchaseItem[]; orders: PurchaseOrder[] }> => {
    const [items, orders] = await Promise.all([
        db().from('purchase_list_items').select('*').eq('list_id', listId).order('name').range(0, 999),
        db().from('purchase_orders').select('*').eq('list_id', listId).order('vendor_name'),
    ]);
    if (items.error) throw new Error(items.error.message);
    if (orders.error) throw new Error(orders.error.message);
    return { items: ((items.data ?? []) as Row[]).map(mapItem), orders: ((orders.data ?? []) as Row[]).map(mapOrder) };
};

const rpc = async (name: string, args: Row): Promise<unknown> => {
    const { data, error } = await db().rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
};

/** Nombre y teléfono para pedir. Nunca trae datos bancarios. */
export const getOrderVendors = async (clientId: string): Promise<OrderVendor[]> =>
    ((await rpc('order_vendors', { p_client_id: clientId }) ?? []) as Row[])
        .map(row => ({ id: str(row.id), name: str(row.name), phone: str(row.phone) }));

export const addCountToPurchaseList = async (countId: string): Promise<string> =>
    str(await rpc('add_count_to_purchase_list', { p_count_id: countId }));

export interface PurchaseItemInput {
    listId: string;
    /** null = agregar a mano. */
    id: string | null;
    name: string;
    vendorId: string | null;
    qty: number | null;
    unit: string;
    /** Guarda el proveedor en el producto para la próxima lista. */
    remember?: boolean;
}

export const savePurchaseItem = async (input: PurchaseItemInput): Promise<void> => {
    await rpc('save_purchase_item', {
        p_list_id: input.listId, p_id: input.id, p_name: input.name, p_vendor_id: input.vendorId,
        p_qty: input.qty, p_unit: input.unit, p_remember: input.remember ?? false,
    });
};

export const removePurchaseItem = async (id: string): Promise<void> => {
    await rpc('remove_purchase_item', { p_id: id });
};

export const reviewPurchaseList = async (id: string, action: 'aprobar' | 'reabrir' | 'anular'): Promise<void> => {
    await rpc('review_purchase_list', { p_id: id, p_action: action });
};

export const markPurchaseOrder = async (
    id: string, action: 'mandado' | 'no_mandado' | 'llego' | 'no_llego', note = ''
): Promise<void> => {
    await rpc('mark_purchase_order', { p_id: id, p_action: action, p_note: note });
};

export const setProductOrdering = async (input: {
    id: string; vendorId: string | null; orderUnit: string; unitsPerOrder: number | null; inOrders: boolean;
}): Promise<void> => {
    await rpc('set_product_ordering', {
        p_id: input.id, p_vendor_id: input.vendorId, p_order_unit: input.orderUnit,
        p_units_per_order: input.unitsPerOrder, p_in_orders: input.inOrders,
    });
};
