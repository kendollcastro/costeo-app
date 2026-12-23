import { describe, it, expect } from 'vitest';
import { USER_ROLES, can, isUserRole, roleCanAccessModule } from './roles';

describe('roles', () => {
    it('recognises only the supported roles', () => {
        expect(USER_ROLES).toEqual([
            'consultant',
            'owner',
            'manager',
            'kitchen_lead',
            'floor_lead',
            'staff',
            'accountant',
        ]);
        expect(isUserRole('owner')).toBe(true);
        expect(isUserRole('restaurant_admin')).toBe(false);
        expect(isUserRole(undefined)).toBe(false);
    });

    it('gives consultants access to every module', () => {
        expect(roleCanAccessModule('consultant', 'dashboard')).toBe(true);
        expect(roleCanAccessModule('consultant', 'pos')).toBe(true);
        expect(roleCanAccessModule('consultant', 'inventory')).toBe(true);
        expect(roleCanAccessModule('consultant', 'recipes')).toBe(true);
        expect(roleCanAccessModule('consultant', 'profitability')).toBe(true);
        expect(roleCanAccessModule('consultant', 'operation')).toBe(true);
        expect(can('consultant', 'clients.manage')).toBe(true);
        expect(can('consultant', 'compensation.edit')).toBe(true);
    });

    it('lets kitchen_lead manage inventory and recipes but not POS or salaries', () => {
        expect(can('kitchen_lead', 'inventory.edit')).toBe(true);
        expect(can('kitchen_lead', 'recipes.edit')).toBe(true);
        expect(can('kitchen_lead', 'pos.use')).toBe(false);
        expect(can('kitchen_lead', 'compensation.view')).toBe(false);
        expect(can('kitchen_lead', 'profitability.view')).toBe(false);
    });

    it('limits salaries to owner, manager, consultant (edit) and accountant (read-only)', () => {
        expect(can('manager', 'compensation.view')).toBe(true);
        expect(can('manager', 'compensation.edit')).toBe(true);
        for (const role of ['kitchen_lead', 'floor_lead', 'staff'] as const) {
            expect(can(role, 'compensation.view')).toBe(false);
            expect(can(role, 'compensation.edit')).toBe(false);
        }
        expect(can('owner', 'compensation.view')).toBe(true);
        expect(can('accountant', 'compensation.view')).toBe(true);
        expect(can('accountant', 'compensation.edit')).toBe(false);
    });

    it('scopes personal, schedules and clock permissions by role', () => {
        expect(can('kitchen_lead', 'schedules.edit')).toBe(true);
        expect(can('floor_lead', 'schedules.edit')).toBe(true);
        expect(can('staff', 'schedules.view')).toBe(true);
        expect(can('staff', 'schedules.edit')).toBe(false);
        expect(can('staff', 'personal.view')).toBe(false);
        expect(can('accountant', 'personal.view')).toBe(true);
        expect(can('accountant', 'personal.edit')).toBe(false);
        expect(can('owner', 'clock.manage')).toBe(true);
        expect(can('kitchen_lead', 'clock.view')).toBe(true);
        expect(can('kitchen_lead', 'clock.manage')).toBe(false);
    });

    it('limits staff and accountants to their own operational area', () => {
        expect(can('staff', 'pos.use')).toBe(true);
        expect(can('staff', 'inventory.view')).toBe(false);
        expect(can('staff', 'recipes.view')).toBe(false);
        expect(can('staff', 'settings.manage')).toBe(false);
        expect(can('accountant', 'settings.manage')).toBe(false);
        expect(can('accountant', 'pos.use')).toBe(false);
    });

    it('scopes the 10% service permissions by role', () => {
        for (const role of USER_ROLES) {
            expect(can(role, 'service.view')).toBe(true);
        }
        for (const role of ['consultant', 'owner', 'manager', 'floor_lead', 'accountant'] as const) {
            expect(can(role, 'service.viewAll')).toBe(true);
        }
        for (const role of ['kitchen_lead', 'staff'] as const) {
            expect(can(role, 'service.viewAll')).toBe(false);
        }
        for (const role of ['consultant', 'owner', 'manager', 'floor_lead'] as const) {
            expect(can(role, 'service.manage')).toBe(true);
        }
        for (const role of ['kitchen_lead', 'staff', 'accountant'] as const) {
            expect(can(role, 'service.manage')).toBe(false);
        }
        expect(can('owner', 'service.approve')).toBe(true);
        for (const role of ['consultant', 'manager', 'floor_lead', 'kitchen_lead', 'staff', 'accountant'] as const) {
            expect(can(role, 'service.approve')).toBe(false);
        }
        for (const role of ['consultant', 'owner', 'manager'] as const) {
            expect(can(role, 'service.pay')).toBe(true);
        }
        for (const role of ['floor_lead', 'kitchen_lead', 'staff', 'accountant'] as const) {
            expect(can(role, 'service.pay')).toBe(false);
        }
        expect(can('floor_lead', 'settings.manage')).toBe(false);
    });

    it('scopes planilla, CCSS, aguinaldo, liquidaciones and personal accounts by role', () => {
        for (const role of ['consultant', 'owner', 'manager', 'accountant'] as const) {
            expect(can(role, 'payroll.view')).toBe(true);
            expect(can(role, 'aguinaldo.view')).toBe(true);
            expect(can(role, 'settlements.view')).toBe(true);
            expect(can(role, 'ccss.view')).toBe(true);
            expect(can(role, 'payslips.view')).toBe(true);
        }
        for (const role of ['kitchen_lead', 'floor_lead', 'staff'] as const) {
            expect(can(role, 'payroll.view')).toBe(false);
            expect(can(role, 'aguinaldo.view')).toBe(false);
            expect(can(role, 'settlements.view')).toBe(false);
            expect(can(role, 'ccss.view')).toBe(false);
            expect(can(role, 'payslips.view')).toBe(true);
        }

        for (const role of ['consultant', 'owner', 'manager'] as const) {
            expect(can(role, 'payroll.manage')).toBe(true);
            expect(can(role, 'payroll.pay')).toBe(true);
            expect(can(role, 'aguinaldo.manage')).toBe(true);
            expect(can(role, 'aguinaldo.pay')).toBe(true);
            expect(can(role, 'settlements.manage')).toBe(true);
            expect(can(role, 'settlements.pay')).toBe(true);
        }
        for (const role of ['accountant', 'kitchen_lead', 'floor_lead', 'staff'] as const) {
            expect(can(role, 'payroll.manage')).toBe(false);
            expect(can(role, 'payroll.pay')).toBe(false);
            expect(can(role, 'payroll.approve')).toBe(false);
            expect(can(role, 'aguinaldo.manage')).toBe(false);
            expect(can(role, 'aguinaldo.approve')).toBe(false);
            expect(can(role, 'aguinaldo.pay')).toBe(false);
            expect(can(role, 'settlements.manage')).toBe(false);
            expect(can(role, 'settlements.approve')).toBe(false);
            expect(can(role, 'settlements.pay')).toBe(false);
        }
        // Quien registra no aprueba: solo owner aprueba.
        expect(can('owner', 'payroll.approve')).toBe(true);
        expect(can('owner', 'aguinaldo.approve')).toBe(true);
        expect(can('owner', 'settlements.approve')).toBe(true);
        for (const role of ['consultant', 'manager'] as const) {
            expect(can(role, 'payroll.approve')).toBe(false);
            expect(can(role, 'aguinaldo.approve')).toBe(false);
            expect(can(role, 'settlements.approve')).toBe(false);
        }

        for (const role of ['consultant', 'owner', 'manager', 'floor_lead', 'accountant'] as const) {
            expect(can(role, 'personalAccounts.view')).toBe(true);
        }
        for (const role of ['kitchen_lead', 'staff'] as const) {
            expect(can(role, 'personalAccounts.view')).toBe(false);
        }
        for (const role of ['consultant', 'owner', 'manager', 'floor_lead'] as const) {
            expect(can(role, 'personalAccounts.manage')).toBe(true);
        }
        for (const role of ['accountant', 'kitchen_lead', 'staff'] as const) {
            expect(can(role, 'personalAccounts.manage')).toBe(false);
        }
    });

    it('returns false when there is no role', () => {
        expect(can(null, 'dashboard.view')).toBe(false);
        expect(roleCanAccessModule(undefined, 'dashboard')).toBe(false);
    });
});
