import { round2 } from '../../utils/currency';

export type RepartoArea = 'salon' | 'cocina' | 'apoyo' | 'otro';

export interface RepartoDiaInput {
    day: string;
    amount: number;
    /** Excepción manual/histórica para un día puntual (0..1). */
    salon_pct?: number | null;
    cocina_pct?: number | null;
}

export interface RepartoAsistenciaInput {
    employee_id: string;
    day: string;
    name?: string;
    area?: string | null;
    receives_service_charge: boolean;
    /**
     * false = día fuera del rango de ingreso/salida de la persona:
     * no recibe monto ni suma como día sin goce.
     */
    participates?: boolean;
    /** false = día sin goce (no cuenta ese día). */
    counts: boolean;
    /** Porcentaje del total del día para personal de apoyo (ej. 4 = 4%). */
    support_pct?: number | null;
}

export interface RepartoConfig {
    salon_pct: number;
    cocina_pct: number;
}

export interface RepartoEmpleadoResultado {
    employee_id: string;
    name?: string;
    area?: string | null;
    area_key: RepartoArea;
    total: number;
    dias: Record<string, number>;
    dias_sin_goce: number;
}

export interface RepartoDiaResultado {
    day: string;
    total: number;
    salon_pool: number;
    cocina_pool: number;
    apoyo_total: number;
    sin_asignar: number;
    salon_count: number;
    cocina_count: number;
}

export interface RepartoResultado {
    total: number;
    repartido: number;
    diferencia: number;
    sin_asignar: number;
    empleados: RepartoEmpleadoResultado[];
    dias: RepartoDiaResultado[];
}

const dayOf = (value?: string | null): string =>
    value ? value.slice(0, 10) : '';

/**
 * Una persona participa del 10% solo en los días entre su fecha de ingreso
 * y su fecha de salida, ambos inclusive. Sin fecha de ingreso o salida
 * se considera activa en ese extremo.
 */
export const empleadoParticipaEnDia = (
    day: string,
    hireDate?: string | null,
    endDate?: string | null
): boolean => {
    const current = dayOf(day);
    if (!current) return false;
    const hire = dayOf(hireDate);
    const end = dayOf(endDate);
    if (hire && current < hire) return false;
    if (end && current > end) return false;
    return true;
};

/** Indica si el rango [hire_date, end_date] intersecta el periodo indicado. */
export const empleadoParticipaEnPeriodo = (
    periodStart: string,
    periodEnd: string,
    hireDate?: string | null,
    endDate?: string | null
): boolean => {
    const start = dayOf(periodStart);
    const end = dayOf(periodEnd);
    if (!start || !end || start > end) return false;
    const hire = dayOf(hireDate);
    const termination = dayOf(endDate);
    const first = hire && hire > start ? hire : start;
    const last = termination && termination < end ? termination : end;
    return first <= last;
};

export interface EmpleadoRosterServicio {
    receives_service_charge: boolean;
    active: boolean;
    hire_date?: string | null;
    end_date?: string | null;
}

/**
 * Elegibilidad para el tablero del 10%: recibe servicio, coincide con el
 * periodo, y está activo o inactivo con fecha de salida dentro o después
 * del periodo (así conserva los días que sí trabajó).
 */
export const empleadoElegibleServicio = (
    employee: EmpleadoRosterServicio,
    periodStart: string,
    periodEnd: string
): boolean => {
    if (!employee.receives_service_charge) return false;
    if (!empleadoParticipaEnPeriodo(
        periodStart,
        periodEnd,
        employee.hire_date,
        employee.end_date
    )) {
        return false;
    }
    if (employee.active) return true;
    const end = dayOf(employee.end_date);
    return Boolean(end && end >= dayOf(periodStart));
};

const normalizeArea = (value: unknown): string =>
    String(value ?? '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

export const classifyArea = (area: string | null | undefined): RepartoArea => {
    const normalized = normalizeArea(area);
    if (normalized === 'salon') return 'salon';
    if (normalized === 'cocina') return 'cocina';
    if (normalized === 'apoyo') return 'apoyo';
    return 'otro';
};

/**
 * Reparto diario del 10% de servicio.
 *
 * Reglas:
 *  - Se reparte el total de cada día: `salon_pct` para salón y `cocina_pct`
 *    para cocina (por defecto 80% / 20%).
 *  - La parte de cada área se divide entre las personas elegibles de esa área
 *    que cuentan ese día (`counts = true`). Un día sin goce deja a la persona
 *    en 0 ese día.
 *  - El personal de apoyo con `support_pct` recibe ese porcentaje del total del
 *    día, descontado de la parte del salón.
 *  - Si un área queda sin nadie ese día, su parte queda sin asignar y se
 *    refleja en la diferencia de control (total − repartido).
 *  - Los totales por persona se redondean a 2 decimales usando el método del
 *    mayor residuo, de modo que la suma repartida coincida con el total
 *    (menos lo que quede sin asignar).
 */
export const repartir = (
    dias: RepartoDiaInput[],
    asistencia: RepartoAsistenciaInput[],
    config: RepartoConfig
): RepartoResultado => {
    interface EmpleadoMeta {
        employee_id: string;
        name?: string;
        area?: string | null;
        area_key: RepartoArea;
        receives: boolean;
    }

    const empleadosMeta = new Map<string, EmpleadoMeta>();
    const asistenciaPorDia = new Map<string, Map<string, RepartoAsistenciaInput>>();

    for (const row of asistencia) {
        if (!empleadosMeta.has(row.employee_id)) {
            empleadosMeta.set(row.employee_id, {
                employee_id: row.employee_id,
                name: row.name,
                area: row.area,
                area_key: classifyArea(row.area),
                receives: row.receives_service_charge === true,
            });
        }
        const dayMap = asistenciaPorDia.get(row.day) ?? new Map<string, RepartoAsistenciaInput>();
        dayMap.set(row.employee_id, row);
        asistenciaPorDia.set(row.day, dayMap);
    }

    const diasOrdenados = [...dias].sort((a, b) => a.day.localeCompare(b.day));
    const rawTotalPorEmpleado = new Map<string, number>();
    const rawDiasPorEmpleado = new Map<string, Map<string, number>>();
    const diasSinGoce = new Map<string, number>();

    for (const meta of empleadosMeta.values()) {
        rawTotalPorEmpleado.set(meta.employee_id, 0);
        rawDiasPorEmpleado.set(meta.employee_id, new Map());
        diasSinGoce.set(meta.employee_id, 0);
    }

    const diasResultado: RepartoDiaResultado[] = [];
    let totalRaw = 0;
    let sinAsignarRaw = 0;

    for (const dia of diasOrdenados) {
        const total = Number.isFinite(Number(dia.amount)) ? Number(dia.amount) : 0;
        const salonPct = dia.salon_pct == null ? Number(config.salon_pct) : Number(dia.salon_pct);
        const cocinaPct = dia.cocina_pct == null ? Number(config.cocina_pct) : Number(dia.cocina_pct);
        const dayMap = asistenciaPorDia.get(dia.day) ?? new Map<string, RepartoAsistenciaInput>();

        const addRaw = (employeeId: string, amount: number) => {
            rawTotalPorEmpleado.set(employeeId, (rawTotalPorEmpleado.get(employeeId) ?? 0) + amount);
            const perDay = rawDiasPorEmpleado.get(employeeId) ?? new Map<string, number>();
            perDay.set(dia.day, (perDay.get(dia.day) ?? 0) + amount);
            rawDiasPorEmpleado.set(employeeId, perDay);
        };

        const supportRows: { employeeId: string; amount: number }[] = [];
        const salonStaff: string[] = [];
        const cocinaStaff: string[] = [];

        for (const meta of empleadosMeta.values()) {
            const row = dayMap.get(meta.employee_id);
            if (row && row.participates === false) continue;
            const counts = row ? row.counts !== false : true;
            const supportPct = Number(row?.support_pct ?? 0);
            if (!counts) {
                diasSinGoce.set(meta.employee_id, (diasSinGoce.get(meta.employee_id) ?? 0) + 1);
            }
            if (!meta.receives || !counts) continue;

            if (Number.isFinite(supportPct) && supportPct > 0) {
                supportRows.push({
                    employeeId: meta.employee_id,
                    amount: (total * supportPct) / 100,
                });
                continue;
            }
            if (meta.area_key === 'salon') salonStaff.push(meta.employee_id);
            if (meta.area_key === 'cocina') cocinaStaff.push(meta.employee_id);
        }

        let apoyoTotal = 0;
        for (const support of supportRows) {
            apoyoTotal += support.amount;
            addRaw(support.employeeId, support.amount);
        }

        const salonPool = total * salonPct - apoyoTotal;
        const cocinaPool = total * cocinaPct;
        let distribuido = apoyoTotal;

        if (salonStaff.length > 0) {
            const share = salonPool / salonStaff.length;
            salonStaff.forEach(employeeId => addRaw(employeeId, share));
            distribuido += salonPool;
        }
        if (cocinaStaff.length > 0) {
            const share = cocinaPool / cocinaStaff.length;
            cocinaStaff.forEach(employeeId => addRaw(employeeId, share));
            distribuido += cocinaPool;
        }

        const sinAsignarDia = total - distribuido;
        totalRaw += total;
        sinAsignarRaw += sinAsignarDia;

        diasResultado.push({
            day: dia.day,
            total: round2(total),
            salon_pool: round2(salonPool),
            cocina_pool: round2(cocinaPool),
            apoyo_total: round2(apoyoTotal),
            sin_asignar: round2(sinAsignarDia),
            salon_count: salonStaff.length,
            cocina_count: cocinaStaff.length,
        });
    }

    const total = round2(totalRaw);
    const sinAsignar = round2(sinAsignarRaw);
    const targetRepartido = round2(total - sinAsignar);

    // Redondeo por mayor residuo para que la suma coincida con el total repartido.
    const ids = [...empleadosMeta.keys()];
    const targetCents = Math.round(targetRepartido * 100);
    const rounded = ids.map(employeeId => {
        const raw = rawTotalPorEmpleado.get(employeeId) ?? 0;
        const centsFloat = raw * 100;
        const floorCents = Math.floor(centsFloat + 1e-9);
        const remainder = centsFloat - floorCents;
        return { employeeId, floorCents, remainder };
    });
    let remainingCents = targetCents - rounded.reduce((sum, item) => sum + item.floorCents, 0);

    if (remainingCents > 0) {
        const order = [...rounded.keys()].sort((a, b) => {
            const diff = rounded[b].remainder - rounded[a].remainder;
            return diff !== 0 ? diff : ids[a].localeCompare(ids[b]);
        });
        let index = 0;
        while (remainingCents > 0 && order.length > 0) {
            rounded[order[index % order.length]].floorCents += 1;
            remainingCents -= 1;
            index += 1;
        }
    } else if (remainingCents < 0) {
        const order = [...rounded.keys()].sort((a, b) => {
            const diff = rounded[a].remainder - rounded[b].remainder;
            return diff !== 0 ? diff : ids[b].localeCompare(ids[a]);
        });
        let index = 0;
        while (remainingCents < 0 && order.length > 0) {
            rounded[order[index % order.length]].floorCents -= 1;
            remainingCents += 1;
            index += 1;
        }
    }

    const totalPorEmpleado = new Map<string, number>();
    for (const item of rounded) {
        totalPorEmpleado.set(item.employeeId, item.floorCents / 100);
    }

    const areaRank: Record<RepartoArea, number> = { salon: 0, cocina: 1, apoyo: 2, otro: 3 };
    const empleados: RepartoEmpleadoResultado[] = [...empleadosMeta.values()]
        .map(meta => {
            const perDay = rawDiasPorEmpleado.get(meta.employee_id) ?? new Map<string, number>();
            const diasMap: Record<string, number> = {};
            for (const dia of diasOrdenados) {
                diasMap[dia.day] = round2(perDay.get(dia.day) ?? 0);
            }
            return {
                employee_id: meta.employee_id,
                name: meta.name,
                area: meta.area,
                area_key: meta.area_key,
                total: round2(totalPorEmpleado.get(meta.employee_id) ?? 0),
                dias: diasMap,
                dias_sin_goce: diasSinGoce.get(meta.employee_id) ?? 0,
            };
        })
        .sort((a, b) => {
            const areaDiff = areaRank[a.area_key] - areaRank[b.area_key];
            if (areaDiff !== 0) return areaDiff;
            const nameDiff = (a.name ?? '').localeCompare(b.name ?? '');
            return nameDiff !== 0 ? nameDiff : a.employee_id.localeCompare(b.employee_id);
        });

    const repartido = round2(empleados.reduce((sum, item) => sum + item.total, 0));

    return {
        total,
        repartido,
        diferencia: round2(total - repartido),
        sin_asignar: sinAsignar,
        empleados,
        dias: diasResultado,
    };
};
