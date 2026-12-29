import type { SpendGroup } from '../../domain/resultados/results';

/** El color nunca va solo: cada uno sale siempre con su nombre. */
export const GROUP_TONE: Record<SpendGroup, { color: string; background: string }> = {
    comida: { color: '#C2410C', background: '#FFF1EB' },
    bebida: { color: '#0369A1', background: '#E8F4FB' },
    limpieza: { color: '#0F766E', background: '#E6F5F3' },
    planilla: { color: '#581C87', background: '#F5EBFF' },
    fijos: { color: '#713F12', background: '#F7EFE3' },
    otro: { color: '#5B6472', background: '#F1F3F6' },
    sin: { color: '#A34700', background: '#FFFFFF' },
};
export const panel: React.CSSProperties = { background: '#fff', border: '1px solid #E3E7ED', borderRadius: 16, minWidth: 0 };
export const heading: React.CSSProperties = { fontSize: 17, fontWeight: 700, color: '#1F2937', margin: 0 };
