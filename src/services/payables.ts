import type { PaymentAllocation } from '../domain/cxp/history';
import { supabase } from './supabase';
import type {
    BillState,
    Currency,
    FixedExpense,
    FixedExpensePayment,
    PayMethod,
    Vendor,
    VendorBill,
    VendorBillRow,
    VendorCredit,
    VendorPayment,
    VendorPaymentInfo,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

type Row = Record<string, unknown>;

const PAGE_SIZE = 1000;
const MAX_PAGES = 200;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown, fallback = ''): string =>
    typeof value === 'string' ? value : value == null ? fallback : String(value);

const asNullableString = (value: unknown): string | null =>
    value == null || value === '' ? null : String(value);

const asNumber = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

const asNullableNumber = (value: unknown): number | null =>
    value == null ? null : asNumber(value);

const asCurrency = (value: unknown): Currency => (value === 'USD' ? 'USD' : 'CRC');

const PAY_METHODS: readonly PayMethod[] = ['transferencia', 'sinpe', 'efectivo', 'tarjeta', 'otro'];

const asPayMethod = (value: unknown): PayMethod =>
    (PAY_METHODS as readonly string[]).includes(asString(value)) ? (value as PayMethod) : 'transferencia';

const BILL_STATES: readonly BillState[] = ['pagada', 'vencida', 'vence_pronto', 'por_vencer', 'anulada'];

const asBillState = (value: unknown): BillState =>
    (BILL_STATES as readonly string[]).includes(asString(value)) ? (value as BillState) : 'por_vencer';

export const mapVendor = (row: Row): Vendor => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    name: asString(row.name),
    legal_name: asString(row.legal_name),
    tax_id: asString(row.tax_id),
    credit_days: asNumber(row.credit_days),
    supplies: asString(row.supplies),
    contact: asString(row.contact),
    active: row.active !== false,
    notes: asString(row.notes),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapVendorPaymentInfo = (row: Row): VendorPaymentInfo => ({
    vendor_id: asString(row.vendor_id),
    method: asPayMethod(row.method),
    phone: asString(row.phone),
    email: asString(row.email),
    sinpe: asString(row.sinpe),
    sinpe_name: asString(row.sinpe_name),
    bank: asString(row.bank),
    iban_crc: asString(row.iban_crc),
    iban_usd: asString(row.iban_usd),
    account_name: asString(row.account_name),
    holder_id: asString(row.holder_id),
    notes: asString(row.notes),
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapVendorBillRow = (row: Row): VendorBillRow => ({
    id: asString(row.id),
    vendor_id: asString(row.vendor_id),
    vendor_name: asString(row.vendor_name),
    hacienda_key: asNullableString(row.hacienda_key),
    invoice_number: asString(row.invoice_number),
    issue_date: asString(row.issue_date).slice(0, 10),
    due_date: asString(row.due_date).slice(0, 10),
    currency: asCurrency(row.currency),
    total: asNumber(row.total),
    credits: asNumber(row.credits),
    paid: asNumber(row.paid),
    balance: asNumber(row.balance),
    state: asBillState(row.state),
    days_left: asNumber(row.days_left),
    approved_at: asNullableString(row.approved_at),
    approved_by_name: asString(row.approved_by_name),
    invu_po: asString(row.invu_po),
    in_folder: row.in_folder === true,
    notes: asString(row.notes),
    source: row.source === 'correo' || row.source === 'hoja' ? row.source : 'manual',
    created_by: asNullableString(row.created_by),
    void_reason: asString(row.void_reason),
});

export const mapVendorBill = (row: Row): VendorBill => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    vendor_id: asString(row.vendor_id),
    hacienda_key: asNullableString(row.hacienda_key),
    invoice_number: asString(row.invoice_number),
    issue_date: asString(row.issue_date).slice(0, 10),
    due_date: asString(row.due_date).slice(0, 10),
    currency: asCurrency(row.currency),
    total: asNumber(row.total),
    invu_po: asString(row.invu_po),
    in_folder: row.in_folder === true,
    notes: asString(row.notes),
    source: row.source === 'correo' || row.source === 'hoja' ? row.source : 'manual',
    approved_by: asNullableString(row.approved_by),
    approved_by_name: asString(row.approved_by_name),
    approved_at: asNullableString(row.approved_at),
    voided_at: asNullableString(row.voided_at),
    void_reason: asString(row.void_reason),
    created_by: asNullableString(row.created_by),
    created_by_name: asString(row.created_by_name),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapVendorPayment = (row: Row): VendorPayment => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    vendor_id: asString(row.vendor_id),
    paid_date: asNullableString(row.paid_date)?.slice(0, 10) ?? null,
    method: asPayMethod(row.method),
    amount: asNumber(row.amount),
    reference: asString(row.reference),
    notes: asString(row.notes),
    voided_at: asNullableString(row.voided_at),
    void_reason: asString(row.void_reason),
    created_by: asNullableString(row.created_by),
    created_by_name: asString(row.created_by_name),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapVendorCredit = (row: Row): VendorCredit => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    vendor_id: asString(row.vendor_id),
    bill_id: asNullableString(row.bill_id),
    hacienda_key: asNullableString(row.hacienda_key),
    credit_number: asString(row.credit_number),
    issue_date: asString(row.issue_date).slice(0, 10),
    amount: asNumber(row.amount),
    notes: asString(row.notes),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapFixedExpense = (row: Row): FixedExpense => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    concept: asString(row.concept),
    payee: asString(row.payee),
    currency: asCurrency(row.currency),
    amount: asNullableNumber(row.amount),
    frequency: (['mensual', 'quincenal', 'semanal', 'unico', 'variable'] as const)
        .includes(asString(row.frequency) as never)
        ? (row.frequency as FixedExpense['frequency'])
        : 'mensual',
    pay_day: asString(row.pay_day),
    active: row.active !== false,
    notes: asString(row.notes),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapFixedExpensePayment = (row: Row): FixedExpensePayment => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    expense_id: asString(row.expense_id),
    period: asString(row.period).slice(0, 10),
    paid_date: asString(row.paid_date).slice(0, 10),
    amount: asNumber(row.amount),
    method: asPayMethod(row.method),
    reference: asString(row.reference),
    notes: asString(row.notes),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

const paginate = async (
    build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<Row[]> => {
    const all: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await build(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        all.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return all;
};

// ---------- RPC ----------

export type BillScope = 'open' | 'paid' | 'all';

export const listVendorBills = async (
    clientId: string,
    scope: BillScope = 'open'
): Promise<VendorBillRow[]> => {
    const { data, error } = await db().rpc('list_vendor_bills', {
        p_client_id: clientId,
        p_scope: scope,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapVendorBillRow);
};

export const approveVendorBills = async (ids: string[], approve: boolean): Promise<number> => {
    const { data, error } = await db().rpc('approve_vendor_bills', {
        p_ids: ids,
        p_approve: approve,
    });
    if (error) throw new Error(error.message);
    return asNumber(data);
};

export interface VendorAllocation {
    bill_id: string;
    amount: number;
}

export interface RegisterVendorPaymentInput {
    client_id: string;
    vendor_id: string;
    date: string;
    method: PayMethod;
    reference: string;
    notes: string;
    allocations: VendorAllocation[];
}

export const registerVendorPayment = async (input: RegisterVendorPaymentInput): Promise<string> => {
    const { data, error } = await db().rpc('register_vendor_payment', {
        p_client_id: input.client_id,
        p_vendor_id: input.vendor_id,
        p_date: input.date,
        p_method: input.method,
        p_reference: input.reference,
        p_notes: input.notes,
        p_allocations: input.allocations,
    });
    if (error) throw new Error(error.message);
    return asString(data);
};

export const voidVendorPayment = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('void_vendor_payment', { p_id: id, p_reason: reason });
    if (error) throw new Error(error.message);
};

export const voidVendorBill = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('void_vendor_bill', { p_id: id, p_reason: reason });
    if (error) throw new Error(error.message);
};

export const applyVendorCredit = async (creditId: string, billId: string | null): Promise<void> => {
    const { error } = await db().rpc('apply_vendor_credit', {
        p_credit_id: creditId,
        p_bill_id: billId,
    });
    if (error) throw new Error(error.message);
};

// ---------- Lectura/alta directa ----------

export const getVendors = async (clientId: string): Promise<Vendor[]> => {
    const rows = await paginate((from, to) => db()
        .from('vendors')
        .select('*')
        .eq('client_id', clientId)
        .order('name', { ascending: true })
        .range(from, to));
    return rows.map(mapVendor);
};

export const createVendor = async (
    clientId: string,
    input: Partial<Omit<Vendor, 'id' | 'client_id'>> & { name: string }
): Promise<Vendor> => {
    const { data, error } = await db()
        .from('vendors')
        .insert({
            client_id: clientId,
            name: input.name.trim(),
            legal_name: input.legal_name?.trim() ?? '',
            tax_id: input.tax_id?.trim() ?? '',
            credit_days: input.credit_days ?? 0,
            supplies: input.supplies?.trim() ?? '',
            contact: input.contact?.trim() ?? '',
            active: input.active ?? true,
            notes: input.notes?.trim() ?? '',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapVendor((data ?? {}) as Row);
};

export const updateVendor = async (
    id: string,
    patch: Partial<Omit<Vendor, 'id' | 'client_id' | 'created_at'>>
): Promise<Vendor> => {
    const payload: Row = {};
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.legal_name !== undefined) payload.legal_name = patch.legal_name.trim();
    if (patch.tax_id !== undefined) payload.tax_id = patch.tax_id.trim();
    if (patch.credit_days !== undefined) payload.credit_days = patch.credit_days;
    if (patch.supplies !== undefined) payload.supplies = patch.supplies.trim();
    if (patch.contact !== undefined) payload.contact = patch.contact.trim();
    if (patch.active !== undefined) payload.active = patch.active;
    if (patch.notes !== undefined) payload.notes = patch.notes.trim();
    const { data, error } = await db()
        .from('vendors')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapVendor((data ?? {}) as Row);
};

/**
 * Datos bancarios de un proveedor. SOLO con payables.manage: la RLS también
 * lo impide, pero el frontend ni siquiera debe pedirlos sin ese permiso.
 */
export const getVendorPaymentInfo = async (
    vendorId: string
): Promise<VendorPaymentInfo | null> => {
    const { data, error } = await db()
        .from('vendor_payment_info')
        .select('*')
        .eq('vendor_id', vendorId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapVendorPaymentInfo(data as Row) : null;
};

export type VendorPaymentInfoInput = Omit<VendorPaymentInfo, 'updated_at'>;

export const saveVendorPaymentInfo = async (
    input: VendorPaymentInfoInput
): Promise<VendorPaymentInfo> => {
    const { data, error } = await db()
        .from('vendor_payment_info')
        .upsert({
            vendor_id: input.vendor_id,
            method: input.method,
            phone: input.phone,
            email: input.email,
            sinpe: input.sinpe,
            sinpe_name: input.sinpe_name,
            bank: input.bank,
            iban_crc: input.iban_crc,
            iban_usd: input.iban_usd,
            account_name: input.account_name,
            holder_id: input.holder_id,
            notes: input.notes,
        }, { onConflict: 'vendor_id' })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapVendorPaymentInfo((data ?? {}) as Row);
};

export interface NewVendorBillInput {
    client_id: string;
    vendor_id: string;
    invoice_number: string;
    issue_date: string;
    due_date: string;
    currency: Currency;
    total: number;
    hacienda_key: string | null;
    invu_po: string;
    in_folder: boolean;
    notes: string;
}

export const createVendorBill = async (input: NewVendorBillInput): Promise<VendorBill> => {
    const { data, error } = await db()
        .from('vendor_bills')
        .insert({
            client_id: input.client_id,
            vendor_id: input.vendor_id,
            invoice_number: input.invoice_number.trim(),
            issue_date: input.issue_date,
            due_date: input.due_date,
            currency: input.currency,
            total: input.total,
            hacienda_key: input.hacienda_key?.trim() || null,
            invu_po: input.invu_po.trim(),
            in_folder: input.in_folder,
            notes: input.notes.trim(),
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapVendorBill((data ?? {}) as Row);
};

export const getVendorPayments = async (
    clientId: string,
    fromDay: string,
    toDay: string
): Promise<VendorPayment[]> => {
    const rows = await paginate((from, to) => db()
        .from('vendor_payments')
        .select('*')
        .eq('client_id', clientId)
        .gte('paid_date', fromDay)
        .lte('paid_date', toDay)
        .order('paid_date', { ascending: false })
        .order('id')
        .range(from, to));
    return rows.map(mapVendorPayment);
};

/** Qué factura cubrió cada pago. */
export const getVendorAllocations = async (clientId: string): Promise<PaymentAllocation[]> => {
    const rows = await paginate((from, to) => db()
        .from('vendor_payment_allocations')
        .select('payment_id, bill_id, amount')
        .eq('client_id', clientId)
        .order('payment_id')
        .order('bill_id')
        .range(from, to));
    return rows.map(row => ({
        payment_id: asString(row.payment_id),
        bill_id: asString(row.bill_id),
        amount: asNumber(row.amount),
    }));
};

export const getVendorCredits = async (clientId: string): Promise<VendorCredit[]> => {
    const rows = await paginate((from, to) => db()
        .from('vendor_credits')
        .select('*')
        .eq('client_id', clientId)
        .order('issue_date', { ascending: false })
        .range(from, to));
    return rows.map(mapVendorCredit);
};

export interface NewVendorCreditInput {
    client_id: string;
    vendor_id: string;
    credit_number: string;
    issue_date: string;
    amount: number;
    hacienda_key: string | null;
    notes: string;
}

/**
 * La nota de crédito se inserta SIN bill_id (la base no lo permite); se aplica
 * después con apply_vendor_credit().
 */
export const createVendorCredit = async (input: NewVendorCreditInput): Promise<VendorCredit> => {
    const { data, error } = await db()
        .from('vendor_credits')
        .insert({
            client_id: input.client_id,
            vendor_id: input.vendor_id,
            credit_number: input.credit_number.trim(),
            issue_date: input.issue_date,
            amount: input.amount,
            hacienda_key: input.hacienda_key?.trim() || null,
            notes: input.notes.trim(),
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapVendorCredit((data ?? {}) as Row);
};

export const getFixedExpenses = async (clientId: string): Promise<FixedExpense[]> => {
    const rows = await paginate((from, to) => db()
        .from('fixed_expenses')
        .select('*')
        .eq('client_id', clientId)
        .order('concept', { ascending: true })
        .range(from, to));
    return rows.map(mapFixedExpense);
};

export const createFixedExpense = async (
    clientId: string,
    input: Omit<FixedExpense, 'id' | 'client_id' | 'created_at'>
): Promise<FixedExpense> => {
    const { data, error } = await db()
        .from('fixed_expenses')
        .insert({ client_id: clientId, ...input })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapFixedExpense((data ?? {}) as Row);
};

export const getFixedExpensePayments = async (
    clientId: string,
    fromDay: string,
    toDay: string
): Promise<FixedExpensePayment[]> => {
    const rows = await paginate((from, to) => db()
        .from('fixed_expense_payments')
        .select('*')
        .eq('client_id', clientId)
        .gte('period', fromDay)
        .lte('period', toDay)
        .range(from, to));
    return rows.map(mapFixedExpensePayment);
};

export interface RegisterFixedExpensePaymentInput {
    client_id: string;
    expense_id: string;
    period: string;
    paid_date: string;
    amount: number;
    method: PayMethod;
    reference: string;
    notes: string;
}

export const registerFixedExpensePayment = async (
    input: RegisterFixedExpensePaymentInput
): Promise<FixedExpensePayment> => {
    const { data, error } = await db()
        .from('fixed_expense_payments')
        .insert(input)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapFixedExpensePayment((data ?? {}) as Row);
};

export const deleteFixedExpensePayment = async (id: string): Promise<void> => {
    const { error } = await db().from('fixed_expense_payments').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

// ---------- Errores PAYABLE_* → mensajes claros ----------

const PAYABLE_ERROR_KEYS: Record<string, TranslationKey> = {
    PAYABLE_FORBIDDEN: 'payables.errors.forbidden',
    PAYABLE_SCOPE: 'payables.errors.scope',
    PAYABLE_NOTHING_SELECTED: 'payables.errors.nothingSelected',
    PAYABLE_OWN_BILL: 'payables.errors.ownBill',
    PAYABLE_NOT_OPEN: 'payables.errors.notOpen',
    PAYABLE_DATE: 'payables.errors.date',
    PAYABLE_METHOD: 'payables.errors.method',
    PAYABLE_AMOUNT: 'payables.errors.amount',
    PAYABLE_BILL: 'payables.errors.bill',
    PAYABLE_CURRENCY: 'payables.errors.currency',
    PAYABLE_OVERPAID: 'payables.errors.overpaid',
    PAYABLE_REASON: 'payables.errors.reason',
    PAYABLE_HAS_PAYMENTS: 'payables.errors.hasPayments',
    INBOX_DUPLICATE: 'payables.errors.inboxDuplicate',
    RECEIPT_TYPE: 'payables.errors.receiptType',
    RECEIPT_SIZE: 'payables.errors.receiptSize',
    RECEIPT_LIMIT: 'payables.errors.receiptLimit',
    RECEIPT_FILE: 'payables.errors.receiptFile',
};

export const payableErrorKey = (cause: unknown): TranslationKey => {
    const message = cause instanceof Error ? cause.message : String(cause ?? '');
    for (const [code, key] of Object.entries(PAYABLE_ERROR_KEYS)) {
        if (message.includes(code)) return key;
    }
    return 'payables.errors.generic';
};
