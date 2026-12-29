import { describe, expect, it } from 'vitest';
import { groupFolders } from './folders';
import { mapCommissionRow } from '../../services/commissions';

const paid = (over: Record<string, unknown>) => mapCommissionRow({ id: 'a', provider_id: 'p1', status: 'pagada', amount: 100, paid_date: '2026-01-06', paid_method: 'sinpe', payment_id: 'x', day: '2025-12-28', ...over });

describe('groupFolders', () => {
    it('files each payment in the month it was paid, not the month of the sale', () => {
        const folders = groupFolders([paid({ id: '1' }), paid({ id: '2', amount: 50.5 }), paid({ id: '3', payment_id: 'y', paid_date: '2026-02-03' })]);
        expect(folders.map(folder => [folder.month, folder.payments.length, folder.total])).toEqual([['2026-02', 1, 100], ['2026-01', 1, 150.5]]);
    });

    it('joins old payments without a record and puts undated ones first', () => {
        const folders = groupFolders([paid({ id: '1' }), paid({ id: '2', payment_id: null, paid_date: null }), paid({ id: '3', payment_id: null, paid_date: null }), paid({ id: '4', payment_id: null, paid_date: null, provider_id: 'p2' })]);
        expect(folders[0].month).toBe('');
        expect(folders[0].payments.map(payment => payment.items.length)).toEqual([2, 1]);
    });

    it('leaves out pending and voided commissions', () => {
        expect(groupFolders([paid({ status: 'pendiente' }), paid({ status: 'anulada' })])).toEqual([]);
    });
});
