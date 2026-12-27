import { fromScale, parseCountQty } from './qty';

export const MAX_SUM = 100000;

export type ParsedSum =
    | { status: 'ok'; value: number }
    | { status: 'empty' }
    | { status: 'invalid' };

const round4 = (value: number): number =>
    Math.round((value + Number.EPSILON) * 10000) / 10000;

/**
 * Suma del teclado: "12" = 12, "12 + 4" = 16. Reutiliza `parseCountQty` para
 * cada término (coma o punto decimal, sin negativos). Rechaza vacíos raros
 * ("12+", "+4", "1++2"), texto y totales mayores a 100000. Redondea a 4 decimales.
 * Con unidad de peso o volumen, cada término de 100 o más se toma en gramos.
 */
export const parseCountSum = (raw: string, unit = ''): ParsedSum => {
    const text = String(raw ?? '').trim();
    if (text === '') return { status: 'empty' };

    const parts = text.split('+').map(part => part.trim());
    let total = 0;
    for (const part of parts) {
        const parsed = parseCountQty(part);
        if (parsed.status !== 'ok') return { status: 'invalid' };
        total += fromScale(parsed.value, unit);
    }
    if (!Number.isFinite(total) || total < 0) return { status: 'invalid' };
    const rounded = round4(total);
    if (rounded > MAX_SUM) return { status: 'invalid' };
    return { status: 'ok', value: rounded };
};
