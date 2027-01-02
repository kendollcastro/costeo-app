import { supabase } from './supabase';
import type {
    Commission,
    CommissionOrderCandidate,
    CommissionPaymentData,
    CommissionPaidMethod,
    CommissionPayMethod,
    CommissionProvider,
    CommissionStatus,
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

const asPayMethod = (value: unknown): CommissionPayMethod | null =>
    value === 'sinpe' || value === 'transferencia' || value === 'efectivo'
        ? value
        : null;

const asPaidMethod = (value: unknown): CommissionPaidMethod | null => (value === 'canje' ? value : asPayMethod(value));

export const mapProviderRow = (row: Row): CommissionProvider => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    name: asString(row.name),
    company: asString(row.company),
    pct: asNumber(row.pct),
    active: row.active !== false,
    ...(asString(row.referral_code) ? { referral_code: asString(row.referral_code) } : {}),
    ...(row.accumulates === true ? { accumulates: true } : {}),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapPaymentDataRow = (row: Row): CommissionPaymentData => ({
    provider_id: asString(row.provider_id),
    method: asPayMethod(row.method) ?? 'sinpe',
    phone: asString(row.phone),
    email: asString(row.email),
    sinpe: asString(row.sinpe),
    sinpe_name: asString(row.sinpe_name),
    bank: asString(row.bank),
    iban: asString(row.iban),
    account_name: asString(row.account_name),
    holder_id: asString(row.holder_id),
    notes: asString(row.notes),
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

const COMMISSION_STATUSES: readonly CommissionStatus[] = ['pendiente', 'pagada', 'anulada'];

export const mapCommissionRow = (row: Row): Commission => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    provider_id: asString(row.provider_id),
    order_id: asString(row.order_id),
    num_cita: asString(row.num_cita),
    invoice: asString(row.invoice),
    day: asString(row.day).slice(0, 10),
    closed_time: asString(row.closed_time),
    table_name: asString(row.table_name),
    waiter: asString(row.waiter),
    group_name: asString(row.group_name),
    guests: asNumber(row.guests),
    total: asNumber(row.total),
    base: asNumber(row.base),
    pct: asNumber(row.pct),
    amount: asNumber(row.amount),
    due_date: asString(row.due_date).slice(0, 10),
    status: (COMMISSION_STATUSES as readonly string[]).includes(asString(row.status))
        ? (row.status as CommissionStatus)
        : 'pendiente',
    paid_date: asNullableString(row.paid_date)?.slice(0, 10) ?? null,
    paid_method: asPaidMethod(row.paid_method),
    paid_reference: asString(row.paid_reference),
    paid_by: asNullableString(row.paid_by),
    paid_by_name: asString(row.paid_by_name),
    payment_id: asNullableString(row.payment_id),
    void_reason: asString(row.void_reason),
    notes: asString(row.notes),
    created_by: asNullableString(row.created_by),
    created_by_name: asString(row.created_by_name),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapOrderCandidateRow = (row: Row): CommissionOrderCandidate => ({
    order_id: asString(row.order_id),
    num_cita: asString(row.num_cita),
    closed_time: asString(row.closed_time),
    invoice: asString(row.invoice),
    table_name: asString(row.table_name),
    waiter: asString(row.waiter),
    guests: asNumber(row.guests),
    total: asNumber(row.total),
    base: asNumber(row.base),
    registered_provider: asNullableString(row.registered_provider),
});

// ---------- Órdenes y registro (RPC) ----------

export const getCommissionOrders = async (
    clientId: string,
    day: string
): Promise<CommissionOrderCandidate[]> => {
    const { data, error } = await db().rpc('find_commission_orders', {
        p_client_id: clientId,
        p_day: day,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapOrderCandidateRow);
};

/** Una orden cerrada por su número de Invu, sea del día que sea; null si no está. */
export const findCommissionOrder = async (clientId: string, orderId: string): Promise<(CommissionOrderCandidate & { day: string }) | null> => {
    const { data, error } = await db().rpc('find_commission_order', { p_client_id: clientId, p_order_id: orderId });
    if (error) throw new Error(error.message);
    const row = ((data ?? []) as Row[])[0];
    return row ? { ...mapOrderCandidateRow(row), day: asString(row.day).slice(0, 10) } : null;
};

export interface RegisterCommissionInput {
    providerId: string;
    orderId: string;
    groupName: string;
    guests: number | null;
    notes: string;
}

export const registerCommission = async (
    input: RegisterCommissionInput
): Promise<Commission> => {
    const { data, error } = await db().rpc('register_commission', {
        p_provider_id: input.providerId,
        p_order_id: input.orderId,
        p_group_name: input.groupName,
        p_guests: input.guests,
        p_notes: input.notes,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    return mapCommissionRow((row ?? {}) as Row);
};

export const voidCommission = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('void_commission', {
        p_id: id,
        p_reason: reason,
    });
    if (error) throw new Error(error.message);
};

/** Ids de pendientes cuya base cambió en Invu, con la base actual. */
export const getChangedCommissions = async (
    clientId: string
): Promise<Map<string, number>> => {
    const { data, error } = await db().rpc('changed_commissions', {
        p_client_id: clientId,
    });
    if (error) throw new Error(error.message);
    const map = new Map<string, number>();
    for (const row of (data ?? []) as Row[]) {
        map.set(asString(row.id), asNumber(row.current_base));
    }
    return map;
};

/** Anota una transferencia que cubre una o varias comisiones. Devuelve el id del pago. */
export const payCommissions = async (
    ids: string[],
    date: string,
    method: CommissionPayMethod,
    reference: string
): Promise<string> => {
    const { data, error } = await db().rpc('pay_commissions', { p_ids: ids, p_date: date, p_method: method, p_reference: reference });
    if (error) throw new Error(error.message);
    return asString(data);
};

/** La orden cambió en Invu: vuelve a calcular el monto sin perder el martes. */
export const refreshCommission = async (id: string): Promise<void> => {
    const { error } = await db().rpc('refresh_commission', { p_id: id });
    if (error) throw new Error(error.message);
};

export const unmarkCommissionPaid = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('unmark_commission_paid', {
        p_id: id,
        p_reason: reason,
    });
    if (error) throw new Error(error.message);
};

// ---------- Lectura directa de comisiones ----------

export interface CommissionFilters {
    providerId?: string;
    status?: CommissionStatus;
    paymentId?: string;
    fromDay?: string;
    toDay?: string;
}

export const getCommissions = async (
    clientId: string,
    filters: CommissionFilters = {}
): Promise<Commission[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        let query = db()
            .from('commissions')
            .select('*')
            .eq('client_id', clientId);
        if (filters.providerId) query = query.eq('provider_id', filters.providerId);
        if (filters.status) query = query.eq('status', filters.status);
        if (filters.paymentId) query = query.eq('payment_id', filters.paymentId);
        if (filters.fromDay) query = query.gte('day', filters.fromDay);
        if (filters.toDay) query = query.lte('day', filters.toDay);
        const { data, error } = await query
            .order('day', { ascending: false })
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapCommissionRow);
};

// ---------- Proveedores y datos de pago ----------

export const getProviders = async (clientId: string): Promise<CommissionProvider[]> => {
    const { data, error } = await db()
        .from('commission_providers')
        .select('*')
        .eq('client_id', clientId)
        .order('name', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapProviderRow);
};

export const createProvider = async (
    clientId: string,
    input: { name: string; company: string }
): Promise<CommissionProvider> => {
    const { data, error } = await db()
        .from('commission_providers')
        .insert({
            client_id: clientId,
            name: input.name.trim(),
            company: input.company.trim(),
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapProviderRow((data ?? {}) as Row);
};

export const updateProvider = async (
    id: string,
    patch: Partial<{ name: string; company: string; pct: number; active: boolean }>
): Promise<CommissionProvider> => {
    const payload: Row = {};
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.company !== undefined) payload.company = patch.company.trim();
    if (patch.pct !== undefined) payload.pct = patch.pct;
    if (patch.active !== undefined) payload.active = patch.active;
    const { data, error } = await db()
        .from('commission_providers')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapProviderRow((data ?? {}) as Row);
};

/**
 * Datos de pago de un proveedor. SOLO debe llamarse con commissions.pay:
 * la RLS también lo impide, pero el frontend ni siquiera debe pedirlos.
 */
export const getProviderPayment = async (
    providerId: string
): Promise<CommissionPaymentData | null> => {
    const { data, error } = await db()
        .from('commission_provider_payment')
        .select('*')
        .eq('provider_id', providerId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapPaymentDataRow(data as Row) : null;
};

/** Datos de pago de varios proveedores en una sola consulta (también solo con commissions.pay). */
export const getProviderPayments = async (providerIds: readonly string[]): Promise<Map<string, CommissionPaymentData>> => {
    if (providerIds.length === 0) return new Map();
    const { data, error } = await db().from('commission_provider_payment').select('*').in('provider_id', [...providerIds]);
    if (error) throw new Error(error.message);
    return new Map(((data ?? []) as Row[]).map(mapPaymentDataRow).map(row => [row.provider_id, row]));
};

export type ProviderPaymentInput = Omit<CommissionPaymentData, 'updated_at'>;

export const saveProviderPayment = async (
    input: ProviderPaymentInput
): Promise<CommissionPaymentData> => {
    const { data, error } = await db()
        .from('commission_provider_payment')
        .upsert({
            provider_id: input.provider_id,
            method: input.method,
            phone: input.phone,
            email: input.email,
            sinpe: input.sinpe,
            sinpe_name: input.sinpe_name,
            bank: input.bank,
            iban: input.iban,
            account_name: input.account_name,
            holder_id: input.holder_id,
            notes: input.notes,
        }, { onConflict: 'provider_id' })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPaymentDataRow((data ?? {}) as Row);
};

// ---------- Saldo para comer ----------

export interface CreditUse { id: string; day: string; amount: number; table_name: string | null; invoice: string | null; changed: boolean }
export interface CreditOrder { order_id: string; day: string; closed_time: string; table_name: string; invoice: string; waiter: string; total: number; amount: number }
export interface CommissionCredits {
    providers: { id: string; balance: number; used: number; uses: CreditUse[] }[];
    /** Canjes cobrados en Invu que todavía no son de nadie. */
    unassigned: CreditOrder[];
}

export const getCommissionCredits = async (clientId: string): Promise<CommissionCredits> => {
    const { data, error } = await db().rpc('get_commission_credits', { p_client_id: clientId });
    if (error) throw new Error(error.message);
    return data as CommissionCredits;
};
export const setProviderAccumulates = async (providerId: string, on: boolean): Promise<void> => {
    const { error } = await db().rpc('set_provider_accumulates', { p_provider_id: providerId, p_on: on });
    if (error) throw new Error(error.message);
};
export const consumeCommissionCredit = async (providerId: string, orderId: string): Promise<void> => {
    const { error } = await db().rpc('use_commission_credit', { p_provider_id: providerId, p_order_id: orderId });
    if (error) throw new Error(error.message);
};
export const voidCommissionCredit = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('void_commission_credit', { p_id: id, p_reason: reason });
    if (error) throw new Error(error.message);
};

// ---------- Errores COMMISSION_* → mensajes claros ----------

const COMMISSION_ERROR_KEYS: Record<string, TranslationKey> = {
    COMMISSION_FORBIDDEN: 'commissions.errors.forbidden',
    COMMISSION_PROVIDER_INACTIVE: 'commissions.errors.providerInactive',
    COMMISSION_ORDER_NOT_FOUND: 'commissions.errors.orderNotFound',
    COMMISSION_NO_BASE: 'commissions.errors.noBase',
    COMMISSION_DUPLICATE: 'commissions.errors.duplicate',
    COMMISSION_NOT_PENDING: 'commissions.errors.notPending',
    COMMISSION_REASON_REQUIRED: 'commissions.errors.reasonRequired',
    COMMISSION_NOTHING_SELECTED: 'commissions.errors.nothingSelected',
    COMMISSION_ONE_PROVIDER: 'commissions.errors.oneProvider',
    COMMISSION_PAY_DATE: 'commissions.errors.payDate',
    COMMISSION_PAY_METHOD: 'commissions.errors.payMethod',
    COMMISSION_ORDER_CHANGED: 'commissions.errors.orderChanged',
    COMMISSION_NOT_PAID: 'commissions.errors.notPaid',
    COMMISSION_ACCUMULATES: 'commissions.errors.accumulates',
    COMMISSION_NOT_ACCUMULATING: 'commissions.errors.notAccumulating',
    COMMISSION_CREDIT_OPEN: 'commissions.errors.creditOpen',
    COMMISSION_CREDIT_USED: 'commissions.errors.creditUsed',
};

export const commissionErrorKey = (cause: unknown): TranslationKey => {
    const message = cause instanceof Error ? cause.message : String(cause ?? '');
    for (const [code, key] of Object.entries(COMMISSION_ERROR_KEYS)) {
        if (message.includes(code)) return key;
    }
    return 'commissions.errors.generic';
};

/** Detalle y comprobantes de los pagos en un PDF. */
/** `pending`: la lista de lo que falta pagar, con los datos de pago de cada uno. */
export const buildCommissionFile = async (clientId: string, commissionIds: readonly string[], title: string, pending = false): Promise<Blob> => {
    const { data, error } = await db().functions.invoke('comisiones-documento', { body: { client_id: clientId, commission_ids: commissionIds, title, ...(pending ? { pending: true } : {}) } });
    if (error || !(data instanceof Blob) || data.type !== 'application/pdf') throw new Error('FILE_FAILED');
    return data;
};
