import { supabase } from './supabase';
import { fitWithin, isReceiptMime, receiptPath, receiptProblem } from '../domain/cxp/receipts';

/** Pagos a proveedores (019), de comisiones (022) y de planilla (030; ahí el pago es la línea de cada persona): cada uno con su bucket privado y sus permisos. */
export type ReceiptSource = 'vendor' | 'commission' | 'payroll';
const SOURCES = {
    vendor: { bucket: 'comprobantes', table: 'vendor_payment_receipts', add: 'add_payment_receipt', remove: 'remove_payment_receipt' },
    commission: { bucket: 'comprobantes-comisiones', table: 'commission_payment_receipts', add: 'add_commission_receipt', remove: 'remove_commission_receipt' },
    payroll: { bucket: 'comprobantes-planilla', table: 'payroll_line_receipts', add: 'add_payroll_receipt', remove: 'remove_payroll_receipt' },
} as const;

export interface PaymentReceipt {
    id: string;
    payment_id: string;
    path: string;
    file_name: string;
    mime: string;
    created_by_name: string;
    created_at: string;
}

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

/**
 * Las fotos del iPad pesan varios MB (o vienen en HEIC): se pasan a JPG de
 * máximo 2000 px. Si el navegador no puede leerla, se manda tal cual y la
 * validación decide.
 */
const shrinkPhoto = async (file: File): Promise<Blob> => {
    if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') return file;
    try {
        const bitmap = await createImageBitmap(file);
        const size = fitWithin(bitmap.width, bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext('2d');
        if (!context) return file;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, size.width, size.height);
        context.drawImage(bitmap, 0, 0, size.width, size.height);
        bitmap.close();
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        return blob ?? file;
    } catch {
        return file;
    }
};

/** Deja el archivo listo para subir, o explica por qué no sirve. */
export const prepareReceipt = async (file: File): Promise<File> => {
    const blob = await shrinkPhoto(file);
    const ready = new File([blob], file.name || 'comprobante', { type: blob.type });
    const problem = receiptProblem(ready);
    if (problem) throw new Error(problem === 'type' ? 'RECEIPT_TYPE' : 'RECEIPT_SIZE');
    return ready;
};

/** Sube el archivo y lo liga al pago. El pago ya tiene que estar registrado. */
export const uploadReceipt = async (clientId: string, paymentId: string, file: File, source: ReceiptSource = 'vendor'): Promise<void> => {
    if (!isReceiptMime(file.type)) throw new Error('RECEIPT_TYPE');
    const path = receiptPath(clientId, paymentId, crypto.randomUUID(), file.type);
    const { error: uploadError } = await db().storage.from(SOURCES[source].bucket).upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new Error(uploadError.message);
    const { error } = await db().rpc(SOURCES[source].add, {
        p_payment_id: paymentId,
        p_path: path,
        p_file_name: file.name,
        p_mime: file.type,
    });
    if (error) throw new Error(error.message);
};

/** Sube varios. Devuelve los que no se pudieron subir, para no perderlos. */
export const uploadReceipts = async (clientId: string, paymentId: string, files: readonly File[], source: ReceiptSource = 'vendor'): Promise<File[]> => {
    const failed: File[] = [];
    for (const file of files) {
        try {
            await uploadReceipt(clientId, paymentId, file, source);
        } catch (cause) {
            console.error(cause);
            failed.push(file);
        }
    }
    return failed;
};

export const getReceipts = async (clientId: string, paymentIds: string[], source: ReceiptSource = 'vendor'): Promise<PaymentReceipt[]> => {
    const all: PaymentReceipt[] = [];
    // De 100 en 100 para no pasar el largo máximo de la dirección.
    for (let i = 0; i < paymentIds.length; i += 100) {
        const { data, error } = await db()
            .from(SOURCES[source].table)
            .select('id, payment_id, path, file_name, mime, created_by_name, created_at')
            .eq('client_id', clientId)
            .is('removed_at', null)
            .in('payment_id', paymentIds.slice(i, i + 100))
            .order('created_at', { ascending: true });
        if (error) throw new Error(error.message);
        all.push(...((data ?? []) as PaymentReceipt[]));
    }
    return all;
};

export const downloadReceipt = async (receipt: PaymentReceipt, source: ReceiptSource = 'vendor'): Promise<Blob> => {
    const { data, error } = await db().storage.from(SOURCES[source].bucket).download(receipt.path);
    if (error || !data) throw new Error(error?.message ?? 'RECEIPT_FILE');
    return data;
};

/** Los comprobantes de un pago como archivos, listos para compartir. */
export const getReceiptFiles = async (clientId: string, paymentIds: string[], source: ReceiptSource = 'vendor'): Promise<File[]> => {
    const receipts = await getReceipts(clientId, paymentIds, source);
    return Promise.all(receipts.map(async receipt =>
        new File([await downloadReceipt(receipt, source)], receipt.file_name || 'comprobante', { type: receipt.mime })));
};

export const removeReceipt = async (id: string, reason: string, source: ReceiptSource = 'vendor'): Promise<void> => {
    const { error } = await db().rpc(SOURCES[source].remove, { p_id: id, p_reason: reason });
    if (error) throw new Error(error.message);
};
