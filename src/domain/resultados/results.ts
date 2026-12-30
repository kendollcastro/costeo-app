import { round2 } from '../../utils/currency';

export const PURCHASE_CATEGORIES = ['comida', 'bebida', 'limpieza', 'servicio', 'otro', 'personal'] as const;
export type PurchaseCategory = (typeof PURCHASE_CATEGORIES)[number];
/** Grupos de la barra "de cada ₡100". */
export type SpendGroup = 'comida' | 'bebida' | 'limpieza' | 'planilla' | 'fijos' | 'otro' | 'sin';
export const SPEND_GROUPS: readonly SpendGroup[] = ['comida', 'bebida', 'limpieza', 'planilla', 'fijos', 'otro', 'sin'];

export interface ResultDoc {
    key: string;
    vendor_key: string;
    vendor: string;
    number: string;
    date: string;
    currency: 'CRC' | 'USD';
    /** Negativo en notas de crédito. */
    total: number;
    /** 'manual': compra sin factura electrónica, anotada a mano. */
    kind: 'credito' | 'contado' | 'nota' | 'manual';
    vendor_category: PurchaseCategory | null;
    doc_category: PurchaseCategory | null;
}

export interface ResultExpense {
    id: string;
    concept: string;
    currency: 'CRC' | 'USD';
    amount: number | null;
    frequency: 'mensual' | 'quincenal' | 'semanal' | 'unico' | 'variable';
}

export interface ResultsData {
    sales: { month: string; net: number; internal: number; last_day: string }[];
    docs: ResultDoc[];
    expenses: ResultExpense[];
    expense_payments: { month: string; expense_id: string; amount: number }[];
    costs: { month: string; key: string; amount: number }[];
    commissions: { month: string; amount: number }[];
    mail_from: string | null;
    /** Última vez que el correo respondió bien. */
    mail_checked?: { at: string | null; failing: boolean } | null;
}

export interface VendorSpend {
    key: string;
    name: string;
    /** Categoría del proveedor; las facturas sueltas pueden llevar otra. */
    category: PurchaseCategory | null;
    group: SpendGroup;
    total: number;
    byGroup: Partial<Record<SpendGroup, number>>;
    docs: ResultDoc[];
}

/** De dónde salió el monto del gasto: escrito para el mes, pagado, o fijo de todos los meses. */
export type CostSource = 'month' | 'paid' | 'default' | null;
export interface ExpenseLine { expense: ResultExpense; amount: number | null; source: CostSource }

export interface MonthResult {
    month: string;
    income: number;
    internal: number;
    lastDay: string | null;
    groups: Record<SpendGroup, number>;
    spent: number;
    left: number;
    vendors: VendorSpend[];
    /** Compras marcadas como ajenas al restaurante. No suman. */
    personal: number;
    commissions: number;
    payroll: number | null;
    expenses: ExpenseLine[];
    rate: number | null;
    missing: { payroll: boolean; expenses: string[]; rate: boolean; unsorted: number; mailFrom: string | null };
}

export const docCategory = (doc: ResultDoc): PurchaseCategory | null => doc.doc_category ?? doc.vendor_category;

const GROUP_OF: Record<Exclude<PurchaseCategory, 'personal'>, SpendGroup> = {
    comida: 'comida', bebida: 'bebida', limpieza: 'limpieza', servicio: 'fijos', otro: 'otro',
};
export const groupOf = (doc: ResultDoc): SpendGroup | null => {
    const category = docCategory(doc);
    return category === null ? 'sin' : category === 'personal' ? null : GROUP_OF[category];
};

/** El tipo de cambio del mes o, si no se escribió, el último anterior. */
export const rateFor = (data: ResultsData, month: string): number | null =>
    data.costs.filter(cost => cost.key === 'dolar' && cost.month <= month)
        .sort((a, b) => b.month.localeCompare(a.month))[0]?.amount ?? null;

export const defaultAmount = (expense: ResultExpense): number | null => {
    if (expense.amount === null) return null;
    if (expense.frequency === 'mensual') return expense.amount;
    if (expense.frequency === 'quincenal') return expense.amount * 2;
    if (expense.frequency === 'semanal') return round2((expense.amount * 52) / 12);
    return null;
};

const expenseLine = (data: ResultsData, month: string, expense: ResultExpense): ExpenseLine => {
    const typed = data.costs.find(cost => cost.month === month && cost.key === expense.id);
    if (typed) return { expense, amount: typed.amount, source: 'month' };
    const paid = data.expense_payments.find(row => row.month === month && row.expense_id === expense.id);
    if (paid) return { expense, amount: paid.amount, source: 'paid' };
    const usual = defaultAmount(expense);
    return { expense, amount: usual, source: usual === null ? null : 'default' };
};

export const buildMonth = (data: ResultsData, month: string): MonthResult => {
    const sale = data.sales.find(row => row.month === month);
    const rate = rateFor(data, month);
    const groups = Object.fromEntries(SPEND_GROUPS.map(group => [group, 0])) as Record<SpendGroup, number>;
    let rateMissing = false;
    let personal = 0;
    const colones = (amount: number, currency: 'CRC' | 'USD'): number => {
        if (currency === 'CRC') return amount;
        if (rate === null) { rateMissing = true; return 0; }
        return amount * rate;
    };

    const vendors = new Map<string, VendorSpend>();
    for (const doc of data.docs) {
        if (doc.date.slice(0, 7) !== month) continue;
        const amount = colones(doc.total, doc.currency);
        const entry: VendorSpend = vendors.get(doc.vendor_key)
            ?? { key: doc.vendor_key, name: doc.vendor, category: doc.vendor_category, group: 'sin', total: 0, docs: [], byGroup: {} };
        entry.docs.push(doc);
        vendors.set(doc.vendor_key, entry);
        const group = groupOf(doc);
        if (group === null) { personal += amount; continue; }
        groups[group] += amount;
        entry.total += amount;
        entry.byGroup[group] = (entry.byGroup[group] ?? 0) + amount;
    }

    const expenses = data.expenses
        .map(expense => expenseLine(data, month, expense))
        .filter(line => line.expense.frequency !== 'unico' || line.amount !== null);
    for (const line of expenses) groups.fijos += line.amount === null ? 0 : colones(line.amount, line.expense.currency);

    const payroll = data.costs.find(cost => cost.month === month && cost.key === 'planilla')?.amount ?? null;
    groups.planilla = payroll ?? 0;
    const commissions = data.commissions.find(row => row.month === month)?.amount ?? 0;
    groups.otro += commissions;

    const list = [...vendors.values()].map((entry): VendorSpend => ({
        ...entry,
        total: round2(entry.total),
        // El color de la barra es el de la categoría donde más se le compró.
        group: SPEND_GROUPS.filter(group => entry.byGroup[group] !== undefined).sort((a, b) => entry.byGroup[b]! - entry.byGroup[a]!)[0] ?? 'sin',
    })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    for (const group of SPEND_GROUPS) groups[group] = round2(groups[group]);

    const income = sale ? round2(sale.net - sale.internal) : 0;
    const spent = round2(SPEND_GROUPS.reduce((sum, group) => sum + groups[group], 0));
    return {
        month, income, internal: sale?.internal ?? 0, lastDay: sale?.last_day ?? null,
        groups, spent, left: round2(income - spent), vendors: list, personal: round2(personal), commissions, payroll, expenses, rate,
        missing: {
            payroll: payroll === null,
            expenses: expenses.filter(line => line.amount === null).map(line => line.expense.concept),
            rate: rateMissing,
            unsorted: list.filter(vendor => vendor.docs.some(doc => docCategory(doc) === null)).length,
            mailFrom: data.mail_from && month <= data.mail_from.slice(0, 7) ? data.mail_from : null,
        },
    };
};

/** Colones de cada ₡100 que entraron. Sin ventas no hay cuenta. */
export const perHundred = (amount: number, income: number): number | null =>
    income > 0 ? Math.round((amount / income) * 100) : null;

export const isPartial = (result: MonthResult): boolean => {
    const { payroll, expenses, rate, unsorted, mailFrom } = result.missing;
    return payroll || expenses.length > 0 || rate || unsorted > 0 || mailFrom !== null;
};

/** Meses con datos, del más viejo al más nuevo, máximo seis. */
export const monthsWithData = (data: ResultsData, current: string): string[] => {
    const all = new Set([current, ...data.sales.map(row => row.month)]);
    return [...all].filter(month => month <= current).sort().slice(-6);
};

/** Meta de comida y bebida de las recetas: 33 % de lo vendido. */
export const FOOD_TARGET = 0.33;

export interface DailyLine { key: string; concept: string; amount: number; perDay: number }
export interface DailyCost {
    days: number;
    lines: DailyLine[];
    /** Planilla y gastos fijos del mes completo entre los días del mes. Sin comida ni bebida. */
    perDay: number;
    /** Promedio vendido en los días que ya pasaron. */
    soldPerDay: number | null;
    foodShare: number | null;
    /** Venta diaria para no perder con las compras de este mes. Nulo si las compras se comen todo. */
    neededNow: number | null;
    neededTarget: number;
}

/** Cuánto cuesta abrir cada día. `labels` pone el nombre a lo que no es un gasto anotado. */
export const dailyCost = (result: MonthResult, labels: { payroll: string; services: string }): DailyCost => {
    const [year, month] = result.month.split('-').map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const lines = [
        { key: 'planilla', concept: labels.payroll, amount: result.payroll ?? 0 },
        ...result.expenses.map(({ expense, amount }) => ({
            key: expense.id, concept: expense.concept, amount: (amount ?? 0) * (expense.currency === 'USD' ? result.rate ?? 0 : 1),
        })),
    ];
    const listed = lines.reduce((sum, line) => sum + line.amount, 0);
    const total = result.groups.planilla + result.groups.fijos;
    lines.push({ key: 'servicios', concept: labels.services, amount: total - listed });
    const perDay = total / days;
    const passed = result.lastDay ? Number(result.lastDay.slice(8, 10)) : 0;
    const foodShare = result.income > 0 ? (result.groups.comida + result.groups.bebida) / result.income : null;
    return {
        days,
        lines: lines.filter(line => Math.abs(line.amount) >= 0.5).map(line => ({ ...line, amount: round2(line.amount), perDay: round2(line.amount / days) })).sort((a, b) => b.amount - a.amount),
        perDay: round2(perDay),
        soldPerDay: passed > 0 ? round2(result.income / passed) : null,
        foodShare,
        neededNow: foodShare !== null && foodShare < 0.95 ? round2(perDay / (1 - foodShare)) : null,
        neededTarget: round2(perDay / (1 - FOOD_TARGET)),
    };
};

/** Facturas del mismo monto y fechas cercanas: quizá la compra ya llegó por correo. */
export const similarPurchases = (docs: ResultDoc[], date: string, amount: number): ResultDoc[] => {
    const at = Date.parse(date);
    return docs.filter(doc => doc.currency === 'CRC' && doc.kind !== 'nota' && Math.abs(doc.total - amount) <= 1 && Math.abs(Date.parse(doc.date) - at) <= 3 * 86400000);
};
