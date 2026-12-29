import type { Commission, CommissionPaymentData, CommissionProvider } from '../../types';
import { round2 } from '../../utils/currency';

const normalizeForMatch = (value: string): string =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ');

/**
 * Proveedores existentes que se parecen al nombre (y empresa) que se quiere
 * crear: aviso antes de duplicar. Compara normalizado (sin tildes ni
 * mayúsculas) por igualdad o inclusión en cualquier dirección.
 */
export const findSimilarProviders = (
    providers: readonly CommissionProvider[],
    name: string,
    company: string
): CommissionProvider[] => {
    const wantedName = normalizeForMatch(name);
    const wantedFull = normalizeForMatch(`${name} ${company}`.trim());
    if (!wantedName) return [];

    return providers.filter(provider => {
        const existingName = normalizeForMatch(provider.name);
        const existingFull = normalizeForMatch(`${provider.name} ${provider.company}`.trim());
        return existingName === wantedName
            || existingName.includes(wantedName)
            || wantedName.includes(existingName)
            || (wantedFull !== '' && existingFull === wantedFull);
    });
};

/** Como se copia del banco trae espacios; la base lo guarda seguido y en mayúscula. */
export const cleanIban = (value: string): string => value.replace(/[\s-]/g, '').toUpperCase();

export type PaymentMissingField = 'sinpe' | 'iban';

/**
 * Datos de pago que faltan según el medio elegido:
 * - SINPE: el número SINPE.
 * - Transferencia: el IBAN.
 * - Efectivo: nada.
 * Sin fila de datos devuelve [] (la UI marca "sin datos de pago" aparte).
 */
export const paymentDataIssues = (
    payment: CommissionPaymentData | null | undefined
): PaymentMissingField[] => {
    if (!payment) return [];
    if (payment.method === 'sinpe' && !payment.sinpe.trim()) return ['sinpe'];
    if (payment.method === 'transferencia' && !payment.iban.trim()) return ['iban'];
    return [];
};

export interface StatementInput {
    /** Encabezado ya localizado (proveedor/empresa/periodo). */
    title: string;
    commissions: readonly Commission[];
    formatMoney: (value: number) => string;
    totalLabel: string;
}

/**
 * Estado de cuenta en texto plano para WhatsApp: una línea por comisión
 * (fecha, grupo, personas, mesa, mesero, factura, base, %, comisión) y el
 * total. Sin datos bancarios ni cédula.
 */
export const formatStatementText = ({
    title,
    commissions,
    formatMoney,
    totalLabel,
}: StatementInput): string => {
    const lines: string[] = [title];
    let total = 0;
    for (const commission of commissions) {
        total += Number(commission.amount) || 0;
        lines.push([
            commission.day,
            commission.group_name || '—',
            `${commission.guests} pers.`,
            commission.table_name || '—',
            commission.waiter || '—',
            commission.invoice || '—',
            formatMoney(commission.base),
            `${commission.pct}%`,
            formatMoney(commission.amount),
        ].join(' · '));
    }
    lines.push(`${totalLabel}: ${formatMoney(round2(total))}`);
    return lines.join('\n');
};

const METHOD_TEXT: Record<string, string> = { transferencia: ' por transferencia', sinpe: ' por SINPE Móvil', efectivo: ' en efectivo' };

/** Aviso de pago para quien trajo los grupos, siempre en español. Sin datos bancarios ni notas internas. */
export const formatCommissionPaidMessage = ({ restaurant, provider, method, paidDate, reference, items, withReceipt, formatMoney, formatDate }: {
    restaurant: string;
    provider: string;
    method: string;
    paidDate: string;
    reference: string;
    items: readonly Commission[];
    withReceipt?: boolean;
    formatMoney: (value: number) => string;
    formatDate: (isoDay: string) => string;
}): string => [
    `Hola, ${provider}. Le escribimos de ${restaurant}.`,
    `Le pagamos ${formatMoney(round2(items.reduce((sum, item) => sum + item.amount, 0)))} de comisión${METHOD_TEXT[method] ?? ''} el ${formatDate(paidDate)}.`,
    ...(reference.trim() ? [`Referencia: ${reference.trim()}`] : []),
    '',
    items.length === 1 ? 'Cuenta que cubre este pago:' : 'Cuentas que cubre este pago:',
    ...items.map(item => `• ${formatDate(item.day)}${item.group_name ? `, ${item.group_name}` : ''}${item.table_name ? `, ${item.table_name}` : ''}: ${formatMoney(item.amount)} (${item.pct}% de ${formatMoney(item.base)})`),
    '',
    ...(withReceipt ? ['Le adjuntamos el comprobante.', ''] : []),
    '¡Gracias por traernos sus clientes!',
].join('\n');
