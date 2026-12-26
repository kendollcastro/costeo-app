/**
 * Lee un número como se escribe en Costa Rica: "56.000", "56,000", "56 000",
 * "1.500,25", "1,500.25" o "2500,5".
 *
 * thousands = true (plata, gramos, unidades): un separador seguido de
 * exactamente 3 cifras son MILES: "56.000" es cincuenta y seis mil, nunca 56.
 * thousands = false (kilos, litros, horas): un solo separador es DECIMAL:
 * "1.250" kg es un kilo y cuarto.
 *
 * Devuelve '' si está vacío o no es un número (InputNumber lo toma como vacío).
 */
export const parseLocaleNumber = (raw: string, thousands: boolean): string => {
    const text = String(raw ?? '').replace(/[\s\u00a0\u202f₡$%]/g, '');
    const negative = text.startsWith('-');
    const body = negative ? text.slice(1) : text;
    if (!/^[\d.,]*$/.test(body) || !/\d/.test(body)) return '';

    const separators = body.match(/[.,]/g) ?? [];
    let decimalAt = -1;
    if (separators.length > 0) {
        const lastAt = Math.max(body.lastIndexOf('.'), body.lastIndexOf(','));
        const last = body[lastAt];
        const sameKind = separators.filter(separator => separator === last).length;
        const after = body.length - lastAt - 1;
        const before = body.slice(0, lastAt);
        const mixed = separators.length > sameKind;
        if (mixed) {
            // "1.500,25": el último y distinto es el decimal. "1,500.250,": raro, son miles.
            if (sameKind === 1) decimalAt = lastAt;
        } else if (sameKind === 1) {
            const looksLikeThousands = thousands && after === 3 && /^[1-9]\d{0,2}$/.test(before);
            if (!looksLikeThousands) decimalAt = lastAt;
        }
        // Varios iguales ("1.500.000") siempre son miles.
    }
    const digits = (value: string): string => value.replace(/[.,]/g, '');
    const integer = digits(decimalAt >= 0 ? body.slice(0, decimalAt) : body) || '0';
    const fraction = decimalAt >= 0 ? digits(body.slice(decimalAt + 1)) : '';
    return `${negative ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}`;
};

/** "56000.50" → "56 000,5". Espacio en miles y coma decimal, como el resto de la app. */
export const formatLocaleNumber = (value: string | number | undefined): string => {
    if (value === undefined || value === null || value === '') return '';
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!match) return String(value);
    const integer = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fraction = (match[3] ?? '').replace(/0+$/, '');
    return `${match[1]}${integer}${fraction ? `,${fraction}` : ''}`;
};
