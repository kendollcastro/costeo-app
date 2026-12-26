import { useCallback, useEffect, useRef, useState } from 'react';
import type { Employee, Schedule, ShiftCatalogItem } from '../types';
import { getEmployees, getShiftCatalog } from '../services/personal';
import { getSchedule, getScheduleEntries } from '../services/schedules';

export interface ScheduleWeekKey {
    clientId: string;
    area: string;
    weekStart: string;
}

export interface ScheduleWeekData {
    employees: Employee[];
    catalog: ShiftCatalogItem[];
    schedule: Schedule | null;
    entries: Record<string, string>;
}

export interface ScheduleWeekResult {
    /** Datos completos de la semana; null mientras carga o si falló. */
    data: ScheduleWeekData | null;
    /** Cliente, área y semana a los que corresponden los datos cargados. */
    loadedKey: ScheduleWeekKey | null;
    loading: boolean;
    error: boolean;
    reload: () => void;
}

const cellKey = (employeeId: string, day: string): string => `${employeeId}|${day}`;

/**
 * Carga TODO (empleados, catálogo, horario y turnos) antes de entregar datos.
 * Si una lectura falla, no entrega datos parciales. Las respuestas tardías de
 * otra semana o área se descartan con el número de solicitud.
 */
export const useScheduleWeek = (key: ScheduleWeekKey | null): ScheduleWeekResult => {
    const clientId = key?.clientId ?? '';
    const area = key?.area ?? '';
    const weekStart = key?.weekStart ?? '';

    const [data, setData] = useState<ScheduleWeekData | null>(null);
    const [loadedKey, setLoadedKey] = useState<ScheduleWeekKey | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [nonce, setNonce] = useState(0);
    const requestRef = useRef(0);

    useEffect(() => {
        if (!clientId || !area || !weekStart) {
            setData(null);
            setLoadedKey(null);
            setError(false);
            setLoading(false);
            return;
        }

        const requestId = ++requestRef.current;
        const requestKey = { clientId, area, weekStart };
        setLoading(true);
        setError(false);
        // Hasta que no termine bien, no hay una semana cargada que se pueda guardar.
        setLoadedKey(null);

        const run = async () => {
            try {
                const [employees, catalog, schedule] = await Promise.all([
                    getEmployees(clientId),
                    getShiftCatalog(clientId),
                    getSchedule(clientId, area, weekStart),
                ]);
                const savedEntries = schedule ? await getScheduleEntries(schedule.id) : [];
                if (requestId !== requestRef.current) return;

                const entries: Record<string, string> = {};
                savedEntries.forEach(entry => {
                    entries[cellKey(entry.employee_id, entry.day)] = entry.shift_label;
                });

                // Todo junto al final: nunca un horario con los turnos de otra semana.
                setData({
                    employees,
                    catalog: catalog.filter(item => item.area === area && item.active),
                    schedule,
                    entries,
                });
                setLoadedKey(requestKey);
            } catch (cause) {
                if (requestId !== requestRef.current) return;
                console.error(cause);
                setData(null);
                setLoadedKey(null);
                setError(true);
            } finally {
                if (requestId === requestRef.current) setLoading(false);
            }
        };

        void run();
        return () => {
            // Invalida la solicitud al desmontar o cambiar de semana/área.
            requestRef.current += 1;
        };
    }, [clientId, area, weekStart, nonce]);

    const reload = useCallback(() => setNonce(value => value + 1), []);

    return { data, loadedKey, loading, error, reload };
};
