import { supabase } from './supabase';
import type { PurchaseCategory, ResultsData } from '../domain/resultados/results';

const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
};

export const getResults = async (clientId: string, from: string, to: string): Promise<ResultsData> =>
    (await rpc('get_results', { p_client_id: clientId, p_from: from, p_to: to })) as ResultsData;

/** null quita la categoría. */
export const setPurchaseCategory = async (clientId: string, scope: 'vendor' | 'doc', key: string, category: PurchaseCategory | null): Promise<void> => {
    await rpc('set_purchase_category', { p_client_id: clientId, p_scope: scope, p_key: key, p_category: category });
};

/** Montos del mes; null borra lo escrito. */
export const setMonthCosts = async (clientId: string, month: string, items: { key: string; amount: number | null }[]): Promise<void> => {
    await rpc('set_month_costs', { p_client_id: clientId, p_month: `${month}-01`, p_items: items });
};

export interface ManualPurchase { day: string; vendor: string; amount: number; category: Exclude<PurchaseCategory, 'personal'>; note: string }

/** Compra sin factura electrónica. */
export const addManualPurchase = async (clientId: string, purchase: ManualPurchase): Promise<void> => {
    await rpc('add_manual_purchase', { p_client_id: clientId, p_day: purchase.day, p_vendor: purchase.vendor, p_amount: purchase.amount, p_category: purchase.category, p_note: purchase.note });
};

export const voidManualPurchase = async (clientId: string, id: string): Promise<void> => {
    await rpc('void_manual_purchase', { p_client_id: clientId, p_id: id });
};
