import { describe, expect, it } from 'vitest';
import type { VendorBillRow } from '../../types';
import { dueKey, fullAmounts, openVendorGroups, readableBillNumber, shiftMonth, summarizeSelection } from './openList';

const row = (overrides: Partial<VendorBillRow>): VendorBillRow => ({
    id: 'a', vendor_id: 'v1', vendor_name: 'Uno', hacienda_key: null, invoice_number: 'F-1',
    issue_date: '2026-01-01', due_date: '2026-01-10', currency: 'CRC', total: 1000, credits: 0, paid: 0,
    balance: 1000, state: 'vencida', days_left: -3, approved_at: null, approved_by_name: '', invu_po: '',
    in_folder: true, notes: '', source: 'manual', created_by: null, void_reason: '', ...overrides,
});

describe('lista de por pagar', () => {
    it('pone primero al proveedor con la factura más atrasada', () => {
        const groups = openVendorGroups([
            row({ id: 'a', vendor_id: 'v1', vendor_name: 'Alfa', due_date: '2026-01-20', state: 'por_vencer', days_left: 7 }),
            row({ id: 'b', vendor_id: 'v2', vendor_name: 'Zeta', due_date: '2026-01-12' }),
            row({ id: 'c', vendor_id: 'v2', vendor_name: 'Zeta', due_date: '2026-01-05', days_left: -8 }),
        ]);
        expect(groups.map(g => g.vendorName)).toEqual(['Zeta', 'Alfa']);
        expect(groups[0]).toMatchObject({ overdueCount: 2, daysLeft: -8, balance: 2000 });
        expect(groups[0].rows).toHaveLength(2);
    });

    it('las facturas van por emisión, aunque el atraso salga de otra', () => {
        const [group] = openVendorGroups([
            row({ id: 'a', issue_date: '2026-01-04', due_date: '2026-01-05', days_left: -8 }),
            row({ id: 'b', issue_date: '2026-01-02', due_date: '2026-01-17', days_left: 4, state: 'vence_pronto' }),
        ]);
        expect(group.rows.map(r => r.id)).toEqual(['b', 'a']);
        expect(group).toMatchObject({ oldestDue: '2026-01-05', daysLeft: -8 });
    });

    it('acorta el número de Hacienda sin tocar los cortos', () => {
        expect(readableBillNumber('00100001010000004485')).toBe('…4485');
        expect(readableBillNumber('0259973')).toBe('0259973');
    });

    it('dice cuándo vence', () => {
        expect([-5, -1, 0, 1, 4].map(dueKey)).toEqual(['overdue', 'overdueOne', 'today', 'tomorrow', 'inDays']);
    });

    it('no manda a aprobar las propias ni las ya aprobadas', () => {
        const result = summarizeSelection([
            row({ id: 'a' }),
            row({ id: 'b', created_by: 'u1' }),
            row({ id: 'c', approved_at: '2026-01-02' }),
        ], 'u1');
        expect(result).toMatchObject({ toApprove: ['a'], toUnapprove: ['c'], ownCount: 1, payVendorId: 'v1' });
        expect(result.totals.CRC).toBe(3000);
    });

    it('solo deja pagar juntas las de un proveedor y una moneda', () => {
        expect(summarizeSelection([row({}), row({ id: 'b', vendor_id: 'v2' })], '').payVendorId).toBeNull();
        expect(summarizeSelection([row({}), row({ id: 'b', currency: 'USD' })], '').payVendorId).toBeNull();
        expect(summarizeSelection([], '').payVendorId).toBeNull();
    });

    it('monto completo solo de las elegidas y cambio de mes', () => {
        expect(fullAmounts([row({}), row({ id: 'b', balance: 250.5 })], ['b'])).toEqual({ b: 250.5 });
        expect([shiftMonth('2026-01', -1), shiftMonth('2026-12', 1), shiftMonth('2026-05', 1)]).toEqual(['2025-12', '2027-01', '2026-06']);
    });
});
