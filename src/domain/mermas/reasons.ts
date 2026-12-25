import type { WasteReason } from '../../types';
import type { TranslationKey } from '../../i18n/translations';

/** Los seis motivos de la migración 011, en el orden de la pantalla. */
export const WASTE_REASONS: readonly WasteReason[] = [
    'vencido',
    'error_preparacion',
    'devolucion',
    'caida_rotura',
    'sobrante',
    'otro',
];

export const REASON_LABEL_KEYS: Record<WasteReason, TranslationKey> = {
    vencido: 'waste.reason.vencido',
    error_preparacion: 'waste.reason.error_preparacion',
    devolucion: 'waste.reason.devolucion',
    caida_rotura: 'waste.reason.caida_rotura',
    sobrante: 'waste.reason.sobrante',
    otro: 'waste.reason.otro',
};

/** "Otro" siempre exige nota (lo valida también el servidor). */
export const reasonRequiresNote = (reason: WasteReason): boolean => reason === 'otro';

export const isWasteReason = (value: unknown): value is WasteReason =>
    typeof value === 'string' && (WASTE_REASONS as readonly string[]).includes(value);
