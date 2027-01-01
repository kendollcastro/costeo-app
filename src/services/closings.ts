import { supabase } from './supabase';
import type {
    CardBatch,
    CashClosing,
    CashClosingDay,
    CashClosingEvent,
    CashDayOrder,
    CashDayState,
    CashDayTip,
    CashSettings,
    ClosingAdjustment,
    ClosingBucket,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

type Row = Record<string, unknown>;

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

export const mapCashSettingsRow = (row: Row): CashSettings => ({
    client_id: asString(row.client_id),
    opening_float: asNumber(row.opening_float),
    tolerance_crc: asNumber(row.tolerance_crc),
    tolerance_usd: asNumber(row.tolerance_usd),
    usd_factor: asNumber(row.usd_factor),
    cash_usd_rate: asNumber(row.cash_usd_rate),
    start_day: asNullableString(row.start_day)?.slice(0, 10) ?? null,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

const mapAdjustments = (value: unknown): ClosingAdjustment[] =>
    (Array.isArray(value) ? value as Row[] : []).map(row => ({
        order_id: asString(row.order_id),
        from: asString(row.from) as ClosingBucket,
        to: asString(row.to) as ClosingBucket,
        amount: asNumber(row.amount),
        amount_usd: asNumber(row.amount_usd),
        table_name: asString(row.table_name),
        invoice: asString(row.invoice),
    }));

const mapBatches = (value: unknown): CardBatch[] =>
    (Array.isArray(value) ? value as Row[] : []).map(row => ({
        currency: row.currency === 'usd' ? 'usd' : 'crc',
        batch: asString(row.batch),
        amount: asNumber(row.amount),
    }));

export const mapCashClosingRow = (row: Row): CashClosing => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    closed_by_name: asString(row.closed_by_name),
    cash_counted: asNumber(row.cash_counted),
    includes_float: row.includes_float !== false,
    opening_float: asNumber(row.opening_float),
    withdrawals: asNumber(row.withdrawals),
    withdrawals_note: asString(row.withdrawals_note),
    card_crc: asNumber(row.card_crc),
    card_usd: asNumber(row.card_usd),
    card_batches: mapBatches(row.card_batches),
    cash_usd: asNumber(row.cash_usd),
    cash_usd_rate: asNumber(row.cash_usd_rate),
    transfers: asNullableNumber(row.transfers),
    notes: asString(row.notes),
    explanation: asString(row.explanation),
    status: row.status === 'confirmado' ? 'confirmado' : 'borrador',
    invu_cash: asNullableNumber(row.invu_cash),
    invu_card_crc: asNullableNumber(row.invu_card_crc),
    invu_card_usd: asNullableNumber(row.invu_card_usd),
    invu_transfers: asNullableNumber(row.invu_transfers),
    diff_cash: asNullableNumber(row.diff_cash),
    diff_card_crc: asNullableNumber(row.diff_card_crc),
    diff_card_usd: asNullableNumber(row.diff_card_usd),
    diff_transfers: asNullableNumber(row.diff_transfers),
    result: row.result === 'cuadra' || row.result === 'revisar' ? row.result : null,
    adjustments: mapAdjustments(row.adjustments),
    adjusted_by_name: asString(row.adjusted_by_name),
    created_by: asNullableString(row.created_by),
    created_by_name: asString(row.created_by_name),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
    confirmed_by: asNullableString(row.confirmed_by),
    confirmed_by_name: asString(row.confirmed_by_name),
    confirmed_at: asNullableString(row.confirmed_at),
});

const DAY_STATES: readonly CashDayState[] = [
    'cuadra',
    'revisar',
    'borrador',
    'falta',
    'sin_actualizar',
    'sin_ventas',
    'hoy',
];

export const mapCashClosingDayRow = (row: Row): CashClosingDay => ({
    day: asString(row.day).slice(0, 10),
    state: (DAY_STATES as readonly string[]).includes(asString(row.state))
        ? (row.state as CashDayState)
        : 'falta',
    orders: asNumber(row.orders),
    synced_at: asNullableString(row.synced_at),
    invu_cash: asNumber(row.invu_cash),
    invu_card_crc: asNumber(row.invu_card_crc),
    invu_card_usd: asNumber(row.invu_card_usd),
    invu_transfers: asNumber(row.invu_transfers),
    invu_internal: asNumber(row.invu_internal),
    invu_other: asNumber(row.invu_other),
    invu_changed: row.invu_changed === true,
    closing: row.closing && typeof row.closing === 'object'
        ? mapCashClosingRow(row.closing as Row)
        : null,
});

const mapCashDayOrderRow = (row: Row): CashDayOrder => ({
    order_id: asString(row.order_id),
    num_cita: asString(row.num_cita),
    kind: row.kind === 'credit' ? 'credit' : 'closed',
    closed_time: asString(row.closed_time),
    invoice: asString(row.invoice),
    table_name: asString(row.table_name),
    waiter: asString(row.waiter),
    cashier: asString(row.cashier),
    total: asNumber(row.total),
    payments: Array.isArray(row.payments)
        ? (row.payments as Row[]).map(payment => ({
            name: asString(payment.name),
            amount: asNumber(payment.amount),
        }))
        : [],
});

// ---------- Configuración ----------

export const getCashSettings = async (clientId: string): Promise<CashSettings | null> => {
    const { data, error } = await db()
        .from('cash_settings')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapCashSettingsRow(data as Row) : null;
};

export interface CashSettingsInput {
    opening_float: number;
    tolerance_crc: number;
    tolerance_usd: number;
    start_day: string | null;
    cash_usd_rate: number;
}

/** Inserta o actualiza la fila de configuración (conserva usd_factor si existe). */
export const saveCashSettings = async (
    clientId: string,
    input: CashSettingsInput
): Promise<CashSettings> => {
    const current = await getCashSettings(clientId).catch(() => null);
    const payload: Row = {
        client_id: clientId,
        opening_float: input.opening_float,
        tolerance_crc: input.tolerance_crc,
        tolerance_usd: input.tolerance_usd,
        start_day: input.start_day,
        cash_usd_rate: input.cash_usd_rate,
    };
    if (current) payload.usd_factor = current.usd_factor;
    const { data, error } = await db()
        .from('cash_settings')
        .upsert(payload, { onConflict: 'client_id' })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapCashSettingsRow((data ?? {}) as Row);
};

// ---------- RPCs de cierres ----------

export const getClosingDays = async (
    clientId: string,
    fromDay: string,
    toDay: string
): Promise<CashClosingDay[]> => {
    const { data, error } = await db().rpc('cash_closing_days', {
        p_client_id: clientId,
        p_from: fromDay,
        p_to: toDay,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapCashClosingDayRow);
};

export const getDayOrders = async (
    clientId: string,
    day: string
): Promise<CashDayOrder[]> => {
    const { data, error } = await db().rpc('cash_day_orders', {
        p_client_id: clientId,
        p_day: day,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapCashDayOrderRow);
};

export const getDayTips = async (clientId: string, day: string): Promise<CashDayTip[]> => {
    const { data, error } = await db().rpc('cash_day_tips', { p_client_id: clientId, p_day: day });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(row => ({
        order_id: asNullableString(row.order_id),
        table_name: asString(row.table_name),
        waiter: asString(row.waiter),
        closed_time: asString(row.closed_time),
        bucket: asString(row.bucket, 'unknown') as CashDayTip['bucket'],
        amount: asNumber(row.amount),
    })).sort((a, b) => Number(a.order_id === null) - Number(b.order_id === null));
};

export interface SaveCashClosingInput {
    client_id: string;
    day: string;
    closed_by_name: string;
    cash_counted: number;
    includes_float: boolean;
    withdrawals: number;
    withdrawals_note: string;
    card_crc: number;
    card_usd: number;
    card_batches: CardBatch[];
    cash_usd: number;
    usd_rate: number;
    opening_float: number;
    transfers: number | null;
    notes: string;
    confirm: boolean;
    explanation: string;
}

export const saveCashClosing = async (input: SaveCashClosingInput): Promise<CashClosing> => {
    const { data, error } = await db().rpc('save_cash_closing', {
        p_client_id: input.client_id,
        p_day: input.day,
        p_closed_by_name: input.closed_by_name,
        p_cash_counted: input.cash_counted,
        p_includes_float: input.includes_float,
        p_withdrawals: input.withdrawals,
        p_withdrawals_note: input.withdrawals_note,
        p_card_crc: input.card_crc,
        p_card_usd: input.card_usd,
        p_transfers: input.transfers,
        p_notes: input.notes,
        p_confirm: input.confirm,
        p_explanation: input.explanation,
        p_opening_float: input.opening_float,
        p_cash_usd: input.cash_usd,
        p_usd_rate: input.usd_rate,
        p_card_batches: input.card_batches,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    return mapCashClosingRow((row ?? {}) as Row);
};

/** Solo se manda cuál cuenta y a qué forma de pago; los montos los pone la base. */
export const setClosingAdjustments = async (id: string, adjustments: readonly ClosingAdjustment[]): Promise<CashClosing> => {
    const { data, error } = await db().rpc('set_cash_closing_adjustments', {
        p_id: id,
        p_items: adjustments.map(({ order_id, from, to }) => ({ order_id, from, to })),
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    return mapCashClosingRow((row ?? {}) as Row);
};

export const reopenCashClosing = async (id: string, reason: string): Promise<void> => {
    const { error } = await db().rpc('reopen_cash_closing', {
        p_id: id,
        p_reason: reason,
    });
    if (error) throw new Error(error.message);
};

export const getClosingEvents = async (closingId: string): Promise<CashClosingEvent[]> => {
    const { data, error } = await db()
        .from('cash_closing_events')
        .select('*')
        .eq('closing_id', closingId)
        .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(row => ({
        id: asNumber(row.id),
        client_id: asString(row.client_id),
        closing_id: asString(row.closing_id),
        action: row.action === 'reabierto' ? 'reabierto' : 'confirmado',
        reason: asString(row.reason),
        created_by: asNullableString(row.created_by),
        created_by_name: asString(row.created_by_name),
        created_at: asString(row.created_at),
    }));
};

// ---------- Errores CLOSING_* → mensajes claros ----------

const CLOSING_ERROR_KEYS: Record<string, TranslationKey> = {
    CLOSING_FORBIDDEN: 'closings.errors.forbidden',
    CLOSING_DAY_RANGE: 'closings.errors.dayRange',
    CLOSING_MISSING_AMOUNT: 'closings.errors.missingAmount',
    CLOSING_INVALID_AMOUNT: 'closings.errors.invalidAmount',
    CLOSING_WITHDRAWAL_NOTE: 'closings.errors.withdrawalNote',
    CLOSING_CONFIRMED: 'closings.errors.confirmed',
    CLOSING_SYNC_NEEDED: 'closings.errors.syncNeeded',
    CLOSING_EXPLANATION_REQUIRED: 'closings.errors.explanationRequired',
    CLOSING_NOT_CONFIRMED: 'closings.errors.notConfirmed',
    CLOSING_REASON_REQUIRED: 'closings.errors.reasonRequired',
    CLOSING_ADJUSTMENT_STALE: 'closings.errors.adjustStale',
    CLOSING_ADJUSTMENT_INVALID: 'closings.errors.adjustInvalid',
    CLOSING_USD_RATE: 'closings.errors.usdRate',
    CLOSING_BATCHES: 'closings.errors.batches',
};

export const closingErrorKey = (cause: unknown): TranslationKey => {
    const message = cause instanceof Error ? cause.message : String(cause ?? '');
    for (const [code, key] of Object.entries(CLOSING_ERROR_KEYS)) {
        if (message.includes(code)) return key;
    }
    return 'closings.errors.generic';
};
