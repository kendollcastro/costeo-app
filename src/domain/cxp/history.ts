import type { Currency, PayMethod, VendorBillRow, VendorPayment } from '../../types';
import { round2 } from '../../utils/currency';
import { parseLocaleNumber } from '../../utils/localeNumber';
import { shiftMonth } from './openList';

export interface PaymentAllocation {
    payment_id: string;
    bill_id: string;
    amount: number;
}

export interface CoveredBill {
    billId: string;
    /** Lo que este depósito le abonó a la factura. */
    amount: number;
    /** null si la factura ya no está en la lista. */
    bill: VendorBillRow | null;
}

/**
 * Un depósito como lo ve el banco. La base guarda un pago por factura cuando
 * viene de la hoja: aquí se juntan las partes.
 */
export interface Deposit {
    key: string;
    vendorId: string;
    paidDate: string;
    method: PayMethod;
    reference: string;
    currency: Currency;
    voided: boolean;
    amount: number;
    parts: VendorPayment[];
    bills: CoveredBill[];
}

const cleanReference = (reference: string): string => reference.trim().replace(/\s+/g, ' ');

const sum = <T>(rows: readonly T[], value: (row: T) => number): number =>
    round2(rows.reduce((total, row) => total + value(row), 0));

/**
 * Junta por proveedor, día, forma de pago y referencia. Una parte anulada
 * nunca se suma con las vigentes, ni colones con dólares.
 */
export const groupDeposits = (
    payments: readonly VendorPayment[],
    allocations: readonly PaymentAllocation[],
    bills: readonly VendorBillRow[]
): Deposit[] => {
    const billsById = new Map(bills.map(bill => [bill.id, bill]));
    const byPayment = new Map<string, PaymentAllocation[]>();
    for (const allocation of allocations) {
        const own = byPayment.get(allocation.payment_id);
        if (own) own.push(allocation);
        else byPayment.set(allocation.payment_id, [allocation]);
    }

    const deposits = new Map<string, Deposit>();
    for (const payment of payments) {
        const applied = byPayment.get(payment.id) ?? [];
        const currency = applied.map(row => billsById.get(row.bill_id)?.currency).find(Boolean) ?? 'CRC';
        const reference = cleanReference(payment.reference);
        const voided = payment.voided_at !== null;
        const paidDate = payment.paid_date ?? '';
        const key = [payment.vendor_id, paidDate, payment.method, reference.toLowerCase(), currency, voided ? 'x' : ''].join('|');
        let deposit = deposits.get(key);
        if (!deposit) {
            deposit = { key, vendorId: payment.vendor_id, paidDate, method: payment.method, reference, currency, voided, amount: 0, parts: [], bills: [] };
            deposits.set(key, deposit);
        }
        deposit.parts.push(payment);
        deposit.amount = round2(deposit.amount + payment.amount);
        for (const row of applied) {
            const covered = deposit.bills.find(item => item.billId === row.bill_id);
            if (covered) covered.amount = round2(covered.amount + row.amount);
            else deposit.bills.push({ billId: row.bill_id, amount: row.amount, bill: billsById.get(row.bill_id) ?? null });
        }
    }
    for (const deposit of deposits.values()) {
        deposit.bills.sort((a, b) =>
            (a.bill?.issue_date ?? '').localeCompare(b.bill?.issue_date ?? '')
            || (a.bill?.invoice_number ?? '').localeCompare(b.bill?.invoice_number ?? ''));
        // Las partes van en el mismo orden que sus facturas.
        const position = (part: VendorPayment) => {
            const first = byPayment.get(part.id)?.[0]?.bill_id;
            return deposit.bills.findIndex(item => item.billId === first);
        };
        deposit.parts.sort((a, b) => position(a) - position(b));
    }
    return [...deposits.values()].sort((a, b) =>
        b.paidDate.localeCompare(a.paidDate) || Number(a.voided) - Number(b.voided) || b.amount - a.amount);
};

export type Totals = Record<Currency, number>;

/** Lo anulado no cuenta como pagado. */
export const depositTotals = (deposits: readonly Deposit[]): Totals => {
    const live = deposits.filter(deposit => !deposit.voided);
    const total = (currency: Currency) => sum(live.filter(deposit => deposit.currency === currency), deposit => deposit.amount);
    return { CRC: total('CRC'), USD: total('USD') };
};

export interface DepositDay {
    day: string;
    deposits: Deposit[];
    totals: Totals;
}

/** Respeta el orden en que vienen (lo más nuevo arriba). */
export const groupByDay = (deposits: readonly Deposit[]): DepositDay[] => {
    const days = new Map<string, Deposit[]>();
    for (const deposit of deposits) days.set(deposit.paidDate, [...(days.get(deposit.paidDate) ?? []), deposit]);
    return [...days].map(([day, own]) => ({ day, deposits: own, totals: depositTotals(own) }));
};

export interface HistoryFilter {
    month?: string;
    vendorId?: string;
    method?: PayMethod | '';
}

export const filterDeposits = (deposits: readonly Deposit[], filter: HistoryFilter): Deposit[] =>
    deposits.filter(deposit =>
        (!filter.month || deposit.paidDate.slice(0, 7) === filter.month)
        && (!filter.vendorId || deposit.vendorId === filter.vendorId)
        && (!filter.method || deposit.method === filter.method));

export interface Bar<K extends string = string> {
    key: K;
    total: number;
    count: number;
}

const barsBy = <K extends string>(deposits: readonly Deposit[], currency: Currency, key: (deposit: Deposit) => K): Bar<K>[] => {
    const bars = new Map<K, Bar<K>>();
    for (const deposit of deposits) {
        if (deposit.voided || deposit.currency !== currency) continue;
        const id = key(deposit);
        const bar = bars.get(id) ?? { key: id, total: 0, count: 0 };
        bars.set(id, { key: id, total: round2(bar.total + deposit.amount), count: bar.count + 1 });
    }
    return [...bars.values()].sort((a, b) => b.total - a.total);
};

export const vendorBars = (deposits: readonly Deposit[], currency: Currency): Bar[] =>
    barsBy(deposits, currency, deposit => deposit.vendorId);

export const methodBars = (deposits: readonly Deposit[], currency: Currency): Bar<PayMethod>[] =>
    barsBy(deposits, currency, deposit => deposit.method);

/** `size` meses seguidos hasta el actual; si se mira uno más viejo, se corre hasta incluirlo. */
export const monthBars = (
    deposits: readonly Deposit[], currency: Currency, currentMonth: string, selected: string, size = 6
): Bar[] => {
    const first = shiftMonth(currentMonth, 1 - size);
    const start = selected < first ? selected : first;
    const totals = new Map(barsBy(deposits, currency, deposit => deposit.paidDate.slice(0, 7)).map(bar => [bar.key, bar]));
    return Array.from({ length: size }, (_, index) => {
        const key = shiftMonth(start, index);
        return totals.get(key) ?? { key, total: 0, count: 0 };
    });
};

export interface BillPayment {
    deposit: Deposit;
    amount: number;
}

/** Qué depósitos vigentes cubrieron cada factura, del más viejo al más nuevo. */
export const paymentsByBill = (deposits: readonly Deposit[]): Map<string, BillPayment[]> => {
    const map = new Map<string, BillPayment[]>();
    for (const deposit of deposits) {
        if (deposit.voided) continue;
        for (const { billId, amount } of deposit.bills) map.set(billId, [...(map.get(billId) ?? []), { deposit, amount }]);
    }
    for (const rows of map.values()) rows.sort((a, b) => a.deposit.paidDate.localeCompare(b.deposit.paidDate));
    return map;
};

export interface ClosedBill {
    bill: VendorBillRow;
    payments: BillPayment[];
    /** Día del último pago; si no tuvo pagos (nota de crédito o anulada), el de emisión. */
    closedOn: string;
}

export const closedBills = (bills: readonly VendorBillRow[], deposits: readonly Deposit[]): ClosedBill[] => {
    const payments = paymentsByBill(deposits);
    return bills
        .filter(bill => bill.state === 'pagada' || bill.state === 'anulada')
        .map(bill => {
            const own = payments.get(bill.id) ?? [];
            return { bill, payments: own, closedOn: own.at(-1)?.deposit.paidDate || bill.issue_date };
        })
        .sort((a, b) =>
            Number(a.bill.state === 'anulada') - Number(b.bill.state === 'anulada')
            || b.closedOn.localeCompare(a.closedOn)
            || a.bill.vendor_name.localeCompare(b.bill.vendor_name)
            || b.bill.issue_date.localeCompare(a.bill.issue_date));
};

/** Nombre del PDF: fecha primero para que queden en orden, y solo letras seguras. */
export const paymentFileName = (day: string, name: string): string =>
    `${day || 'sin fecha'} ${name}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);

// ---------- Buscador ----------

const normalize = (text: string): string =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** "300.000", "300000" y "₡300 000" son lo mismo. Sin decimales, no importan los céntimos. */
const amountMatcher = (query: string): ((amount: number) => boolean) => {
    if (!/^[₡$\s]*\d[\d\s.,]*$/.test(query)) return () => false;
    const text = parseLocaleNumber(query, true);
    if (text === '') return () => false;
    const value = Number(text);
    return text.includes('.')
        ? amount => Math.abs(amount - value) < 0.005
        : amount => Math.trunc(amount) === value || Math.round(amount) === value;
};

/** Cada palabra debe aparecer en algún dato: "gas 300.000" junta proveedor y monto. */
const matches = (query: string, texts: readonly string[], amounts: readonly number[]): boolean => {
    const clean = query.trim();
    if (!clean) return true;
    const haystack = texts.map(normalize);
    const hit = (term: string): boolean => {
        const isAmount = amountMatcher(term);
        return haystack.some(text => text.includes(normalize(term))) || amounts.some(isAmount);
    };
    return hit(clean) || clean.split(/\s+/).every(hit);
};

export const searchDeposits = (deposits: readonly Deposit[], query: string, vendorName: (id: string) => string): Deposit[] =>
    deposits.filter(deposit => matches(
        query,
        [vendorName(deposit.vendorId), deposit.reference, ...deposit.bills.map(item => item.bill?.invoice_number ?? '')],
        [deposit.amount, ...deposit.parts.map(part => part.amount), ...deposit.bills.flatMap(item => [item.amount, item.bill?.total ?? item.amount])]
    ));

export const searchClosedBills = (rows: readonly ClosedBill[], query: string, vendorName: (id: string) => string): ClosedBill[] =>
    rows.filter(({ bill, payments }) => matches(
        query,
        [vendorName(bill.vendor_id), bill.invoice_number, ...payments.map(item => item.deposit.reference)],
        [bill.total, ...payments.flatMap(item => [item.amount, item.deposit.amount])]
    ));
