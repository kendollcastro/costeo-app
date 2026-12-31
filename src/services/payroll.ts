import { supabase } from './supabase';
import type {
    Advance,
    AguinaldoLine,
    AguinaldoLineDetail,
    AguinaldoRun,
    PayrollConfig,
    PayrollLine,
    PayrollPeriod,
    PayrollPeriodStatus,
    PersonalAccount,
    PersonalAccountStatus,
    ServicePaymentMethod,
    Settlement,
    SettlementReason,
    SettlementStatus,
} from '../types';
import { aguinaldoWindow } from '../domain/planilla/aguinaldo';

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

const asBoolean = (value: unknown, fallback = false): boolean =>
    typeof value === 'boolean' ? value : fallback;

const asStringArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(item => String(item));
    if (typeof value === 'string' && value.trim().startsWith('{')) {
        return value
            .replace(/^\{|\}$/g, '')
            .split(',')
            .map(item => item.trim().replace(/^"|"$/g, ''))
            .filter(Boolean);
    }
    return [];
};

const asDetail = (value: unknown): AguinaldoLineDetail[] => {
    if (!Array.isArray(value)) return [];
    return value
        .filter((item): item is Row => typeof item === 'object' && item !== null)
        .map(item => ({
            period_start: asNullableString(item.period_start) ?? undefined,
            period_end: asNullableString(item.period_end) ?? undefined,
            gross: asNumber(item.gross),
            period_label: asNullableString(item.period_label) ?? undefined,
        }));
};

const PAYROLL_STATUSES: readonly PayrollPeriodStatus[] = ['draft', 'review', 'approved', 'paid'];
const SETTLEMENT_REASONS: readonly SettlementReason[] = [
    'renuncia',
    'despido',
    'mutuo_acuerdo',
    'periodo_prueba',
    'otro',
];
const ACCOUNT_STATUSES: readonly PersonalAccountStatus[] = ['pendiente', 'rebajado', 'pagado', 'gerencia'];
const METHODS: readonly ServicePaymentMethod[] = ['cash', 'transfer', 'sinpe', 'check'];

export const mapPayrollConfigRow = (row: Row): PayrollConfig => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    ccss_employee_rate: asNumber(row.ccss_employee_rate),
    ccss_employer_rate: asNumber(row.ccss_employer_rate),
    meal_amount: asNumber(row.meal_amount),
    valid_from: asString(row.valid_from).slice(0, 10),
    valid_to: asNullableString(row.valid_to),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapPayrollPeriodRow = (row: Row): PayrollPeriod => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    start_date: asString(row.start_date).slice(0, 10),
    end_date: asString(row.end_date).slice(0, 10),
    pay_date: asString(row.pay_date).slice(0, 10),
    status: PAYROLL_STATUSES.includes(row.status as PayrollPeriodStatus)
        ? (row.status as PayrollPeriodStatus)
        : 'draft',
    approved_by: asNullableString(row.approved_by),
    approved_at: asNullableString(row.approved_at),
    paid_at: asNullableString(row.paid_at),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapPayrollLineRow = (row: Row): PayrollLine => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    period_id: asString(row.period_id),
    employee_id: asString(row.employee_id),
    days_worked: asNumber(row.days_worked),
    unpaid_days: asNumber(row.unpaid_days),
    holidays_worked: asNumber(row.holidays_worked),
    regular_hours: asNumber(row.regular_hours),
    overtime_hours: asNumber(row.overtime_hours),
    other_income: asNumber(row.other_income),
    regular_pay: asNumber(row.regular_pay),
    holiday_pay: asNumber(row.holiday_pay),
    overtime_pay: asNumber(row.overtime_pay),
    gross: asNumber(row.gross),
    ccss: asNumber(row.ccss),
    meal: asNumber(row.meal),
    personal_accounts: asNumber(row.personal_accounts),
    advances: asNumber(row.advances),
    other_deductions: asNumber(row.other_deductions),
    net: asNumber(row.net),
    notes: asNullableString(row.notes),
    personal_account_ids: asStringArray(row.personal_account_ids),
    advance_ids: asStringArray(row.advance_ids),
    employee_name: asNullableString(row.employee_name),
    payment_method: METHODS.includes(row.payment_method as ServicePaymentMethod)
        ? (row.payment_method as ServicePaymentMethod)
        : null,
    cash_amount: row.cash_amount == null ? null : asNumber(row.cash_amount),
    paid_at: asNullableString(row.paid_at),
    signed: asBoolean(row.signed),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapPersonalAccountRow = (row: Row): PersonalAccount => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    employee_id: asString(row.employee_id),
    fecha: asString(row.fecha).slice(0, 10),
    descripcion: asString(row.descripcion),
    monto: asNumber(row.monto),
    estado: ACCOUNT_STATUSES.includes(row.estado as PersonalAccountStatus)
        ? (row.estado as PersonalAccountStatus)
        : 'pendiente',
    payroll_line_id: asNullableString(row.payroll_line_id),
    source: row.source === 'invu' ? 'invu' : 'manual',
    external_id: asNullableString(row.external_id),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapAdvanceRow = (row: Row): Advance => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    employee_id: asString(row.employee_id),
    fecha: asString(row.fecha).slice(0, 10),
    descripcion: asString(row.descripcion),
    monto: asNumber(row.monto),
    estado: row.estado === 'rebajado' ? 'rebajado' : 'pendiente',
    payroll_line_id: asNullableString(row.payroll_line_id),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapAguinaldoRunRow = (row: Row): AguinaldoRun => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    year: asNumber(row.year),
    start_date: asString(row.start_date).slice(0, 10),
    end_date: asString(row.end_date).slice(0, 10),
    status: row.status === 'approved' || row.status === 'paid' ? row.status : 'draft',
    approved_by: asNullableString(row.approved_by),
    approved_at: asNullableString(row.approved_at),
    paid_at: asNullableString(row.paid_at),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapAguinaldoLineRow = (row: Row): AguinaldoLine => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    run_id: asString(row.run_id),
    employee_id: asString(row.employee_id),
    gross_total: asNumber(row.gross_total),
    amount: asNumber(row.amount),
    detail: asDetail(row.detail),
    employee_name: asNullableString(row.employee_name),
    payment_method: METHODS.includes(row.payment_method as ServicePaymentMethod)
        ? (row.payment_method as ServicePaymentMethod)
        : null,
    paid_at: asNullableString(row.paid_at),
    signed: asBoolean(row.signed),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

export const mapSettlementRow = (row: Row): Settlement => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    employee_id: asString(row.employee_id),
    termination_date: asString(row.termination_date).slice(0, 10),
    reason: SETTLEMENT_REASONS.includes(row.reason as SettlementReason)
        ? (row.reason as SettlementReason)
        : 'renuncia',
    with_responsibility: asBoolean(row.with_responsibility),
    hire_date: asNullableString(row.hire_date),
    monthly_salary: asNumber(row.monthly_salary),
    seniority_days: asNumber(row.seniority_days),
    pending_days: asNumber(row.pending_days),
    regular_hours: asNumber(row.regular_hours),
    overtime_hours: asNumber(row.overtime_hours),
    holidays_worked: asNumber(row.holidays_worked),
    aguinaldo_income: asNumber(row.aguinaldo_income),
    pending_salary: asNumber(row.pending_salary),
    vacation_days: asNumber(row.vacation_days),
    vacation_amount: asNumber(row.vacation_amount),
    aguinaldo_amount: asNumber(row.aguinaldo_amount),
    notice_days: asNumber(row.notice_days),
    notice_amount: asNumber(row.notice_amount),
    severance_days: asNumber(row.severance_days),
    severance_amount: asNumber(row.severance_amount),
    other_income: asNumber(row.other_income),
    gross: asNumber(row.gross),
    meal: asNumber(row.meal),
    other_deductions: asNumber(row.other_deductions),
    net: asNumber(row.net),
    notes: asNullableString(row.notes),
    breakdown: typeof row.breakdown === 'object' && row.breakdown !== null
        ? (row.breakdown as Record<string, unknown>)
        : {},
    status: row.status === 'approved' || row.status === 'paid'
        ? (row.status as SettlementStatus)
        : 'draft',
    approved_by: asNullableString(row.approved_by),
    approved_at: asNullableString(row.approved_at),
    paid_at: asNullableString(row.paid_at),
    payment_method: METHODS.includes(row.payment_method as ServicePaymentMethod)
        ? (row.payment_method as ServicePaymentMethod)
        : null,
    signed: asBoolean(row.signed),
    created_by: asNullableString(row.created_by),
    created_at: asNullableString(row.created_at) ?? undefined,
    updated_at: asNullableString(row.updated_at) ?? undefined,
});

// ---------- Configuración ----------

export const getPayrollConfigs = async (clientId: string): Promise<PayrollConfig[]> => {
    const { data, error } = await db()
        .from('payroll_config')
        .select('*')
        .eq('client_id', clientId)
        .order('valid_from', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPayrollConfigRow);
};

export interface PayrollConfigInput {
    ccss_employee_rate: number;
    ccss_employer_rate: number;
    meal_amount: number;
    valid_from: string;
    valid_to?: string | null;
}

export const createPayrollConfig = async (
    clientId: string,
    input: PayrollConfigInput
): Promise<PayrollConfig> => {
    const { data, error } = await db()
        .from('payroll_config')
        .insert({
            client_id: clientId,
            ccss_employee_rate: input.ccss_employee_rate,
            ccss_employer_rate: input.ccss_employer_rate,
            meal_amount: input.meal_amount,
            valid_from: input.valid_from,
            valid_to: input.valid_to || null,
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPayrollConfigRow(data as Row);
};

export const updatePayrollConfig = async (
    id: string,
    patch: Partial<PayrollConfigInput>
): Promise<PayrollConfig> => {
    const payload: Row = {};
    if (patch.ccss_employee_rate !== undefined) payload.ccss_employee_rate = patch.ccss_employee_rate;
    if (patch.ccss_employer_rate !== undefined) payload.ccss_employer_rate = patch.ccss_employer_rate;
    if (patch.meal_amount !== undefined) payload.meal_amount = patch.meal_amount;
    if (patch.valid_from !== undefined) payload.valid_from = patch.valid_from;
    if (patch.valid_to !== undefined) payload.valid_to = patch.valid_to || null;
    const { data, error } = await db()
        .from('payroll_config')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPayrollConfigRow(data as Row);
};

export const deletePayrollConfig = async (id: string): Promise<void> => {
    const { error } = await db().from('payroll_config').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

// ---------- Periodos y líneas ----------

export const getPayrollPeriods = async (clientId: string): Promise<PayrollPeriod[]> => {
    const { data, error } = await db()
        .from('payroll_periods')
        .select('*')
        .eq('client_id', clientId)
        .order('start_date', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPayrollPeriodRow);
};

export const getPayrollPeriodsByIds = async (ids: string[]): Promise<PayrollPeriod[]> => {
    if (ids.length === 0) return [];
    const { data, error } = await db()
        .from('payroll_periods')
        .select('*')
        .in('id', ids);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPayrollPeriodRow);
};

export const getPayrollPeriodByRange = async (
    clientId: string,
    startDate: string,
    endDate: string
): Promise<PayrollPeriod | null> => {
    const { data, error } = await db()
        .from('payroll_periods')
        .select('*')
        .eq('client_id', clientId)
        .eq('start_date', startDate)
        .eq('end_date', endDate)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapPayrollPeriodRow(data as Row) : null;
};

export const createPayrollPeriod = async (
    clientId: string,
    input: { start_date: string; end_date: string; pay_date: string }
): Promise<PayrollPeriod> => {
    const { data, error } = await db()
        .from('payroll_periods')
        .insert({
            client_id: clientId,
            start_date: input.start_date,
            end_date: input.end_date,
            pay_date: input.pay_date,
            status: 'draft',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPayrollPeriodRow(data as Row);
};

export const updatePayrollPeriod = async (
    id: string,
    patch: { pay_date?: string; status?: PayrollPeriodStatus }
): Promise<PayrollPeriod> => {
    const payload: Row = {};
    if (patch.pay_date !== undefined) payload.pay_date = patch.pay_date;
    if (patch.status !== undefined) payload.status = patch.status;
    const { data, error } = await db()
        .from('payroll_periods')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPayrollPeriodRow(data as Row);
};

export const deletePayrollPeriod = async (id: string): Promise<void> => {
    const { error } = await db().from('payroll_periods').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

export const getPayrollLines = async (
    clientId: string,
    periodId?: string
): Promise<PayrollLine[]> => {
    let query = db()
        .from('payroll_lines')
        .select('*')
        .eq('client_id', clientId)
        .order('employee_name', { ascending: true });
    if (periodId) query = query.eq('period_id', periodId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPayrollLineRow);
};

export type PayrollLineInput = Pick<
    PayrollLine,
    | 'employee_id'
    | 'days_worked'
    | 'unpaid_days'
    | 'holidays_worked'
    | 'regular_hours'
    | 'overtime_hours'
    | 'other_income'
    | 'regular_pay'
    | 'holiday_pay'
    | 'overtime_pay'
    | 'gross'
    | 'ccss'
    | 'meal'
    | 'personal_accounts'
    | 'advances'
    | 'other_deductions'
    | 'net'
    | 'notes'
    | 'personal_account_ids'
    | 'advance_ids'
    | 'employee_name'
>;

export const savePayrollLines = async (
    clientId: string,
    periodId: string,
    lines: PayrollLineInput[]
): Promise<PayrollLine[]> => {
    if (lines.length === 0) return [];
    const rows = lines.map(line => ({
        client_id: clientId,
        period_id: periodId,
        employee_id: line.employee_id,
        days_worked: line.days_worked,
        unpaid_days: line.unpaid_days,
        holidays_worked: line.holidays_worked,
        regular_hours: line.regular_hours,
        overtime_hours: line.overtime_hours,
        other_income: line.other_income,
        regular_pay: line.regular_pay,
        holiday_pay: line.holiday_pay,
        overtime_pay: line.overtime_pay,
        gross: line.gross,
        ccss: line.ccss,
        meal: line.meal,
        personal_accounts: line.personal_accounts,
        advances: line.advances,
        other_deductions: line.other_deductions,
        net: line.net,
        notes: line.notes || null,
        personal_account_ids: line.personal_account_ids ?? [],
        advance_ids: line.advance_ids ?? [],
        employee_name: line.employee_name || null,
    }));
    const { data, error } = await db()
        .from('payroll_lines')
        .upsert(rows, { onConflict: 'period_id,employee_id' })
        .select('*');
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPayrollLineRow);
};

export const setPayrollLineSigned = async (
    id: string,
    signed: boolean
): Promise<PayrollLine> => {
    const { data, error } = await db()
        .from('payroll_lines')
        .update({ signed })
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPayrollLineRow(data as Row);
};

export const approvePayrollPeriod = async (periodId: string): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('approve_payroll_period', {
        p_period_id: periodId,
    });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

export const registerPayrollLinePayment = async (
    lineId: string,
    method: ServicePaymentMethod,
    cash = 0
): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('register_payroll_line_payment', {
        p_line_id: lineId,
        p_method: method,
        p_cash: cash > 0 ? cash : null,
    });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

/** La dueña siempre; además, la persona a quien ella delegó. Decide la base. */
export const canApprovePayroll = async (clientId: string): Promise<boolean> => {
    const { data, error } = await db().rpc('can_approve_payroll', { p_client_id: clientId });
    if (error) throw new Error(error.message);
    return data === true;
};

/** Boletas con su pago y comprobantes. Sin personas, sale toda la quincena con resumen. */
export const buildPayrollFile = async (clientId: string, periodId: string, lineIds?: readonly string[]): Promise<Blob> => {
    const { data, error } = await db().functions.invoke('planilla-documento', { body: { client_id: clientId, period_id: periodId, ...(lineIds ? { line_ids: lineIds } : {}) } });
    if (error || !(data instanceof Blob) || data.type !== 'application/pdf') throw new Error('FILE_FAILED');
    return data;
};

// ---------- Cuentas personales ----------

export const getPersonalAccounts = async (clientId: string): Promise<PersonalAccount[]> => {
    const { data, error } = await db()
        .from('personal_accounts')
        .select('*')
        .eq('client_id', clientId)
        .order('fecha', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapPersonalAccountRow);
};

export interface PersonalAccountInput {
    employee_id: string;
    fecha: string;
    descripcion: string;
    monto: number;
    estado?: PersonalAccountStatus;
}

export const createPersonalAccount = async (
    clientId: string,
    input: PersonalAccountInput
): Promise<PersonalAccount> => {
    const { data, error } = await db()
        .from('personal_accounts')
        .insert({
            client_id: clientId,
            employee_id: input.employee_id,
            fecha: input.fecha,
            descripcion: input.descripcion,
            monto: input.monto,
            estado: input.estado ?? 'pendiente',
            source: 'manual',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPersonalAccountRow(data as Row);
};

export const updatePersonalAccount = async (
    id: string,
    patch: Partial<PersonalAccountInput>
): Promise<PersonalAccount> => {
    const payload: Row = {};
    if (patch.employee_id !== undefined) payload.employee_id = patch.employee_id;
    if (patch.fecha !== undefined) payload.fecha = patch.fecha;
    if (patch.descripcion !== undefined) payload.descripcion = patch.descripcion;
    if (patch.monto !== undefined) payload.monto = patch.monto;
    if (patch.estado !== undefined) payload.estado = patch.estado;
    const { data, error } = await db()
        .from('personal_accounts')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapPersonalAccountRow(data as Row);
};

export const deletePersonalAccount = async (id: string): Promise<void> => {
    const { error } = await db().from('personal_accounts').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

// ---------- Vales ----------

export const getAdvances = async (clientId: string): Promise<Advance[]> => {
    const { data, error } = await db()
        .from('advances')
        .select('*')
        .eq('client_id', clientId)
        .order('fecha', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapAdvanceRow);
};

export interface AdvanceInput {
    employee_id: string;
    fecha: string;
    descripcion: string;
    monto: number;
}

export const createAdvance = async (clientId: string, input: AdvanceInput): Promise<Advance> => {
    const { data, error } = await db()
        .from('advances')
        .insert({
            client_id: clientId,
            employee_id: input.employee_id,
            fecha: input.fecha,
            descripcion: input.descripcion,
            monto: input.monto,
            estado: 'pendiente',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapAdvanceRow(data as Row);
};

export const updateAdvance = async (
    id: string,
    patch: Partial<AdvanceInput>
): Promise<Advance> => {
    const payload: Row = {};
    if (patch.employee_id !== undefined) payload.employee_id = patch.employee_id;
    if (patch.fecha !== undefined) payload.fecha = patch.fecha;
    if (patch.descripcion !== undefined) payload.descripcion = patch.descripcion;
    if (patch.monto !== undefined) payload.monto = patch.monto;
    const { data, error } = await db()
        .from('advances')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapAdvanceRow(data as Row);
};

export const deleteAdvance = async (id: string): Promise<void> => {
    const { error } = await db().from('advances').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

// ---------- Aguinaldo ----------

export const getAguinaldoRuns = async (clientId: string): Promise<AguinaldoRun[]> => {
    const { data, error } = await db()
        .from('aguinaldo_runs')
        .select('*')
        .eq('client_id', clientId)
        .order('year', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapAguinaldoRunRow);
};

export const createAguinaldoRun = async (
    clientId: string,
    year: number
): Promise<AguinaldoRun> => {
    const window = aguinaldoWindow(year);
    const { data, error } = await db()
        .from('aguinaldo_runs')
        .insert({
            client_id: clientId,
            year,
            start_date: window.start,
            end_date: window.end,
            status: 'draft',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapAguinaldoRunRow(data as Row);
};

export const deleteAguinaldoLines = async (
    clientId: string,
    runId: string
): Promise<void> => {
    const { error } = await db()
        .from('aguinaldo_lines')
        .delete()
        .eq('client_id', clientId)
        .eq('run_id', runId);
    if (error) throw new Error(error.message);
};

export const deleteAguinaldoRun = async (id: string): Promise<void> => {
    const { error } = await db().from('aguinaldo_runs').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

export const getAguinaldoLines = async (
    clientId: string,
    runId?: string
): Promise<AguinaldoLine[]> => {
    let query = db()
        .from('aguinaldo_lines')
        .select('*')
        .eq('client_id', clientId)
        .order('employee_name', { ascending: true });
    if (runId) query = query.eq('run_id', runId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapAguinaldoLineRow);
};

export interface AguinaldoLineInput {
    employee_id: string;
    gross_total: number;
    amount: number;
    detail: AguinaldoLineDetail[];
    employee_name: string;
}

export const saveAguinaldoLines = async (
    clientId: string,
    runId: string,
    lines: AguinaldoLineInput[]
): Promise<AguinaldoLine[]> => {
    if (lines.length === 0) {
        const { error } = await db()
            .from('aguinaldo_lines')
            .delete()
            .eq('client_id', clientId)
            .eq('run_id', runId);
        if (error) throw new Error(error.message);
        return [];
    }
    const rows = lines.map(line => ({
        client_id: clientId,
        run_id: runId,
        employee_id: line.employee_id,
        gross_total: line.gross_total,
        amount: line.amount,
        detail: line.detail,
        employee_name: line.employee_name,
    }));
    const { data, error } = await db()
        .from('aguinaldo_lines')
        .upsert(rows, { onConflict: 'run_id,employee_id' })
        .select('*');
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapAguinaldoLineRow);
};

export const setAguinaldoLineSigned = async (
    id: string,
    signed: boolean
): Promise<AguinaldoLine> => {
    const { data, error } = await db()
        .from('aguinaldo_lines')
        .update({ signed })
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapAguinaldoLineRow(data as Row);
};

export const approveAguinaldoRun = async (runId: string): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('approve_aguinaldo_run', { p_run_id: runId });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

export const registerAguinaldoLinePayment = async (
    lineId: string,
    method: ServicePaymentMethod
): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('register_aguinaldo_line_payment', {
        p_line_id: lineId,
        p_method: method,
    });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

// ---------- Liquidaciones ----------

export const getSettlements = async (clientId: string): Promise<Settlement[]> => {
    const { data, error } = await db()
        .from('settlements')
        .select('*')
        .eq('client_id', clientId)
        .order('termination_date', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapSettlementRow);
};

export interface SettlementInput {
    employee_id: string;
    termination_date: string;
    reason: SettlementReason;
    with_responsibility: boolean;
    hire_date?: string | null;
    monthly_salary: number;
    seniority_days: number;
    pending_days: number;
    regular_hours: number;
    overtime_hours: number;
    holidays_worked: number;
    aguinaldo_income: number;
    pending_salary: number;
    vacation_days: number;
    vacation_amount: number;
    aguinaldo_amount: number;
    notice_days: number;
    notice_amount: number;
    severance_days: number;
    severance_amount: number;
    other_income: number;
    gross: number;
    meal: number;
    other_deductions: number;
    net: number;
    notes?: string | null;
    breakdown?: Record<string, unknown>;
}

export const createSettlement = async (
    clientId: string,
    input: SettlementInput
): Promise<Settlement> => {
    const { data, error } = await db()
        .from('settlements')
        .insert({
            client_id: clientId,
            ...input,
            notes: input.notes || null,
            breakdown: input.breakdown ?? {},
            status: 'draft',
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapSettlementRow(data as Row);
};

export const updateSettlement = async (
    id: string,
    patch: Partial<SettlementInput>
): Promise<Settlement> => {
    const { data, error } = await db()
        .from('settlements')
        .update({ ...patch })
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapSettlementRow(data as Row);
};

export const deleteSettlement = async (id: string): Promise<void> => {
    const { error } = await db().from('settlements').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

export const approveSettlement = async (settlementId: string): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('approve_settlement', {
        p_settlement_id: settlementId,
    });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

export const registerSettlementPayment = async (
    settlementId: string,
    method: ServicePaymentMethod
): Promise<Record<string, unknown>> => {
    const { data, error } = await db().rpc('register_settlement_payment', {
        p_settlement_id: settlementId,
        p_method: method,
    });
    if (error) throw new Error(error.message);
    return (data ?? {}) as Record<string, unknown>;
};

export const setSettlementSigned = async (
    id: string,
    signed: boolean
): Promise<Settlement> => {
    const { data, error } = await db()
        .from('settlements')
        .update({ signed })
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapSettlementRow(data as Row);
};
