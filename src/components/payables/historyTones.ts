import type { PayMethod } from '../../types';
import { TONE } from '../comisiones/tones';

/** Un color por forma de pago; siempre va con el nombre escrito. */
export const METHOD_TONE: Record<PayMethod, { color: string; background: string }> = {
    transferencia: TONE.money,
    sinpe: { color: '#6B21A8', background: '#F5EBFF' },
    efectivo: TONE.paid,
    tarjeta: TONE.warn,
    otro: TONE.muted,
};
