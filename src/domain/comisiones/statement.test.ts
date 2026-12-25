import { describe, it, expect } from 'vitest';
import type { Commission, CommissionPaymentData, CommissionProvider } from '../../types';
import { findSimilarProviders, formatStatementText, paymentDataIssues } from './statement';

const provider = (overrides: Partial<CommissionProvider> = {}): CommissionProvider => ({
    id: 'p-1',
    client_id: 'origen',
    name: 'Tours del Pacífico',
    company: 'Tours SA',
    pct: 5,
    active: true,
    ...overrides,
});

const commission = (overrides: Partial<Commission> = {}): Commission => ({
    id: 'c-1',
    client_id: 'origen',
    provider_id: 'p-1',
    order_id: 'o-1',
    num_cita: 'C-1',
    invoice: 'F-101',
    day: '2026-12-21',
    closed_time: '19:30',
    table_name: 'Mesa 3',
    waiter: 'Ana Ficticia',
    group_name: 'Grupo ficticio',
    guests: 6,
    total: 80000,
    base: 60000,
    pct: 5,
    amount: 3000,
    due_date: '2026-12-22',
    status: 'pagada',
    paid_date: '2026-12-22',
    paid_method: 'sinpe',
    paid_reference: '',
    paid_by: null,
    paid_by_name: '',
    void_reason: '',
    notes: '',
    created_by: 'user-1',
    created_by_name: 'Ana Ficticia',
    ...overrides,
});

describe('similar providers', () => {
    const providers = [
        provider(),
        provider({ id: 'p-2', name: 'Hotelito', company: '' }),
    ];

    it('matches by normalized name, ignoring accents and case', () => {
        expect(findSimilarProviders(providers, 'tours del pacifico', '').map(p => p.id)).toEqual(['p-1']);
        expect(findSimilarProviders(providers, 'TOURS', '').map(p => p.id)).toEqual(['p-1']);
        expect(findSimilarProviders(providers, 'Hotel Boutique', '')).toEqual([]);
        expect(findSimilarProviders(providers, '', '')).toEqual([]);
    });
});

describe('payment data issues', () => {
    const payment = (overrides: Partial<CommissionPaymentData>): CommissionPaymentData => ({
        provider_id: 'p-1',
        method: 'sinpe',
        phone: '',
        email: '',
        sinpe: '88888888',
        sinpe_name: '',
        bank: '',
        iban: '',
        account_name: '',
        holder_id: '',
        notes: '',
        ...overrides,
    });

    it('flags missing fields per method', () => {
        expect(paymentDataIssues(null)).toEqual([]);
        expect(paymentDataIssues(payment({ method: 'sinpe', sinpe: '' }))).toEqual(['sinpe']);
        expect(paymentDataIssues(payment({ method: 'sinpe' }))).toEqual([]);
        expect(paymentDataIssues(payment({ method: 'transferencia', iban: '' }))).toEqual(['iban']);
        expect(paymentDataIssues(payment({ method: 'transferencia', iban: 'CR123' }))).toEqual([]);
        expect(paymentDataIssues(payment({ method: 'efectivo', sinpe: '', iban: '' }))).toEqual([]);
    });
});

describe('statement text', () => {
    it('lists date, group, guests, table, waiter, invoice, base, pct, amount and total', () => {
        const text = formatStatementText({
            title: 'Estado de cuenta — Tours del Pacífico',
            commissions: [
                commission(),
                commission({
                    id: 'c-2',
                    day: '2026-12-22',
                    group_name: '',
                    guests: 2,
                    table_name: 'Barra',
                    waiter: 'Luis Ficticio',
                    invoice: 'F-102',
                    base: 20000,
                    amount: 1000,
                }),
            ],
            formatMoney: value => `₡${value}`,
            totalLabel: 'Total',
        });

        expect(text).toContain('Estado de cuenta — Tours del Pacífico');
        expect(text).toContain('2026-12-21 · Grupo ficticio · 6 pers. · Mesa 3 · Ana Ficticia · F-101 · ₡60000 · 5% · ₡3000');
        expect(text).toContain('2026-12-22 · — · 2 pers. · Barra · Luis Ficticio · F-102 · ₡20000 · 5% · ₡1000');
        expect(text).toContain('Total: ₡4000');
    });

    it('contains no bank data or IDs', () => {
        const text = formatStatementText({
            title: 'Estado',
            commissions: [commission()],
            formatMoney: value => `₡${value}`,
            totalLabel: 'Total',
        });
        expect(text).not.toMatch(/CR\d{20}/);
        expect(text).not.toMatch(/cédula|cedula|iban/i);
    });
});
