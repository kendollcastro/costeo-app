import type { PendingChange } from './saveQueue';

export interface RejectedLine {
    product_id: string;
}

/**
 * Solo COUNT_LINES marca una línea como rechazada. Cualquier otro error
 * (red, COUNT_CLOSED) se vuelve a lanzar para que la cola lo trate como
 * corresponde.
 */
export const classifyLineError = (error: unknown): 'lines' | 'other' => {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return /COUNT_LINES/.test(message) ? 'lines' : 'other';
};

/**
 * Envía el lote; si falla por COUNT_LINES, reintenta de a una: guarda las
 * buenas y devuelve solo las rechazadas. Un error que no sea COUNT_LINES se
 * propaga (no se traga).
 */
export const sendLinesResilient = async (
    changes: readonly PendingChange[],
    sendBatch: (changes: PendingChange[]) => Promise<void>,
    sendOne: (change: PendingChange) => Promise<void>,
    classify: (error: unknown) => 'lines' | 'other' = classifyLineError
): Promise<{ rejected: RejectedLine[] } | void> => {
    try {
        await sendBatch([...changes]);
        return;
    } catch (error) {
        if (classify(error) !== 'lines') throw error;

        const rejected: RejectedLine[] = [];
        for (const change of changes) {
            try {
                await sendOne(change);
            } catch (lineError) {
                if (classify(lineError) !== 'lines') throw lineError;
                rejected.push({ product_id: change.product_id });
            }
        }
        return { rejected };
    }
};
