import type { BillState, VendorBillRow } from '../../types';
import { round2 } from '../../utils/currency';

/** Números largos (20+ dígitos): últimos 10 con "…". */
export const shortBillNumber = (value: string): string => {
    const digits = value.replace(/\D/g, '');
    if (digits.length < 20) return value;
    return `…${digits.slice(-10)}`;
};

export interface PayablesStatementInput {
    /** Encabezado ya localizado (proveedor y periodo). */
    title: string;
    rows: readonly VendorBillRow[];
    formatMoney: (value: number, currency: 'CRC' | 'USD') => string;
    /** Fecha local, p. ej. "5 dic 2026". */
    formatDate: (isoDay: string) => string;
    /** Estado traducido, p. ej. "Vencida". */
    stateLabel: (state: BillState) => string;
    /** Etiqueta de la columna de notas de crédito. */
    creditsLabel: string;
    totalLabel: string;
}

/**
 * Estado de cuenta del proveedor en texto plano para WhatsApp: número (corto),
 * fechas locales, total, pagado, notas de crédito (si no son 0), saldo y
 * estado traducido, más el saldo total por moneda. Sin datos bancarios ni cédula.
 */
export const formatPayablesStatement = ({
    title,
    rows,
    formatMoney,
    formatDate,
    stateLabel,
    creditsLabel,
    totalLabel,
}: PayablesStatementInput): string => {
    const lines: string[] = [title];
    const totals = new Map<'CRC' | 'USD', number>();

    for (const row of rows) {
        const parts = [
            shortBillNumber(row.invoice_number),
            formatDate(row.issue_date),
            formatDate(row.due_date),
            formatMoney(row.total, row.currency),
            formatMoney(row.paid, row.currency),
        ];
        if (Math.abs(row.credits) > 0.004) {
            parts.push(`${creditsLabel}: ${formatMoney(row.credits, row.currency)}`);
        }
        parts.push(formatMoney(row.balance, row.currency));
        parts.push(stateLabel(row.state));
        lines.push(parts.join(' · '));
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.balance);
    }

    for (const [currency, amount] of totals) {
        lines.push(`${totalLabel} (${currency}): ${formatMoney(round2(amount), currency)}`);
    }
    return lines.join('\n');
};
