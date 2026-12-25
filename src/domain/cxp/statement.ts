import type { VendorBillRow } from '../../types';
import { round2 } from '../../utils/currency';

export interface PayablesStatementInput {
    /** Encabezado ya localizado (proveedor y periodo). */
    title: string;
    rows: readonly VendorBillRow[];
    formatMoney: (value: number, currency: 'CRC' | 'USD') => string;
    totalLabel: string;
}

/**
 * Estado de cuenta del proveedor en texto plano para WhatsApp:
 * número, emisión, vencimiento, total, pagado, saldo y estado por factura,
 * y el saldo total. Sin datos bancarios ni cédula.
 */
export const formatPayablesStatement = ({
    title,
    rows,
    formatMoney,
    totalLabel,
}: PayablesStatementInput): string => {
    const lines: string[] = [title];
    const totals = new Map<'CRC' | 'USD', number>();

    for (const row of rows) {
        lines.push([
            row.invoice_number,
            row.issue_date,
            row.due_date,
            formatMoney(row.total, row.currency),
            formatMoney(row.paid, row.currency),
            formatMoney(row.balance, row.currency),
            row.state,
        ].join(' · '));
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.balance);
    }

    for (const [currency, amount] of totals) {
        lines.push(`${totalLabel} (${currency}): ${formatMoney(round2(amount), currency)}`);
    }
    return lines.join('\n');
};
