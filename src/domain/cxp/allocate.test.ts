import { describe, it, expect } from 'vitest';
import { allocateToOldest, type AllocatableBill } from './allocate';

const bill = (overrides: Partial<AllocatableBill> = {}): AllocatableBill => ({
    id: 'b-1',
    invoice_number: 'F-1',
    issue_date: '2026-12-01',
    due_date: '2026-12-15',
    balance: 1000,
    ...overrides,
});

describe('allocate to oldest first', () => {
    it('applies the amount from the oldest bill to the newest', () => {
        const bills = [
            bill({ id: 'nueva', issue_date: '2026-12-10', balance: 1000 }),
            bill({ id: 'vieja', issue_date: '2026-12-01', balance: 1000 }),
            bill({ id: 'media', issue_date: '2026-12-05', balance: 1000 }),
        ];
        const plan = allocateToOldest(2500, bills);
        expect(plan.allocations).toEqual([
            { bill_id: 'vieja', amount: 1000 },
            { bill_id: 'media', amount: 1000 },
            { bill_id: 'nueva', amount: 500 },
        ]);
        expect(plan.allocated).toBe(2500);
        expect(plan.leftover).toBe(0);
    });

    it('breaks ties by due date and invoice number', () => {
        const bills = [
            bill({ id: 'b', issue_date: '2026-12-01', due_date: '2026-12-20', invoice_number: 'F-2' }),
            bill({ id: 'a', issue_date: '2026-12-01', due_date: '2026-12-20', invoice_number: 'F-1' }),
            bill({ id: 'c', issue_date: '2026-12-01', due_date: '2026-12-10', invoice_number: 'F-9' }),
        ];
        expect(allocateToOldest(3000, bills).allocations.map(item => item.bill_id))
            .toEqual(['c', 'a', 'b']);
    });

    it('reports the leftover when the amount exceeds the balances', () => {
        const plan = allocateToOldest(5000, [bill({ balance: 1200 }), bill({ id: 'b-2', balance: 800 })]);
        expect(plan.allocated).toBe(2000);
        expect(plan.leftover).toBe(3000);
    });

    it('ignores paid bills and non-positive amounts', () => {
        expect(allocateToOldest(500, [bill({ balance: 0 })])).toEqual({ allocations: [], allocated: 0, leftover: 500 });
        expect(allocateToOldest(0, [bill()])).toEqual({ allocations: [], allocated: 0, leftover: 0 });
        expect(allocateToOldest(-10, [bill()])).toEqual({ allocations: [], allocated: 0, leftover: 0 });
    });
});
