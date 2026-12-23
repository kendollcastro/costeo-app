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
    | 'payslips.view';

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
        'payslips.view',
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
        'payslips.view',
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

export const can = (role: UserRole | null | undefined, permission: Permission): boolean => {
    if (!role) return false;
    return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
};

export const roleCanAccessModule = (
    role: UserRole | null | undefined,
    module: ModuleKey
): boolean => can(role, MODULE_PERMISSIONS[module]);
