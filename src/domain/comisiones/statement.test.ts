import { describe, it, expect } from 'vitest';
import type { Commission, CommissionPaymentData, CommissionProvider } from '../../types';
import { findSimilarProviders, formatCreditMessage, formatPayList, formatStatementText, paymentDataIssues } from './statement';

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
        expect(text).toContain('2026-12-21 · Orden o-1 · Grupo ficticio · 6 pers. · Mesa 3 · Ana Ficticia · F-101 · ₡60000 · 5% · ₡3000');
        expect(text).toContain('2026-12-22 · Orden o-1 · — · 2 pers. · Barra · Luis Ficticio · F-102 · ₡20000 · 5% · ₡1000');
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

describe('formatPayList', () => {
    const payment = (over: Partial<CommissionPaymentData>): CommissionPaymentData => ({ provider_id: 'p', method: 'sinpe', phone: '', email: '', sinpe: '', sinpe_name: '', bank: '', iban: '', account_name: '', holder_id: '9-9999-9999', notes: '', ...over });
    it('says who, how much and where, flags missing data and never shows the ID', () => {
        const text = formatPayList({ restaurant: 'Demo', date: '5 ene 2026', formatMoney: value => `₡${value}`, formatDate: value => value, entries: [
            { name: 'Ana', company: 'Tours Demo', amount: 100, items: [commission()], payment: payment({ sinpe: '8000 0000', sinpe_name: 'Ana Demo' }) },
            { name: 'Beto', company: '', amount: 50.5, items: [commission(), commission({ order_id: '88', invoice: '00100001040000000818', table_name: '' })], payment: payment({ method: 'transferencia', iban: 'CR00', bank: 'Banco Demo', account_name: 'Beto Demo' }) },
            { name: 'Caro', company: '', amount: 10, items: [commission()], payment: payment({}) },
            { name: 'Dani', company: '', amount: 10, items: [commission()], payment: null },
            { name: 'Eli', company: '', amount: 10, items: [commission()], payment: payment({ method: 'efectivo' }) },
        ] });
        expect(text).toContain('Total: ₡180.5 (5 personas)');
        expect(text).toContain('1. Ana · Tours Demo\n₡100, 1 cuenta\nSINPE 8000 0000, a nombre de Ana Demo');
        expect(text).toContain('₡50.5, 2 cuentas\nIBAN CR00, Banco Demo, a nombre de Beto Demo');
        expect(text).toContain('• Orden o-1, 2026-12-21, Mesa 3: ₡3000');
        expect(text).toContain('• Orden 88, factura 818, 2026-12-21: ₡3000');
        expect(text).toContain('Falta el número de SINPE');
        expect(text).toContain('Faltan los datos de pago');
        expect(text).toContain('Efectivo');
        expect(text).not.toContain('9-9999');
    });
});

describe('formatCreditMessage', () => {
    const say = (balance: number) => formatCreditMessage({ restaurant: 'Demo', provider: 'Ana', balance, uses: [{ day: '2026-01-05', amount: 20 }], formatMoney: value => `₡${value}`, formatDate: value => value });
    it('tells the balance, or what is still to be covered', () => {
        expect(say(100)).toContain('Tiene ₡100 de sus comisiones');
        expect(say(100)).toContain('• 2026-01-05: ₡20');
        expect(say(-30)).toContain('Quedan ₡30 por cubrir');
        expect(say(0)).not.toContain('salonero');
    });
});
