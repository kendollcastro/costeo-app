export const TASK_KEYS = [
    'closing_missing', 'closing_draft', 'invu_stale', 'bills_overdue', 'payroll_draft', 'payroll_unpaid', 'service_open',
    'commissions_due', 'fixed_due', 'count_due', 'backup_stale',
    'bills_soon', 'inbox_new', 'schedule_next', 'count_review', 'list_draft', 'orders_open', 'waste_review',
    'receipts_missing', 'allies_due',
] as const;

export type TaskKey = (typeof TASK_KEYS)[number];
export type TaskLevel = 'now' | 'week' | 'later';

export interface PendingTask {
    key: TaskKey;
    count: number;
    crc: number | null;
    usd: number | null;
    /** Fecha más vieja. */
    since: string | null;
    days: string[];
    names: string[];
}

export interface PendingTasks { today: string; tasks: PendingTask[] }

/** Lo que detiene plata o cuadre va primero; lo demás puede esperar. */
const LEVEL: Record<TaskKey, TaskLevel> = {
    closing_missing: 'now', closing_draft: 'now', invu_stale: 'now', bills_overdue: 'now', payroll_draft: 'now', payroll_unpaid: 'now',
    service_open: 'now', commissions_due: 'now', fixed_due: 'now', count_due: 'now', backup_stale: 'now',
    bills_soon: 'week', inbox_new: 'week', schedule_next: 'week', count_review: 'week', list_draft: 'week', orders_open: 'week', waste_review: 'week',
    receipts_missing: 'later', allies_due: 'later',
};

const PAGE: Record<TaskKey, string> = {
    closing_missing: '/cierres', closing_draft: '/cierres', invu_stale: '/cierres', bills_overdue: '/por-pagar', bills_soon: '/por-pagar', inbox_new: '/por-pagar',
    receipts_missing: '/por-pagar', fixed_due: '/por-pagar', payroll_draft: '/planilla', payroll_unpaid: '/planilla', service_open: '/servicio',
    commissions_due: '/comisiones', count_due: '/conteo', count_review: '/conteo', list_draft: '/conteo', orders_open: '/conteo',
    schedule_next: '/horarios', waste_review: '/mermas', allies_due: '/aliados', backup_stale: '/settings',
};

export const taskPage = (key: TaskKey): string => PAGE[key];

/** Dirección que abre la pantalla en el mes, la semana o la pestaña correcta. */
export const taskLink = (task: PendingTask): string => {
    const page = PAGE[task.key];
    if (page === '/cierres' && task.since) return `${page}?mes=${task.since.slice(0, 7)}`;
    if (task.key === 'schedule_next' && task.since) return `${page}?semana=${task.since}`;
    if (task.key === 'count_review') return `${page}?ver=counts`;
    if (task.key === 'list_draft' || task.key === 'orders_open') return `${page}?ver=purchases`;
    if (task.key === 'backup_stale') return `${page}?ver=backup`;
    return page;
};

/** Por nivel y en el orden de TASK_KEYS; sin las secciones que la persona no ve. */
export const groupTasks = (tasks: readonly PendingTask[], canOpen: (page: string) => boolean): { level: TaskLevel; tasks: PendingTask[] }[] => {
    const visible = TASK_KEYS.flatMap(key => tasks.filter(task => task.key === key && task.count > 0 && canOpen(PAGE[key])));
    return (['now', 'week', 'later'] as const).map(level => ({ level, tasks: visible.filter(task => LEVEL[task.key] === level) }));
};
