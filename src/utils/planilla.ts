import type {
    Advance,
    AdvanceStatus,
    AguinaldoRunStatus,
    PayrollPeriodStatus,
    PersonalAccountStatus,
    SettlementReason,
    SettlementStatus,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

type Translate = (key: TranslationKey) => string;

const PAYROLL_STATUS_KEYS: Record<PayrollPeriodStatus, TranslationKey> = {
    draft: 'payroll.status.draft',
    review: 'payroll.status.review',
    approved: 'payroll.status.approved',
    paid: 'payroll.status.paid',
};

const AGUINALDO_STATUS_KEYS: Record<AguinaldoRunStatus, TranslationKey> = {
    draft: 'aguinaldo.status.draft',
    approved: 'aguinaldo.status.approved',
    paid: 'aguinaldo.status.paid',
};

const SETTLEMENT_STATUS_KEYS: Record<SettlementStatus, TranslationKey> = {
    draft: 'settlements.status.draft',
    approved: 'settlements.status.approved',
    paid: 'settlements.status.paid',
};

const SETTLEMENT_REASON_KEYS: Record<SettlementReason, TranslationKey> = {
    renuncia: 'settlements.reason.renuncia',
    despido: 'settlements.reason.despido',
    mutuo_acuerdo: 'settlements.reason.mutuo_acuerdo',
    periodo_prueba: 'settlements.reason.periodo_prueba',
    otro: 'settlements.reason.otro',
};

const ACCOUNT_STATUS_KEYS: Record<PersonalAccountStatus, TranslationKey> = {
    pendiente: 'accounts.status.pendiente',
    rebajado: 'accounts.status.rebajado',
    pagado: 'accounts.status.pagado',
    gerencia: 'accounts.status.gerencia',
};

const ADVANCE_STATUS_KEYS: Record<AdvanceStatus, TranslationKey> = {
    pendiente: 'advances.estado.pendiente',
    rebajado: 'advances.estado.rebajado',
};

export const payrollStatusLabel = (status: PayrollPeriodStatus, t: Translate): string =>
    t(PAYROLL_STATUS_KEYS[status]);

export const payrollStatusColor = (status: PayrollPeriodStatus): string => {
    switch (status) {
        case 'draft':
            return 'default';
        case 'review':
            return 'gold';
        case 'approved':
            return 'blue';
        case 'paid':
            return 'green';
    }
};

export const aguinaldoStatusLabel = (status: AguinaldoRunStatus, t: Translate): string =>
    t(AGUINALDO_STATUS_KEYS[status]);

export const settlementStatusLabel = (status: SettlementStatus, t: Translate): string =>
    t(SETTLEMENT_STATUS_KEYS[status]);

export const settlementStatusColor = (status: SettlementStatus): string => {
    switch (status) {
        case 'draft':
            return 'default';
        case 'approved':
            return 'blue';
        case 'paid':
            return 'green';
    }
};

export const settlementReasonLabel = (reason: SettlementReason, t: Translate): string =>
    t(SETTLEMENT_REASON_KEYS[reason]);

export const accountStatusLabel = (status: PersonalAccountStatus, t: Translate): string =>
    t(ACCOUNT_STATUS_KEYS[status]);

export const accountStatusColor = (status: PersonalAccountStatus): string => {
    switch (status) {
        case 'pendiente':
            return 'gold';
        case 'rebajado':
            return 'blue';
        case 'pagado':
            return 'green';
        case 'gerencia':
            return 'purple';
    }
};

export const advanceStatusLabel = (status: AdvanceStatus, t: Translate): string =>
    t(ADVANCE_STATUS_KEYS[status]);

export const advanceStatusColor = (status: AdvanceStatus): string =>
    status === 'rebajado' ? 'blue' : 'gold';

/** Reemplaza marcadores {clave} en una traducción. */
export const formatTranslation = (
    template: string,
    values: Record<string, string | number>
): string =>
    template.replace(/\{(\w+)\}/g, (match, key: string) =>
        key in values ? String(values[key]) : match
    );

/** Formatea una tasa decimal (0.1083) como porcentaje legible (10,83%). */
export const formatRatePercent = (rate: number, language: 'en' | 'es' = 'es'): string =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format((Number.isFinite(rate) ? rate : 0) * 100) + '%';

export const parseRatePercent = (percent: number): number => {
    const value = Number(percent);
    return Number.isFinite(value) ? Math.round(value * 10000) / 1000000 : 0;
};

export const pendingAccountsFor = (
    accounts: readonly { id: string; employee_id: string; estado: string; monto: number }[],
    employeeId: string
): { id: string; monto: number }[] =>
    accounts
        .filter(account => account.employee_id === employeeId && account.estado === 'pendiente')
        .map(account => ({ id: account.id, monto: account.monto }));

export const pendingAdvancesFor = (
    advances: readonly Advance[],
    employeeId: string
): Advance[] =>
    advances.filter(advance => advance.employee_id === employeeId && advance.estado === 'pendiente');

export const sortByName = <T extends { employee_name?: string | null; employee_id: string }>(
    rows: readonly T[]
): T[] =>
    [...rows].sort((a, b) =>
        (a.employee_name || a.employee_id).localeCompare(b.employee_name || b.employee_id)
    );

const pad = (value: number): string => String(value).padStart(2, '0');

export const monthBounds = (year: number, month: number): { start: string; end: string } => {
    const lastDay = new Date(year, month, 0).getDate();
    return {
        start: `${year}-${pad(month)}-01`,
        end: `${year}-${pad(month)}-${pad(lastDay)}`,
    };
};

export type ApprovalErrorCode = 'net_mismatch' | 'accounts_changed' | 'advances_changed';

export interface ApprovalErrorDescription {
    code: ApprovalErrorCode;
    employeeName: string;
}

const APPROVAL_ERROR_PATTERNS: Array<{
    code: ApprovalErrorCode;
    pattern: RegExp;
}> = [
    {
        code: 'net_mismatch',
        pattern: /El neto de (.+?) no coincide con bruto menos rebajos\. Recalculá la planilla\./,
    },
    {
        code: 'accounts_changed',
        pattern: /Las cuentas personales de (.+?) cambiaron o ya se rebajaron\. Recalculá la planilla\./,
    },
    {
        code: 'advances_changed',
        pattern: /Los vales de (.+?) cambiaron o ya se rebajaron\. Recalculá la planilla\./,
    },
];

const APPROVAL_ERROR_KEYS: Record<ApprovalErrorCode, TranslationKey> = {
    net_mismatch: 'approvalError.netMismatch',
    accounts_changed: 'approvalError.accountsChanged',
    advances_changed: 'approvalError.advancesChanged',
};

const errorMessageFrom = (error: unknown): string => {
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object' && 'message' in error) {
        const message = (error as { message?: unknown }).message;
        return typeof message === 'string' ? message : '';
    }
    return '';
};

/** Reconoce los errores de validación de la migración 009 al aprobar planilla. */
export const describeApprovalError = (error: unknown): ApprovalErrorDescription | null => {
    const message = errorMessageFrom(error);
    if (!message) return null;
    for (const { code, pattern } of APPROVAL_ERROR_PATTERNS) {
        const match = message.match(pattern);
        if (match?.[1]) return { code, employeeName: match[1].trim() };
    }
    return null;
};

/** Devuelve un mensaje limpio y traducido, sin texto técnico de Supabase. */
export const approvalErrorMessage = (
    error: unknown,
    t: Translate,
    fallbackKey: TranslationKey = 'payroll.approveFail'
): string => {
    const described = describeApprovalError(error);
    if (!described) return t(fallbackKey);
    return formatTranslation(t(APPROVAL_ERROR_KEYS[described.code]), {
        name: described.employeeName,
    });
};

const breakdownOf = (
    settlement: { breakdown?: unknown } | null | undefined
): Record<string, unknown> => {
    const breakdown = settlement?.breakdown;
    return breakdown && typeof breakdown === 'object'
        ? breakdown as Record<string, unknown>
        : {};
};

export const settlementRequiresManualSeverance = (
    settlement: { breakdown?: unknown } | null | undefined
): boolean => breakdownOf(settlement).requiere_cesantia_manual === true;

export const settlementManualSeveranceMissing = (
    settlement: { breakdown?: unknown } | null | undefined
): boolean => {
    if (!settlementRequiresManualSeverance(settlement)) return false;
    return breakdownOf(settlement).cesantia_manual_ingresada !== true;
};

/** Las cuentas importadas de Invu no se borran desde la app: se corrige el estado. */
export const personalAccountCanBeDeleted = (
    account: { source?: string | null } | null | undefined
): boolean => account?.source !== 'invu';
