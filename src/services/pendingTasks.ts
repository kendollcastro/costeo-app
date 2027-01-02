import { supabase } from './supabase';
import type { PendingTasks } from '../domain/pendientes/tasks';

/** Todo lo pendiente en una sola consulta; la base decide quién lo puede ver. */
export const getPendingTasks = async (clientId: string): Promise<PendingTasks> => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.rpc('pending_tasks', { p_client_id: clientId });
    if (error) throw new Error(error.message);
    const result = data as PendingTasks;
    return { today: result.today, tasks: result.tasks.map(task => ({ ...task, count: Number(task.count), crc: task.crc === null ? null : Number(task.crc), usd: task.usd === null ? null : Number(task.usd) })) };
};
