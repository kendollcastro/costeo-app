/** Colores compartidos de Comisiones; el color nunca va solo, siempre con texto. */
export const TONE = {
    late: { color: '#B42318', background: '#FDECEA' },
    warn: { color: '#A34700', background: '#FFF3E0' },
    money: { color: '#1D4ED8', background: '#EFF4FF' },
    paid: { color: '#166534', background: '#E8F5EC' },
    muted: { color: '#5B6472', background: '#F1F3F6' },
} as const;

export const cardStyle = (edge: string) => ({
    background: '#fff', border: '1px solid #E3E7ED', borderLeft: `5px solid ${edge}`, borderRadius: 12, padding: 16,
} as const);
