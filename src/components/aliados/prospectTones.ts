import { TONE } from '../comisiones/tones';
import type { ProspectPriority, ProspectStatus } from '../../domain/aliados/prospects';

/** El color nunca va solo: siempre con el nombre del estado. */
export const STATUS_TONE: Record<ProspectStatus, { color: string; background: string }> = {
    nuevo: TONE.muted, contactado: TONE.money, seguimiento: { color: '#581C87', background: '#F5EBFF' }, respondio: TONE.warn,
    aliado: TONE.paid, no_interesado: TONE.muted, no_contactar: TONE.late,
};
export const PRIORITY_TONE: Record<ProspectPriority, { color: string; background: string }> = { alta: TONE.paid, media: TONE.warn, baja: TONE.muted };
export const pill: React.CSSProperties = { display: 'inline-block', borderRadius: 999, padding: '2px 10px', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' };
