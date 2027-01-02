import { describe, expect, it } from 'vitest';
import { groupTasks, taskLink, type PendingTask, type TaskKey } from './tasks';

const task = (key: TaskKey, more: Partial<PendingTask> = {}): PendingTask => ({ key, count: 1, crc: null, usd: null, since: null, days: [], names: [], ...more });

describe('pendientes', () => {
    it('separa por urgencia, en orden fijo, y esconde lo que la persona no ve', () => {
        const groups = groupTasks([task('receipts_missing'), task('inbox_new'), task('payroll_draft'), task('closing_missing'), task('waste_review', { count: 0 })], page => page !== '/planilla');
        expect(groups.map(group => group.tasks.map(item => item.key))).toEqual([['closing_missing'], ['inbox_new'], ['receipts_missing']]);
    });
    it('ignora una clave que esta versión no conoce', () => {
        expect(groupTasks([task('algo_nuevo' as TaskKey)], () => true).every(group => group.tasks.length === 0)).toBe(true);
    });
    it('abre la pantalla en el mes, la semana o la pestaña correcta', () => {
        expect(taskLink(task('closing_missing', { since: '2026-12-26' }))).toBe('/cierres?mes=2026-12');
        expect(taskLink(task('schedule_next', { since: '2027-01-04' }))).toBe('/horarios?semana=2027-01-04');
        expect(taskLink(task('count_review'))).toBe('/conteo?ver=counts');
        expect(taskLink(task('list_draft'))).toBe('/conteo?ver=purchases');
        expect(taskLink(task('backup_stale'))).toBe('/settings?ver=backup');
        expect(taskLink(task('bills_overdue', { since: '2026-12-01' }))).toBe('/por-pagar');
    });
});
