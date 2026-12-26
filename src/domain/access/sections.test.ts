import { describe, it, expect } from 'vitest';
import { can, type Permission, type UserRole } from '../auth/roles';
import {
    FALLBACK_SECTION_OVERRIDES,
    SECTION_KEYS,
    buildSectionAccessMatrix,
    buildSectionOverrides,
    effectiveSectionAccess,
    matrixToOverrides,
    roleHasSectionCodeAccess,
} from './sections';

const hasPermission = (role: UserRole) => (permission: Permission) => can(role, permission);

describe('section access rules', () => {
    it('always lets consultants see every section, even if all is off', () => {
        for (const section of SECTION_KEYS) {
            expect(
                effectiveSectionAccess('consultant', section, { all: { [section]: false } }, () => false)
            ).toBe(true);
        }
    });

    it('lets role=all turn a section off for the whole restaurant', () => {
        for (const role of ['owner', 'manager', 'kitchen_lead', 'floor_lead', 'staff', 'accountant'] as const) {
            expect(
                effectiveSectionAccess(role, 'sales', { all: { sales: false } }, hasPermission(role))
            ).toBe(false);
            expect(
                effectiveSectionAccess(role, 'service', { all: { service: false } }, hasPermission(role))
            ).toBe(false);
        }
    });

    it('defaults sales to owner, manager, kitchen_lead and floor_lead', () => {
        for (const role of ['owner', 'manager', 'kitchen_lead', 'floor_lead'] as const) {
            expect(effectiveSectionAccess(role, 'sales', {}, hasPermission(role))).toBe(true);
        }
        expect(effectiveSectionAccess('staff', 'sales', {}, hasPermission('staff'))).toBe(false);
        expect(effectiveSectionAccess('accountant', 'sales', {}, hasPermission('accountant'))).toBe(false);
    });

    it('allows opening or closing sales per role with a stored override', () => {
        expect(
            effectiveSectionAccess('staff', 'sales', { staff: { sales: true } }, hasPermission('staff'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('accountant', 'sales', { accountant: { sales: true } }, hasPermission('accountant'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('owner', 'sales', { owner: { sales: false } }, hasPermission('owner'))
        ).toBe(false);
    });

    it('never lets a stored access grant a permission absent in code', () => {
        expect(
            effectiveSectionAccess('staff', 'payroll', { staff: { payroll: true } }, hasPermission('staff'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('floor_lead', 'payroll', { floor_lead: { payroll: true } }, hasPermission('floor_lead'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('staff', 'personal', { staff: { personal: true } }, hasPermission('staff'))
        ).toBe(false);
    });

    it('hides sections with stored false when the role has permission', () => {
        expect(
            effectiveSectionAccess('owner', 'payroll', { owner: { payroll: false } }, hasPermission('owner'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('owner', 'personal', {}, hasPermission('owner'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('accountant', 'ccss', {}, hasPermission('accountant'))
        ).toBe(true);
    });

    it('treats waste like other sections: only hides, never grants', () => {
        expect(
            effectiveSectionAccess('kitchen_lead', 'waste', {}, hasPermission('kitchen_lead'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('kitchen_lead', 'waste', { kitchen_lead: { waste: false } }, hasPermission('kitchen_lead'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('kitchen_lead', 'waste', { all: { waste: false } }, hasPermission('kitchen_lead'))
        ).toBe(false);
        // staff/accountant no tienen waste.view en el código: ni con acceso guardado.
        expect(
            effectiveSectionAccess('staff', 'waste', { staff: { waste: true } }, hasPermission('staff'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('accountant', 'waste', { accountant: { waste: true } }, hasPermission('accountant'))
        ).toBe(false);
        expect(roleHasSectionCodeAccess('floor_lead', 'waste', hasPermission('floor_lead'))).toBe(true);
        expect(roleHasSectionCodeAccess('staff', 'waste', hasPermission('staff'))).toBe(false);
    });

    it('treats closings and commissions like other sections: only hides, never grants', () => {
        expect(
            effectiveSectionAccess('manager', 'closings', {}, hasPermission('manager'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('manager', 'closings', { manager: { closings: false } }, hasPermission('manager'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('manager', 'closings', { all: { closings: false } }, hasPermission('manager'))
        ).toBe(false);
        // Sin closings.view en el código (kitchen_lead/floor_lead/staff/accountant)
        // ni guardado abre la sección.
        for (const role of ['kitchen_lead', 'floor_lead', 'staff', 'accountant'] as const) {
            expect(
                effectiveSectionAccess(role, 'closings', { [role]: { closings: true } }, hasPermission(role))
            ).toBe(false);
        }
        // Comisiones: floor_lead sí tiene permiso en código; kitchen_lead no.
        expect(
            effectiveSectionAccess('floor_lead', 'commissions', {}, hasPermission('floor_lead'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('floor_lead', 'commissions', { floor_lead: { commissions: false } }, hasPermission('floor_lead'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('kitchen_lead', 'commissions', { kitchen_lead: { commissions: true } }, hasPermission('kitchen_lead'))
        ).toBe(false);
    });

    it('treats inventory (count) like other sections: only hides, never grants', () => {
        expect(
            effectiveSectionAccess('kitchen_lead', 'inventory', {}, hasPermission('kitchen_lead'))
        ).toBe(true);
        expect(
            effectiveSectionAccess('kitchen_lead', 'inventory', { kitchen_lead: { inventory: false } }, hasPermission('kitchen_lead'))
        ).toBe(false);
        expect(
            effectiveSectionAccess('manager', 'inventory', { all: { inventory: false } }, hasPermission('manager'))
        ).toBe(false);
        // staff/accountant no tienen stock.view: ni con acceso guardado.
        expect(
            effectiveSectionAccess('staff', 'inventory', { staff: { inventory: true } }, hasPermission('staff'))
        ).toBe(false);
    });

    it('keeps ventas configurable for roles without other operation permissions', () => {
        expect(roleHasSectionCodeAccess('staff', 'sales', hasPermission('staff'))).toBe(true);
        expect(roleHasSectionCodeAccess('staff', 'payroll', hasPermission('staff'))).toBe(false);
        expect(roleHasSectionCodeAccess('congress' as UserRole, 'sales')).toBe(false);
    });

    it('reads rows and falls back to defaults without sales', () => {
        const overrides = buildSectionOverrides([
            { role: 'all', section: 'clock', allowed: false },
            { role: 'owner', section: 'payroll', allowed: false },
            { role: 'staff', section: 'sales', allowed: true },
            { role: 'unknown', section: 'sales', allowed: true },
        ]);
        expect(overrides).toEqual({
            all: { clock: false },
            owner: { payroll: false },
            staff: { sales: true },
        });
        expect(effectiveSectionAccess('owner', 'sales', FALLBACK_SECTION_OVERRIDES, hasPermission('owner'))).toBe(false);
        expect(effectiveSectionAccess('staff', 'sales', FALLBACK_SECTION_OVERRIDES, hasPermission('staff'))).toBe(false);
    });

    it('builds the panel matrix and skips locked cells when saving', () => {
        const matrix = buildSectionAccessMatrix({
            all: { clock: false },
            staff: { sales: true, payroll: true },
        });
        expect(matrix.all.clock).toBe(false);
        expect(matrix.staff.sales).toBe(true);
        expect(matrix.staff.payroll).toBe(false);
        expect(matrix.owner.payroll).toBe(true);

        const overrides = matrixToOverrides(matrix);
        expect(overrides.staff?.payroll).toBeUndefined();
        expect(overrides.staff?.sales).toBe(true);
        expect(overrides.all?.clock).toBe(false);
    });
});
