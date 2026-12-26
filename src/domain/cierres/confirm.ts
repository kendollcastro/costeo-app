export type ClosingConfirmGuard = 'today' | 'closedBy' | null;

export interface ClosingConfirmGuardInput {
    /** Día del cierre. */
    day: string;
    /** Hoy en la zona del restaurante. */
    today: string;
    /** Quién cerró la caja. */
    closedBy: string;
}

/**
 * Motivo por el que NO se puede confirmar un cierre:
 * - 'today': el día de hoy se confirma mañana, cuando Invu lo cierra;
 * - 'closedBy': "Quién cerró" es obligatorio para confirmar (no para el borrador).
 */
export const closingConfirmGuard = (input: ClosingConfirmGuardInput): ClosingConfirmGuard => {
    if (input.day === input.today) return 'today';
    if (!input.closedBy.trim()) return 'closedBy';
    return null;
};
