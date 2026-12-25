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
