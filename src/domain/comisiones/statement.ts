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
 * (fecha, orden, grupo, personas, mesa, mesero, factura, base, %, comisión) y el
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
            `Orden ${commission.order_id}`,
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

/** Con qué se encuentra la cuenta en Invu: número de orden y número corto de factura (los últimos 10 dígitos del consecutivo). */
export const billReference = ({ order_id, invoice }: Pick<Commission, 'order_id' | 'invoice'>): string =>
    [`Orden ${order_id}`, /^\d{20}$/.test(invoice.trim()) && `factura ${Number(invoice.trim().slice(10))}`].filter(Boolean).join(', ');

const METHOD_TEXT: Record<string, string> = { transferencia: ' por transferencia', sinpe: ' por SINPE Móvil', efectivo: ' en efectivo', canje: ' por su consumo' };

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
    `${method === 'canje' ? 'Le rebajamos de su saldo' : 'Le pagamos'} ${formatMoney(round2(items.reduce((sum, item) => sum + item.amount, 0)))} de comisión${METHOD_TEXT[method] ?? ''} el ${formatDate(paidDate)}.`,
    ...(reference.trim() ? [`Referencia: ${reference.trim()}`] : []),
    '',
    items.length === 1 ? 'Cuenta que cubre este pago:' : 'Cuentas que cubre este pago:',
    ...items.map(item => `• ${billReference(item)}, ${formatDate(item.day)}${item.group_name ? `, ${item.group_name}` : ''}${item.table_name ? `, ${item.table_name}` : ''}: ${formatMoney(item.amount)} (${item.pct}% de ${formatMoney(item.base)})`),
    '',
    ...(withReceipt ? ['Le adjuntamos el comprobante.', ''] : []),
    '¡Gracias por traernos sus clientes!',
].join('\n');

export interface PayListEntry { name: string; company: string; payment: CommissionPaymentData | null; amount: number; items: readonly Commission[] }

/** Lista para mandarle a quien paga: a quién, cuánto y a qué número. Nunca lleva la cédula. */
export const formatPayList = ({ restaurant, date, entries, formatMoney, formatDate }: {
    restaurant: string;
    date: string;
    entries: readonly PayListEntry[];
    formatMoney: (value: number) => string;
    formatDate: (isoDay: string) => string;
}): string => {
    const where = (payment: CommissionPaymentData | null): string => {
        if (!payment) return 'Faltan los datos de pago';
        if (payment.method === 'efectivo') return 'Efectivo';
        const sinpe = payment.method === 'sinpe';
        const number = (sinpe ? payment.sinpe : payment.iban).trim();
        if (!number) return sinpe ? 'Falta el número de SINPE' : 'Falta la cuenta IBAN';
        const holder = (sinpe ? payment.sinpe_name : payment.account_name).trim();
        return [`${sinpe ? 'SINPE' : 'IBAN'} ${number}`, sinpe ? '' : payment.bank.trim(), holder && `a nombre de ${holder}`].filter(Boolean).join(', ');
    };
    return [
        `Comisiones por pagar de ${restaurant}, ${date}`,
        `Total: ${formatMoney(round2(entries.reduce((sum, entry) => sum + entry.amount, 0)))} (${entries.length} ${entries.length === 1 ? 'persona' : 'personas'})`,
        ...entries.flatMap((entry, index) => ['', `${index + 1}. ${[entry.name, entry.company].filter(Boolean).join(' · ')}`, `${formatMoney(entry.amount)}, ${entry.items.length} ${entry.items.length === 1 ? 'cuenta' : 'cuentas'}`, where(entry.payment),
            ...entry.items.map(item => `• ${[billReference(item), formatDate(item.day), item.table_name].filter(Boolean).join(', ')}: ${formatMoney(item.amount)}`)]),
        '',
        'Al pagarlas, por favor enviar los comprobantes para anotarlas. ¡Gracias!',
    ].join('\n');
};

/** Saldo para comer, para mandárselo a quien lo junta. */
export const formatCreditMessage = ({ restaurant, provider, balance, uses, formatMoney, formatDate }: {
    restaurant: string;
    provider: string;
    balance: number;
    uses: readonly { day: string; amount: number }[];
    formatMoney: (value: number) => string;
    formatDate: (isoDay: string) => string;
}): string => [
    `Hola, ${provider}. Le escribimos de ${restaurant}.`,
    balance > 0 ? `Tiene ${formatMoney(balance)} de sus comisiones para consumir con nosotros.` : balance < 0 ? `Ya consumió todo su saldo. Quedan ${formatMoney(-balance)} por cubrir con sus próximas comisiones.` : 'Ya consumió todo el saldo de sus comisiones.',
    ...(uses.length > 0 ? ['', 'Sus últimos consumos:', ...uses.slice(0, 5).map(use => `• ${formatDate(use.day)}: ${formatMoney(use.amount)}`)] : []),
    '',
    ...(balance > 0 ? ['Cuando venga, avísele al salonero que va a pagar con su saldo.', ''] : []),
    '¡Gracias por traernos sus clientes!',
].join('\n');
