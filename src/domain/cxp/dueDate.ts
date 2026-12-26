import { addDays } from '../personal/week';

export interface RecalculateDueDateInput {
    /** Fecha de emisión nueva. */
    issueDate: string;
    /** Plazo en días, si se conoce. */
    term: number | null;
    /** true si la persona escribió el vencimiento a mano. */
    dueManual: boolean;
}

/**
 * Vencimiento al cambiar la fecha de emisión: se recalcula con el plazo,
 * salvo que la persona haya escrito el vencimiento a mano.
 * Devuelve null cuando el vencimiento no se debe tocar.
 */
export const recalculateDueDate = (input: RecalculateDueDateInput): string | null => {
    if (input.dueManual || input.term === null) return null;
    return addDays(input.issueDate, input.term);
};
