import { supabase } from './supabase';

/** Factura electrónica que llegó al correo y nadie ha confirmado todavía. */
export interface InboxInvoice {
    id: string;
    doc_type: 'factura' | 'tiquete' | 'nota_credito';
    invoice_number: string;
    issue_date: string;
    due_date: string;
    vendor_id: string | null;
    vendor_name: string;
    on_credit: boolean;
    currency: 'CRC' | 'USD';
    total: number;
    suggested: boolean;
}

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const { data, error } = await db().rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
};

export const getVendorInbox = async (clientId: string): Promise<InboxInvoice[]> =>
    ((await rpc('list_vendor_inbox', { p_client_id: clientId }) ?? []) as InboxInvoice[]).map(row => ({ ...row, total: Number(row.total) }));

/** Pide al correo lo nuevo y lo deja en la bandeja. Devuelve cuántas entraron. */
export const pullVendorInvoices = async (clientId: string): Promise<number> => {
    const { data, error } = await db().functions.invoke('facturas-sync', { body: { client_id: clientId } });
    if (error) throw new Error('INBOX_SOURCE');
    const payload = (data ?? {}) as { ok?: boolean; error?: string; added?: number };
    if (payload.ok !== true) throw new Error(payload.error ?? 'INBOX_SOURCE');
    return Number(payload.added) || 0;
};

export const acceptInbox = async (clientId: string, ids: string[]): Promise<number> => Number(await rpc('accept_vendor_inbox', { p_client_id: clientId, p_ids: ids }));
export const discardInbox = async (clientId: string, ids: string[]): Promise<number> => Number(await rpc('discard_vendor_inbox', { p_client_id: clientId, p_ids: ids }));
export const restoreInbox = async (clientId: string, ids: string[]): Promise<number> => Number(await rpc('restore_vendor_inbox', { p_client_id: clientId, p_ids: ids }));
