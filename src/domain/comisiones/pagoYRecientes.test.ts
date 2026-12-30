import { expect, it } from 'vitest';
import type { Commission } from '../../types';
import { recentProviders } from './recent';
import { cleanIban, formatCommissionPaidMessage } from './statement';

const item = (change: Partial<Commission>): Commission => ({
    id: 'c', client_id: 'demo', provider_id: 'p-1', order_id: 'o', num_cita: 'C', invoice: 'F', day: '2026-01-02', closed_time: '19:30',
    table_name: 'Mesa 3', waiter: 'Ana', group_name: '', guests: 2, total: 1200, base: 1000, pct: 5, amount: 50, due_date: '2026-01-06',
    status: 'pendiente', paid_date: null, paid_method: null, paid_reference: '', paid_by: null, paid_by_name: '', void_reason: '', notes: 'nota interna',
    created_by: null, created_by_name: '', ...change,
});

it('los últimos usados van primero, sin repetir ni contar anuladas', () => {
    expect(recentProviders([
        item({ provider_id: 'viejo', created_at: '2026-01-01T10:00:00Z' }),
        item({ provider_id: 'nuevo', created_at: '2026-01-03T10:00:00Z' }),
        item({ provider_id: 'viejo', created_at: '2026-01-02T10:00:00Z' }),
        item({ provider_id: 'error', status: 'anulada', created_at: '2026-01-04T10:00:00Z' }),
    ])).toEqual(['nuevo', 'viejo']);
});

it('el IBAN copiado del banco se guarda sin espacios', () => {
    expect(cleanIban('cr00 0000-0000 0000 0000 00')).toBe('CR00000000000000000000');
});

it('el aviso dice el total exacto y no lleva notas internas', () => {
    const text = formatCommissionPaidMessage({
        restaurant: 'Demo', provider: 'Guía Uno', method: 'sinpe', paidDate: '2026-01-06', reference: ' 77 ',
        items: [item({}), item({ id: 'd', amount: 25.5, group_name: 'Familia' })], formatMoney: value => `₡${value}`, formatDate: day => day,
    });
    expect(text).toContain('Le pagamos ₡75.5 de comisión por SINPE Móvil el 2026-01-06.');
    expect(text).toContain('Referencia: 77');
    expect(text).toContain('• Orden o, 2026-01-02, Familia, Mesa 3: ₡25.5 (5% de ₡1000)');
    expect(text).not.toContain('nota interna');
});
