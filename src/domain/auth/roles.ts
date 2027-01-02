import type { ModuleKey } from '../../types';

export const USER_ROLES = [
    'consultant',
    'owner',
    'manager',
    'kitchen_lead',
    'floor_lead',
    'staff',
    'accountant',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type Permission =
    | 'dashboard.view'
    | 'clients.manage'
    | 'settings.manage'
    | 'inventory.view'
    | 'inventory.edit'
    | 'recipes.view'
    | 'recipes.edit'
    | 'pos.use'
    | 'profitability.view'
    | 'operation.view'
    | 'results.view'
    | 'personal.view'
    | 'personal.edit'
    | 'schedules.view'
    | 'schedules.edit'
    | 'clock.view'
    | 'clock.manage'
    | 'profiles.manage'
    | 'compensation.view'
    | 'compensation.edit'
    | 'service.view'
    | 'service.viewAll'
    | 'service.manage'
    | 'service.approve'
    | 'service.pay'
    | 'payroll.view'
    | 'payroll.manage'
    | 'payroll.approve'
    | 'payroll.pay'
    | 'personalAccounts.view'
    | 'personalAccounts.manage'
    | 'aguinaldo.view'
    | 'aguinaldo.manage'
    | 'aguinaldo.approve'
    | 'aguinaldo.pay'
    | 'settlements.view'
    | 'settlements.manage'
    | 'settlements.approve'
    | 'settlements.pay'
    | 'ccss.view'
    | 'payslips.view'
    | 'waste.view'
    | 'waste.create'
    | 'waste.review'
    | 'waste.load'
    | 'closings.view'
    | 'closings.manage'
    | 'commissions.view'
    | 'commissions.register'
    | 'commissions.pay'
    | 'payables.view'
    | 'payables.manage'
    | 'payables.approve'
    | 'stock.view'
    | 'stock.count'
    | 'stock.review'
    | 'prospects.manage'
    | 'tasks.view';

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
    consultant: [
        'dashboard.view',
        'clients.manage',
        'settings.manage',
        'inventory.view',
        'inventory.edit',
        'recipes.view',
        'recipes.edit',
        'pos.use',
        'profitability.view',
        'operation.view',
        'results.view',
        'prospects.manage',
        'tasks.view',
        'personal.view',
        'personal.edit',
        'schedules.view',
        'schedules.edit',
        'clock.view',
        'clock.manage',
        'profiles.manage',
        'compensation.view',
        'compensation.edit',
        'service.view',
        'service.viewAll',
        'service.manage',
        'service.pay',
        'payroll.view',
        'payroll.manage',
        'payroll.pay',
        'personalAccounts.view',
        'personalAccounts.manage',
        'aguinaldo.view',
        'aguinaldo.manage',
        'aguinaldo.pay',
        'settlements.view',
        'settlements.manage',
        'settlements.pay',
        'ccss.view',
        'payslips.view',
        'waste.view',
        'waste.create',
        'waste.review',
        'waste.load',
        'closings.view',
        'closings.manage',
        'commissions.view',
        'commissions.register',
        'commissions.pay',
        'payables.view',
        'payables.manage',
        'payables.approve',
        'stock.view',
        'stock.count',
        'stock.review',
    ],
    owner: [
        'dashboard.view',
        'settings.manage',
        'inventory.view',
        'inventory.edit',
        'recipes.view',
        'recipes.edit',
        'pos.use',
        'profitability.view',
        'operation.view',
        'results.view',
        'prospects.manage',
        'tasks.view',
        'personal.view',
        'personal.edit',
        'schedules.view',
        'schedules.edit',
        'clock.view',
        'clock.manage',
        'profiles.manage',
        'compensation.view',
        'compensation.edit',
        'service.view',
        'service.viewAll',
        'service.manage',
        'service.approve',
        'service.pay',
        'payroll.view',
        'payroll.manage',
        'payroll.approve',
        'payroll.pay',
        'personalAccounts.view',
        'personalAccounts.manage',
        'aguinaldo.view',
        'aguinaldo.manage',
        'aguinaldo.approve',
        'aguinaldo.pay',
        'settlements.view',
        'settlements.manage',
        'settlements.approve',
        'settlements.pay',
        'ccss.view',
        'payslips.view',
        'waste.view',
        'waste.create',
        'waste.review',
        'closings.view',
        'closings.manage',
        'commissions.view',
        'commissions.register',
        'commissions.pay',
        'payables.view',
        'payables.manage',
        'payables.approve',
        'stock.view',
        'stock.count',
        'stock.review',
    ],
    manager: [
        'dashboard.view',
        'settings.manage',
        'inventory.view',
        'inventory.edit',
        'recipes.view',
        'recipes.edit',
        'pos.use',
        'profitability.view',
        'operation.view',
        'results.view',
        'prospects.manage',
        'tasks.view',
        'personal.view',
        'personal.edit',
        'schedules.view',
        'schedules.edit',
        'clock.view',
        'clock.manage',
        'profiles.manage',
        'compensation.view',
        'compensation.edit',
        'service.view',
        'service.viewAll',
        'service.manage',
        'service.pay',
        'payroll.view',
        'payroll.manage',
        'payroll.pay',
        'personalAccounts.view',
        'personalAccounts.manage',
        'aguinaldo.view',
        'aguinaldo.manage',
        'aguinaldo.pay',
        'settlements.view',
        'settlements.manage',
        'settlements.pay',
        'ccss.view',
        'payslips.view',
        'waste.view',
        'waste.create',
        'waste.review',
        'closings.view',
        'commissions.view',
        'commissions.register',
        'commissions.pay',
        'payables.view',
        'payables.manage',
        'stock.view',
        'stock.count',
        'stock.review',
    ],
    kitchen_lead: [
        'dashboard.view',
        'inventory.view',
        'inventory.edit',
        'recipes.view',
        'recipes.edit',
        'operation.view',
        'personal.view',
        'schedules.view',
        'schedules.edit',
        'clock.view',
        'service.view',
        'waste.view',
        'waste.create',
        'stock.view',
        'stock.count',
    ],
    floor_lead: [
        'dashboard.view',
        'pos.use',
        'operation.view',
        'personal.view',
        'schedules.view',
        'schedules.edit',
        'clock.view',
        'service.view',
        'service.viewAll',
        'service.manage',
        'personalAccounts.view',
        'personalAccounts.manage',
        'waste.view',
        'waste.create',
        'commissions.view',
        'commissions.register',
        'stock.view',
        'stock.count',
    ],
    staff: [
        'dashboard.view',
        'pos.use',
        'operation.view',
        'schedules.view',
        'service.view',
        'payslips.view',
    ],
    accountant: [
        'dashboard.view',
        'operation.view',
        'results.view',
        'personal.view',
        'compensation.view',
        'service.view',
        'service.viewAll',
        'payroll.view',
        'personalAccounts.view',
        'aguinaldo.view',
        'settlements.view',
        'ccss.view',
        'payslips.view',
        'payables.view',
    ],
};

export const MODULE_PERMISSIONS: Record<ModuleKey, Permission> = {
    dashboard: 'dashboard.view',
    pos: 'pos.use',
    inventory: 'inventory.view',
    recipes: 'recipes.view',
    profitability: 'profitability.view',
    operation: 'operation.view',
};

export const isUserRole = (value: unknown): value is UserRole =>
    typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);

/** Roles que el consultor puede asignar desde el modal de restaurantes. */
export const ASSIGNABLE_USER_ROLES = [
    'owner',
    'manager',
    'kitchen_lead',
    'floor_lead',
    'staff',
    'accountant',
] as const;

export type AssignableUserRole = (typeof ASSIGNABLE_USER_ROLES)[number];

export const isAssignableUserRole = (value: unknown): value is AssignableUserRole =>
    typeof value === 'string' && (ASSIGNABLE_USER_ROLES as readonly string[]).includes(value);

export const CONSULTANT_REASSIGN_ERROR = 'CONSULTANT_REASSIGN';

export interface AssignUserAccount {
    id?: string | null;
    email?: string | null;
    role: UserRole;
}

/**
 * Bloquea reasignar una cuenta de consultor o al propio usuario conectado.
 * Ambos casos comparten el mismo mensaje para no perder acceso por error.
 */
export const assignUserBlockedReason = (
    target: AssignUserAccount,
    currentUser: { id?: string | null; email?: string | null } | null | undefined
): 'consultant' | null => {
    const targetEmail = (target.email ?? '').trim().toLowerCase();
    const currentEmail = (currentUser?.email ?? '').trim().toLowerCase();
    const sameId = Boolean(currentUser?.id && target.id && currentUser.id === target.id);
    const sameEmail = Boolean(targetEmail && currentEmail && targetEmail === currentEmail);
    if (target.role === 'consultant' || sameId || sameEmail) {
        return 'consultant';
    }
    return null;
};

export const assignmentRequiresClientConfirmation = (
    currentClientId: string | null | undefined,
    nextClientId: string
): boolean => Boolean(currentClientId && currentClientId !== nextClientId);

export const warnsAllSalaries = (role: UserRole | null | undefined): boolean =>
    role === 'owner' || role === 'manager';

export const can = (role: UserRole | null | undefined, permission: Permission): boolean => {
    if (!role) return false;
    return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
};

export const roleCanAccessModule = (
    role: UserRole | null | undefined,
    module: ModuleKey
): boolean => can(role, MODULE_PERMISSIONS[module]);
