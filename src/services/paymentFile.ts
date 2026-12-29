import { supabase } from './supabase';

/** Factura guardada junto a una cuenta por pagar (migración 025). */
export interface BillDocument {
    bill_id: string;
    kind: 'doc' | 'xml';
    source: 'correo' | 'manual';
    path: string;
    file_name: string;
    mime: string;
}

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

export const getBillDocuments = async (clientId: string, billIds: readonly string[]): Promise<BillDocument[]> => {
    const all: BillDocument[] = [];
    // De 100 en 100 para no pasar el largo máximo de la dirección.
    for (let i = 0; i < billIds.length; i += 100) {
        const { data, error } = await db()
            .from('vendor_bill_documents')
            .select('bill_id, kind, source, path, file_name, mime')
            .eq('client_id', clientId)
            .is('replaced_at', null)
            .in('bill_id', billIds.slice(i, i + 100));
        if (error) throw new Error(error.message);
        all.push(...((data ?? []) as BillDocument[]));
    }
    return all;
};

/** Sube la factura a mano; la anterior queda guardada como reemplazada. */
export const uploadBillDocument = async (clientId: string, billId: string, file: File): Promise<void> => {
    const extension = EXTENSIONS[file.type];
    if (!extension) throw new Error('RECEIPT_TYPE');
    const path = `${clientId}/${billId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await db().storage.from('facturas').upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new Error(uploadError.message);
    const { error } = await db().rpc('add_bill_document', { p_bill_id: billId, p_path: path, p_file_name: file.name, p_mime: file.type });
    if (error) throw new Error(error.message);
};

export const downloadBillDocument = async (document: BillDocument): Promise<Blob> => {
    const { data, error } = await db().storage.from('facturas').download(document.path);
    if (error || !data) throw new Error(error?.message ?? 'RECEIPT_FILE');
    return data;
};

/** Cuántas facturas se piden al correo por vuelta: cada una puede tardar segundos. */
export const FETCH_BATCH = 4;

/** Busca en el correo el PDF y el XML. Devuelve las facturas que encontró. */
export const fetchBillDocuments = async (clientId: string, billIds: readonly string[]): Promise<string[]> => {
    const { data, error } = await db().functions.invoke('pago-documento', { body: { action: 'traer', client_id: clientId, bill_ids: billIds.slice(0, FETCH_BATCH) } });
    if (error) throw new Error('INBOX_SOURCE');
    const payload = (data ?? {}) as { ok?: boolean; error?: string; found?: string[] };
    if (payload.ok !== true) throw new Error(payload.error ?? 'INBOX_SOURCE');
    return payload.found ?? [];
};

/** Portada, facturas y comprobantes en un PDF. Cada grupo es un depósito. */
export const buildPaymentFile = async (clientId: string, groups: readonly (readonly string[])[]): Promise<Blob> => {
    const { data, error } = await db().functions.invoke('pago-documento', { body: { action: 'pdf', client_id: clientId, groups } });
    if (error || !(data instanceof Blob) || data.type !== 'application/pdf') throw new Error('FILE_FAILED');
    return data;
};
