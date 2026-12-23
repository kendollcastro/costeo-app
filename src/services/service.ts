import { supabase } from './supabase';
import type {
    ServiceAttendance,
    ServiceChargeDaily,
    ServiceConfig,
    ServicePaymentMethod,
    ServicePayout,
    ServicePeriod,
    ServicePeriodStatus,
} from '../types';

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

const asNullableNumber = (value: unknown): number | null => {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const PERIOD_STATUSES: readonly ServicePeriodStatus[] = ['draft', 'approved', 'paid'];
const PAYMENT_METHODS: readonly ServicePaymentMethod[] = ['cash', 'transfer', 'sinpe', 'check'];

export const DEFAULT_SALON_PCT = 0.8;
export const DEFAULT_COCINA_PCT = 0.2;

export const mapServiceConfigRow = (row: Row): ServiceConfig => ({
    client_id: asString(row.client_id),
    salon_pct: asNumber(row.salon_pct),
    cocina_pct: asNumber(row.cocina_pct),
    updated_at: asNullableString(row.updated_at),
    updated_by: asNullableString(row.updated_by),
});

export const mapServiceDailyRow = (row: Row): ServiceChargeDaily => ({
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    amount: asNumber(row.amount),
    synced_at: asNullableString(row.synced_at),
    raw_count: asNumber(row.raw_count),
});

export const mapServiceAttendanceRow = (row: Row): ServiceAttendance => ({
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    employee_id: asString(row.employee_id),
    counts: row.counts !== false,
    support_pct: asNullableNumber(row.support_pct),
    note: asNullableString(row.note),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapServicePeriodRow = (row: Row): ServicePeriod => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    start_day: asString(row.start_day).slice(0, 10),
    end_day: asString(row.end_day).slice(0, 10),
    status: PERIOD_STATUSES.includes(row.status as ServicePeriodStatus)
        ? (row.status as ServicePeriodStatus)
        : 'draft',
    approved_by: asNullableString(row.approved_by),
    approved_at: asNullableString(row.approved_at),
    paid_at: asNullableString(row.paid_at),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapServicePayoutRow = (row: Row): ServicePayout => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    period_id: asString(row.period_id),
    employee_id: asString(row.employee_id),
    amount: asNumber(row.amount),
    method: PAYMENT_METHODS.includes(row.method as ServicePaymentMethod)
        ? (row.method as ServicePaymentMethod)
        : null,
    paid_at: asNullableString(row.paid_at),
    signed: row.signed === true,
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

// ---------- Configuración 80/20 ----------

export const getServiceConfig = async (clientId: string): Promise<ServiceConfig> => {
    const { data, error } = await db()
        .from('service_config')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data
        ? mapServiceConfigRow(data as Row)
        : { client_id: clientId, salon_pct: DEFAULT_SALON_PCT, cocina_pct: DEFAULT_COCINA_PCT };
};

export const updateServiceConfig = async (
    clientId: string,
    salonPct: number,
    cocinaPct: number
): Promise<ServiceConfig> => {
    const salon = Math.round(salonPct * 10000) / 10000;
    const cocina = Math.round(cocinaPct * 10000) / 10000;

    if (
        !Number.isFinite(salon)
        || !Number.isFinite(cocina)
        || salon < 0
        || salon > 1
        || cocina < 0
        || cocina > 1
        || Math.abs(salon + cocina - 1) > 1e-6
    ) {
        throw new Error('Los porcentajes de salón y cocina deben sumar 100%');
    }

    const { data: authData } = await db().auth.getUser();
    const { data, error } = await db()
        .from('service_config')
        .upsert(
            {
                client_id: clientId,
                salon_pct: salon,
                cocina_pct: cocina,
                updated_at: new Date().toISOString(),
                updated_by: authData.user?.id ?? null,
            },
            { onConflict: 'client_id' }
        )
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapServiceConfigRow(data as Row);
};

// ---------- Servicio diario y asistencia ----------

export const getServiceDaily = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<ServiceChargeDaily[]> => {
    const { data, error } = await db()
        .from('service_charge_daily')
        .select('*')
        .eq('client_id', clientId)
        .gte('day', startDay)
        .lte('day', endDay)
        .order('day', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapServiceDailyRow);
};

export const getServiceAttendance = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<ServiceAttendance[]> => {
    const { data, error } = await db()
        .from('service_attendance')
        .select('*')
        .eq('client_id', clientId)
        .gte('day', startDay)
        .lte('day', endDay)
        .order('day', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapServiceAttendanceRow);
};

export interface ServiceAttendanceInput {
    client_id: string;
    day: string;
    employee_id: string;
    counts: boolean;
    support_pct: number | null;
    note?: string | null;
}

export const saveServiceAttendance = async (
    rows: ServiceAttendanceInput[]
): Promise<ServiceAttendance[]> => {
    if (rows.length === 0) return [];
    const now = new Date().toISOString();
    const payload = rows.map(row => ({
        client_id: row.client_id,
        day: row.day,
        employee_id: row.employee_id,
        counts: row.counts,
        support_pct: row.support_pct,
        note: row.note ?? null,
        updated_at: now,
    }));
    const { data, error } = await db()
        .from('service_attendance')
        .upsert(payload, { onConflict: 'client_id,day,employee_id' })
        .select('*');
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapServiceAttendanceRow);
};

// ---------- Periodos, aprobación y pagos ----------

export const getServicePeriod = async (
    clientId: string,
    startDay: string,
    endDay: string
): Promise<ServicePeriod | null> => {
    const { data, error } = await db()
        .from('service_periods')
        .select('*')
        .eq('client_id', clientId)
        .eq('start_day', startDay)
        .eq('end_day', endDay)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapServicePeriodRow(data as Row) : null;
};

export const getServicePeriodsByIds = async (periodIds: string[]): Promise<ServicePeriod[]> => {
    if (periodIds.length === 0) return [];
    const { data, error } = await db()
        .from('service_periods')
        .select('*')
        .in('id', periodIds)
        .order('start_day', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapServicePeriodRow);
};

export const getServicePayouts = async (
    clientId: string,
    periodId?: string
): Promise<ServicePayout[]> => {
    let query = db()
        .from('service_payouts')
        .select('*')
        .eq('client_id', clientId);
    if (periodId) {
        query = query.eq('period_id', periodId);
    }
    const { data, error } = await query.order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapServicePayoutRow);
};

export interface ServicePayoutInput {
    employee_id: string;
    amount: number;
}

export interface ApproveServicePeriodResult {
    period_id: string;
    status: ServicePeriodStatus;
    approved_at: string | null;
    total: number;
    payouts: number;
}

export const approveServicePeriod = async (
    clientId: string,
    startDay: string,
    endDay: string,
    payouts: ServicePayoutInput[]
): Promise<ApproveServicePeriodResult> => {
    const { data, error } = await db().rpc('approve_service_period', {
        p_client_id: clientId,
        p_start_day: startDay,
        p_end_day: endDay,
        p_payouts: payouts,
    });
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as Row;
    const status = PERIOD_STATUSES.includes(row.status as ServicePeriodStatus)
        ? (row.status as ServicePeriodStatus)
        : 'approved';
    return {
        period_id: asString(row.period_id),
        status,
        approved_at: asNullableString(row.approved_at),
        total: asNumber(row.total),
        payouts: asNumber(row.payouts),
    };
};

export interface RegisterPaymentResult {
    period_id: string;
    status: ServicePeriodStatus;
    paid_at: string | null;
    method: ServicePaymentMethod | null;
    payouts: number;
}

export const registerServicePeriodPayment = async (
    periodId: string,
    method: ServicePaymentMethod
): Promise<RegisterPaymentResult> => {
    const { data, error } = await db().rpc('register_service_period_payment', {
        p_period_id: periodId,
        p_method: method,
    });
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as Row;
    return {
        period_id: asString(row.period_id),
        status: PERIOD_STATUSES.includes(row.status as ServicePeriodStatus)
            ? (row.status as ServicePeriodStatus)
            : 'paid',
        paid_at: asNullableString(row.paid_at),
        method: PAYMENT_METHODS.includes(row.method as ServicePaymentMethod)
            ? (row.method as ServicePaymentMethod)
            : null,
        payouts: asNumber(row.payouts),
    };
};

export const setServicePayoutSigned = async (
    payoutId: string,
    signed: boolean
): Promise<ServicePayout> => {
    const { data, error } = await db()
        .from('service_payouts')
        .update({ signed })
        .eq('id', payoutId)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapServicePayoutRow(data as Row);
};

// ---------- Sincronización con Invu (Edge Function) ----------

export interface InvuSyncDayResult {
    day: string;
    amount: number;
    raw_count: number;
    locked: boolean;
}

export interface InvuUnmatchedCustomer {
    customer_id: string | null;
    customer_name: string;
    count: number;
    amount: number;
    num_cita?: string | null;
}

export interface InvuCreditNoteReview {
    order_id?: string;
    external_id?: string;
    num_cita: string;
    original_num_cita?: string;
    raw_num_cita?: string;
    fecha: string;
    customer_id: string | null;
    customer_name: string;
    amount: number;
}

export interface InvuPersonalAccountsResult {
    imported: number;
    skipped_duplicate: number;
    unmatched?: InvuUnmatchedCustomer[];
    needs_review?: InvuCreditNoteReview[];
}

export interface InvuSyncClientResult {
    client_id: string;
    from_day: string;
    to_day: string;
    synced_days: number;
    skipped_locked_days: string[];
    days: InvuSyncDayResult[];
    personal_accounts?: InvuPersonalAccountsResult;
}

export interface InvuSyncResult {
    ok: boolean;
    days_requested?: number;
    synced_at?: string;
    results?: InvuSyncClientResult[];
}

export const syncInvuService = async (
    clientId: string,
    days = 10
): Promise<InvuSyncResult> => {
    const { data, error } = await db().functions.invoke('invu-sync', {
        body: { client_id: clientId, days },
    });

    if (error) {
        let detail = error.message;
        const context = (error as { context?: Response }).context;
        if (context && typeof context.json === 'function') {
            try {
                const payload = (await context.json()) as Row;
                if (typeof payload.error === 'string' && payload.error.trim()) {
                    detail = payload.error;
                }
            } catch {
                // El cuerpo de error no era JSON; se conserva el mensaje original.
            }
        }
        throw new Error(detail || 'No se pudo actualizar desde Invu');
    }

    const payload = (data ?? {}) as Row;
    if (payload.ok !== true) {
        const detail = typeof payload.error === 'string' && payload.error.trim()
            ? payload.error
            : 'No se pudo actualizar desde Invu';
        throw new Error(detail);
    }

    return data as InvuSyncResult;
};
