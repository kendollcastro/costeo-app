import { supabase } from './supabase';
import type { Schedule, ScheduleEntry } from '../types';
import { previousWeekStart } from '../domain/personal/week';

type Row = Record<string, unknown>;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown, fallback = ''): string =>
    typeof value === 'string' ? value : value == null ? fallback : String(value);

const asNullableString = (value: unknown): string | null =>
    value == null || value === '' ? null : String(value);

export const mapScheduleRow = (row: Row): Schedule => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    area: asString(row.area),
    week_start: asString(row.week_start).slice(0, 10),
    status: row.status === 'published' ? 'published' : 'draft',
    published_by: asNullableString(row.published_by),
    published_at: asNullableString(row.published_at),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapScheduleEntryRow = (row: Row): ScheduleEntry => ({
    id: asNullableString(row.id) ?? undefined,
    schedule_id: asString(row.schedule_id),
    employee_id: asString(row.employee_id),
    day: asString(row.day).slice(0, 10),
    // Vacío es vacío ("—"): nunca se rellena con LIBRE.
    shift_label: asString(row.shift_label),
});

export interface PublishedEntry extends ScheduleEntry {
    area: string;
    week_start: string;
}

export const getSchedule = async (
    clientId: string,
    area: string,
    weekStart: string
): Promise<Schedule | null> => {
    const { data, error } = await db()
        .from('schedules')
        .select('*')
        .eq('client_id', clientId)
        .eq('area', area)
        .eq('week_start', weekStart)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapScheduleRow(data as Row) : null;
};

export const getOrCreateSchedule = async (
    clientId: string,
    area: string,
    weekStart: string
): Promise<Schedule> => {
    const existing = await getSchedule(clientId, area, weekStart);
    if (existing) return existing;

    const { data, error } = await db()
        .from('schedules')
        .insert({
            client_id: clientId,
            area,
            week_start: weekStart,
            status: 'draft',
        })
        .select('*')
        .single();

    if (error) {
        // Otro usuario pudo crearla entre la lectura y el insert (unique).
        const retry = await getSchedule(clientId, area, weekStart);
        if (retry) return retry;
        throw new Error(error.message);
    }
    return mapScheduleRow(data as Row);
};

export const getWeekSchedules = async (
    clientId: string,
    weekStart: string
): Promise<Schedule[]> => {
    const { data, error } = await db()
        .from('schedules')
        .select('*')
        .eq('client_id', clientId)
        .eq('week_start', weekStart)
        .order('area', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapScheduleRow);
};

export const getScheduleEntries = async (scheduleId: string): Promise<ScheduleEntry[]> => {
    const { data, error } = await db()
        .from('schedule_entries')
        .select('*')
        .eq('schedule_id', scheduleId)
        .order('day', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapScheduleEntryRow);
};

export type EntryInput = Pick<ScheduleEntry, 'employee_id' | 'day' | 'shift_label'>;

/**
 * Guarda las casillas con turno y borra SOLO las que tenían turno al cargar y
 * la persona vació. Una casilla que ya venía vacía nunca se manda a borrar.
 * `originallyFilled` lleva las claves `${employee_id}|${day}` que estaban con
 * turno en la última carga del servidor.
 */
export const saveScheduleEntries = async (
    scheduleId: string,
    entries: EntryInput[],
    originallyFilled: Iterable<string> = []
): Promise<ScheduleEntry[]> => {
    const filled = new Set(originallyFilled);
    const keyOf = (entry: EntryInput) => `${entry.employee_id}|${entry.day}`;
    const toSave = entries.filter(entry => entry.shift_label.trim() !== '');
    const toDelete = entries.filter(
        entry => entry.shift_label.trim() === '' && filled.has(keyOf(entry))
    );

    if (toDelete.length > 0) {
        for (const entry of toDelete) {
            const { error } = await db()
                .from('schedule_entries')
                .delete()
                .eq('schedule_id', scheduleId)
                .eq('employee_id', entry.employee_id)
                .eq('day', entry.day);
            if (error) throw new Error(error.message);
        }
    }

    if (toSave.length === 0) return [];
    const rows = toSave.map(entry => ({
        schedule_id: scheduleId,
        employee_id: entry.employee_id,
        day: entry.day,
        shift_label: entry.shift_label.trim(),
    }));

    const { data, error } = await db()
        .from('schedule_entries')
        .upsert(rows, { onConflict: 'schedule_id,employee_id,day' })
        .select('*');
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapScheduleEntryRow);
};

export const getPreviousWeekEntries = async (
    clientId: string,
    area: string,
    weekStart: string
): Promise<EntryInput[]> => {
    const prevStart = previousWeekStart(weekStart);
    const previous = await getSchedule(clientId, area, prevStart);
    if (!previous) return [];
    const entries = await getScheduleEntries(previous.id);
    return entries.map(entry => ({
        employee_id: entry.employee_id,
        day: entry.day,
        shift_label: entry.shift_label,
    }));
};

export const publishSchedule = async (scheduleId: string): Promise<Schedule> => {
    const { data: authData } = await db().auth.getUser();
    const { data, error } = await db()
        .from('schedules')
        .update({
            status: 'published',
            published_by: authData.user?.id ?? null,
            published_at: new Date().toISOString(),
        })
        .eq('id', scheduleId)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapScheduleRow(data as Row);
};

export interface SgScheduleDay {
    employee_id: string;
    day: string;
}

/**
 * Días con SG (sin goce) en horarios publicados del rango, para cruzar con la
 * asistencia del 10% de servicio sin tocarla automáticamente.
 */
export const getSgScheduleDays = async (
    clientId: string,
    fromDay: string,
    toDay: string
): Promise<SgScheduleDay[]> => {
    const { data, error } = await db()
        .from('schedule_entries')
        .select('employee_id, day, shift_label, schedules!inner(client_id, status)')
        .eq('schedules.client_id', clientId)
        .eq('schedules.status', 'published')
        .eq('shift_label', 'SG')
        .gte('day', fromDay)
        .lte('day', toDay)
        .order('day', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(row => ({
        employee_id: asString(row.employee_id),
        day: asString(row.day).slice(0, 10),
    }));
};

export const getPublishedEmployeeEntries = async (
    clientId: string,
    employeeId: string,
    fromDay: string,
    toDay: string
): Promise<PublishedEntry[]> => {
    const { data, error } = await db()
        .from('schedule_entries')
        .select('id, schedule_id, employee_id, day, shift_label, schedules!inner(client_id, area, week_start, status)')
        .eq('employee_id', employeeId)
        .eq('schedules.client_id', clientId)
        .eq('schedules.status', 'published')
        .gte('day', fromDay)
        .lte('day', toDay)
        .order('day', { ascending: true });
    if (error) throw new Error(error.message);

    return ((data ?? []) as Row[]).map(row => {
        const rawSchedule = row.schedules;
        const schedule = (Array.isArray(rawSchedule) ? rawSchedule[0] : rawSchedule) as Row | undefined;
        const entry = mapScheduleEntryRow(row);
        return {
            ...entry,
            area: asString(schedule?.area),
            week_start: asString(schedule?.week_start).slice(0, 10),
        };
    });
};
