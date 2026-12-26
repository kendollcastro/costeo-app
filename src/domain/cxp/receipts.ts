export type ReceiptMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** Igual que el límite del bucket "comprobantes" (019). */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const MAX_RECEIPTS_PER_PAYMENT = 5;
/** Lado mayor de una foto antes de subirla: se lee bien y pesa poco. */
export const MAX_RECEIPT_SIDE = 2000;

const EXTENSIONS: Record<ReceiptMime, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
};

export const isReceiptMime = (mime: string): mime is ReceiptMime => mime in EXTENSIONS;

/** Ruta en el bucket: <restaurante>/<pago>/<archivo>. El nombre original nunca va en la ruta. */
export const receiptPath = (clientId: string, paymentId: string, fileId: string, mime: ReceiptMime): string =>
    `${clientId}/${paymentId}/${fileId}.${EXTENSIONS[mime]}`;

/** Medidas para achicar sin deformar; nunca agranda. */
export const fitWithin = (width: number, height: number, max = MAX_RECEIPT_SIDE): { width: number; height: number } => {
    const scale = Math.min(1, max / Math.max(width, height, 1));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

export type ReceiptProblem = 'type' | 'size';

/** Se revisa DESPUÉS de achicar la foto. */
export const receiptProblem = (file: { type: string; size: number }): ReceiptProblem | null => {
    if (!isReceiptMime(file.type)) return 'type';
    return file.size > MAX_RECEIPT_BYTES || file.size === 0 ? 'size' : null;
};
