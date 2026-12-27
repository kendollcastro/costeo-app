import { expect, it } from 'vitest';
import type { StockCount } from '../../types';
import { lastMovement, sortByMovement } from './recent';

const count = (id: string, change: Partial<StockCount>): StockCount => ({
    id, client_id: 'demo', area: 'Cocina', count_day: '2026-01-02', status: 'enviado', missing: 0,
    started_by: null, started_by_name: 'Ana', started_at: '2026-01-02T18:00:00Z',
    submitted_by: null, submitted_by_name: '', submitted_at: null,
    reviewed_by: null, reviewed_by_name: '', reviewed_at: null, log: '', ...change,
});

it('el que se acaba de enviar sale arriba, aunque haya empezado antes', () => {
    const cocina = count('cocina', { started_at: '2026-01-02T12:00:00+00:00', submitted_at: '2026-01-02T22:37:00+00:00' });
    const bar = count('bar', { status: 'abierto', started_at: '2026-01-02T19:16:00+00:00' });
    const ayer = count('ayer', { count_day: '2026-01-01', status: 'revisado', submitted_at: '2026-01-01T20:00:00+00:00', reviewed_at: '2026-01-02T20:00:00+00:00', reviewed_by_name: 'Eva' });
    expect(sortByMovement([bar, cocina, ayer]).map(item => item.id)).toEqual(['cocina', 'ayer', 'bar']);
    expect(lastMovement(ayer)).toMatchObject({ kind: 'reviewed', name: 'Eva' });
});
