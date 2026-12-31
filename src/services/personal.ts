import { supabase } from './supabase';
import type {
    ClockMark,
    Employee,
    EmployeePayType,
    EmployeeSalary,
    ShiftCatalogItem,
} from '../types';
import type { EmployeeCsvRow, EmployeeCsvError } from '../domain/personal/employeeCsv';
import type { ParsedClockMark } from '../domain/personal/attlog';
import { addDays } from '../domain/personal/week';
import { mapUserDuplicateError } from '../domain/personal/profileLink';
import { toISODate } from '../domain/personal/week';

type Row = Record<string, unknown>;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown, fallback = ''): string =>
    typeof value === 'string' ? value : value == null ? fallback : String(value);

const asNullableString = (value: unknown): string | null =>
    value == null || value === '' ? null : String(value);

const asNumber = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

const asBoolean = (value: unknown, fallback = false): boolean =>
    typeof value === 'boolean' ? value : fallback;

const PAY_TYPES: readonly EmployeePayType[] = ['monthly', 'half_time', 'hourly', 'professional'];

export const mapEmployeeRow = (row: Row): Employee => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    user_id: asNullableString(row.user_id),
    full_name: asString(row.full_name),
    display_name: asNullableString(row.display_name),
    position: asNullableString(row.position),
    area: asNullableString(row.area),
    hire_date: asNullableString(row.hire_date),
    end_date: asNullableString(row.end_date),
    end_reason: asNullableString(row.end_reason),
    pay_type: PAY_TYPES.includes(row.pay_type as EmployeePayType)
        ? (row.pay_type as EmployeePayType)
        : 'monthly',
    receives_service_charge: asBoolean(row.receives_service_charge),
    meal_deduction: asBoolean(row.meal_deduction),
    clock_user_id: asNullableString(row.clock_user_id),
    invu_customer_id: asNullableString(row.invu_customer_id),
    active: row.active !== false,
    notes: asNullableString(row.notes),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapSalaryRow = (row: Row): EmployeeSalary => ({
    id: asString(row.id),
    employee_id: asString(row.employee_id),
    monthly_salary: asNumber(row.monthly_salary),
    ccss_reported_monthly: asNumber(row.ccss_reported_monthly),
    valid_from: asString(row.valid_from).slice(0, 10),
    valid_to: asNullableString(row.valid_to),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export const mapShiftRow = (row: Row): ShiftCatalogItem => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    area: asString(row.area),
    label: asString(row.label),
    active: row.active !== false,
});

export const mapClockMarkRow = (row: Row): ClockMark => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    employee_id: asNullableString(row.employee_id),
    clock_user_id: asString(row.clock_user_id),
    marked_at: asString(row.marked_at),
    raw_line: asNullableString(row.raw_line),
    source_file: asNullableString(row.source_file),
    created_at: asNullableString(row.created_at) ?? undefined,
});

export type EmployeeInput = Partial<Omit<Employee, 'id' | 'client_id' | 'created_at'>> & {
    full_name: string;
};

export interface SalaryInput {
    monthly_salary: number;
    ccss_reported_monthly: number;
    valid_from: string;
    valid_to?: string | null;
}

export interface ShiftInput {
    area: string;
    label: string;
    active?: boolean;
}

export const getEmployees = async (clientId: string): Promise<Employee[]> => {
    const { data, error } = await db()
        .from('employees')
        .select('*')
        .eq('client_id', clientId)
        .order('full_name', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapEmployeeRow);
};

export const getEmployee = async (id: string): Promise<Employee | null> => {
    const { data, error } = await db()
        .from('employees')
        .select('*')
        .eq('id', id)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapEmployeeRow(data as Row) : null;
};

export const getMyEmployee = async (clientId: string, userId?: string): Promise<Employee | null> => {
    let uid = userId;
    if (!uid) {
        const { data } = await db().auth.getUser();
        uid = data.user?.id;
    }
    if (!uid) return null;

    const { data, error } = await db()
        .from('employees')
        .select('*')
        .eq('client_id', clientId)
        .eq('user_id', uid)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapEmployeeRow(data as Row) : null;
};

export const createEmployee = async (
    clientId: string,
    input: EmployeeInput
): Promise<Employee> => {
    const { data, error } = await db()
        .from('employees')
        .insert({
            client_id: clientId,
            user_id: input.user_id ?? null,
            full_name: input.full_name,
            display_name: input.display_name || null,
            position: input.position || null,
            area: input.area || null,
            hire_date: input.hire_date || null,
            end_date: input.end_date || null,
            end_reason: input.end_reason || null,
            pay_type: input.pay_type ?? 'monthly',
            receives_service_charge: input.receives_service_charge ?? false,
            meal_deduction: input.meal_deduction ?? false,
            clock_user_id: input.clock_user_id || null,
            invu_customer_id: input.invu_customer_id?.trim() || null,
            active: input.active ?? true,
            notes: input.notes || null,
        })
        .select('*')
        .single();
    if (error) throw employeeWriteError(error);
    return mapEmployeeRow(data as Row);
};

export const INVU_CUSTOMER_DUPLICATE_MESSAGE =
    'Ese cliente de Invu ya está asignado a otra persona';

const employeeWriteError = (error: { code?: string; message?: string; details?: string }): Error => {
    const code = error.code ?? '';
    const message = error.message ?? '';
    const details = error.details ?? '';
    if (
        code === '23505'
        && (message.includes('employees_client_invu_customer_uidx')
            || message.includes('invu_customer_id')
            || details.includes('invu_customer_id'))
    ) {
        return new Error(INVU_CUSTOMER_DUPLICATE_MESSAGE);
    }
    const userDuplicate = mapUserDuplicateError({ code, message, details });
    if (userDuplicate) return new Error(userDuplicate);
    return new Error(message || 'No se pudo guardar el colaborador');
};

export const isInvuCustomerDuplicateError = (error: unknown): boolean =>
    error instanceof Error && error.message === INVU_CUSTOMER_DUPLICATE_MESSAGE;

export const updateEmployee = async (
    id: string,
    patch: Partial<EmployeeInput>
): Promise<Employee> => {
    const payload: Row = {};
    // `user_id` se gestiona aparte con setEmployeeUser y confirmación propia:
    // editar la ficha nunca cambia ni borra el vínculo con la app.
    const nullableText = [
        'display_name',
        'position',
        'area',
        'end_reason',
        'clock_user_id',
        'notes',
    ] as const;
    const nullableDates = ['hire_date', 'end_date'] as const;

    if (patch.full_name !== undefined) payload.full_name = patch.full_name;
    if (patch.pay_type !== undefined) payload.pay_type = patch.pay_type;
    if (patch.receives_service_charge !== undefined) {
        payload.receives_service_charge = patch.receives_service_charge;
    }
    if (patch.meal_deduction !== undefined) payload.meal_deduction = patch.meal_deduction;
    if (patch.active !== undefined) payload.active = patch.active;
    for (const key of nullableText) {
        if (patch[key] !== undefined) payload[key] = patch[key] || null;
    }
    if (patch.invu_customer_id !== undefined) {
        payload.invu_customer_id = patch.invu_customer_id?.trim() || null;
    }
    for (const key of nullableDates) {
        if (patch[key] !== undefined) payload[key] = patch[key] || null;
    }

    const { data, error } = await db()
        .from('employees')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw employeeWriteError(error);
    return mapEmployeeRow(data as Row);
};

export const setEmployeeUser = async (
    id: string,
    userId: string | null
): Promise<Employee> => {
    const { data, error } = await db()
        .from('employees')
        .update({ user_id: userId || null })
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw employeeWriteError(error);
    return mapEmployeeRow(data as Row);
};

export const getSalaries = async (employeeId: string): Promise<EmployeeSalary[]> => {
    const { data, error } = await db()
        .from('employee_salaries')
        .select('*')
        .eq('employee_id', employeeId)
        .order('valid_from', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapSalaryRow);
};

export const createSalary = async (
    employeeId: string,
    input: SalaryInput
): Promise<EmployeeSalary> => {
    const { data, error } = await db()
        .from('employee_salaries')
        .insert({
            employee_id: employeeId,
            monthly_salary: input.monthly_salary,
            ccss_reported_monthly: input.ccss_reported_monthly,
            valid_from: input.valid_from,
            valid_to: input.valid_to || null,
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapSalaryRow(data as Row);
};

export const updateSalary = async (
    id: string,
    patch: Partial<SalaryInput>
): Promise<EmployeeSalary> => {
    const payload: Row = {};
    if (patch.monthly_salary !== undefined) payload.monthly_salary = patch.monthly_salary;
    if (patch.ccss_reported_monthly !== undefined) {
        payload.ccss_reported_monthly = patch.ccss_reported_monthly;
    }
    if (patch.valid_from !== undefined) payload.valid_from = patch.valid_from;
    if (patch.valid_to !== undefined) payload.valid_to = patch.valid_to || null;

    const { data, error } = await db()
        .from('employee_salaries')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapSalaryRow(data as Row);
};

export const deleteSalary = async (id: string): Promise<void> => {
    const { error } = await db().from('employee_salaries').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

export const getShiftCatalog = async (clientId: string): Promise<ShiftCatalogItem[]> => {
    const { data, error } = await db()
        .from('shift_catalog')
        .select('*')
        .eq('client_id', clientId)
        .order('area', { ascending: true })
        .order('label', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapShiftRow);
};

export const createShift = async (
    clientId: string,
    input: ShiftInput
): Promise<ShiftCatalogItem> => {
    const { data, error } = await db()
        .from('shift_catalog')
        .insert({
            client_id: clientId,
            area: input.area,
            label: input.label.trim(),
            active: input.active ?? true,
        })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapShiftRow(data as Row);
};

export const updateShift = async (
    id: string,
    patch: Partial<ShiftInput>
): Promise<ShiftCatalogItem> => {
    const payload: Row = {};
    if (patch.area !== undefined) payload.area = patch.area;
    if (patch.label !== undefined) payload.label = patch.label.trim();
    if (patch.active !== undefined) payload.active = patch.active;

    const { data, error } = await db()
        .from('shift_catalog')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapShiftRow(data as Row);
};

export const deleteShift = async (id: string): Promise<void> => {
    const { error } = await db().from('shift_catalog').delete().eq('id', id);
    if (error) throw new Error(error.message);
};

export const importEmployeesCsv = async (
    clientId: string,
    rows: EmployeeCsvRow[]
): Promise<{ created: number; errors: EmployeeCsvError[] }> => {
    let created = 0;
    const errors: EmployeeCsvError[] = [];

    for (const row of rows) {
        try {
            const employee = await createEmployee(clientId, {
                full_name: row.full_name,
                display_name: row.display_name,
                position: row.position,
                area: row.area,
                hire_date: row.hire_date,
                end_date: row.end_date,
                end_reason: row.end_reason,
                pay_type: row.pay_type,
                receives_service_charge: row.receives_service_charge,
                meal_deduction: row.meal_deduction,
                clock_user_id: row.clock_user_id,
                active: row.active,
                notes: row.notes,
            });
            created += 1;

            if (row.monthly_salary !== undefined || row.ccss_reported_monthly !== undefined) {
                await createSalary(employee.id, {
                    monthly_salary: row.monthly_salary ?? 0,
                    ccss_reported_monthly: row.ccss_reported_monthly ?? 0,
                    valid_from: row.hire_date ?? toISODate(new Date()),
                    valid_to: null,
                });
            }
        } catch (error) {
            errors.push({
                line: row.line,
                message: error instanceof Error ? error.message : 'Error al importar la fila',
            });
        }
    }

    return { created, errors };
};

export const setClockMarksEmployee = async (
    clientId: string,
    clockUserId: string,
    employeeId: string | null
): Promise<void> => {
    const { error } = await db()
        .from('clock_marks')
        .update({ employee_id: employeeId })
        .eq('client_id', clientId)
        .eq('clock_user_id', clockUserId);
    if (error) throw new Error(error.message);
};

export const importClockMarks = async (
    clientId: string,
    marks: ParsedClockMark[],
    sourceFile: string
): Promise<number> => {
    if (marks.length === 0) return 0;

    const employees = await getEmployees(clientId);
    const clockToEmployee = new Map<string, string>();
    employees.forEach(employee => {
        if (employee.clock_user_id) clockToEmployee.set(employee.clock_user_id, employee.id);
    });

    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const mark of marks) {
        const key = `${mark.clock_user_id}|${mark.marked_at}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
            client_id: clientId,
            employee_id: clockToEmployee.get(mark.clock_user_id) ?? null,
            clock_user_id: mark.clock_user_id,
            marked_at: mark.marked_at,
            raw_line: mark.raw_line,
            source_file: sourceFile || null,
        });
    }

    let inserted = 0;
    const chunkSize = 500;
    for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const { data, error } = await db()
            .from('clock_marks')
            .upsert(chunk, {
                onConflict: 'client_id,clock_user_id,marked_at',
                ignoreDuplicates: true,
            })
            .select('id');
        if (error) throw new Error(error.message);
        inserted += (data ?? []).length;
    }
    return inserted;
};

export const getClockMarks = async (
    clientId: string,
    fromISO: string,
    toISO: string,
    employeeId?: string
): Promise<ClockMark[]> => {
    let query = db()
        .from('clock_marks')
        .select('*')
        .eq('client_id', clientId)
        .gte('marked_at', fromISO)
        .lt('marked_at', toISO)
        .order('marked_at', { ascending: true });
    if (employeeId) {
        query = query.eq('employee_id', employeeId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapClockMarkRow);
};

/** Marca puesta a mano. Queda con `source_file = 'manual'` para distinguirla siempre de las del reloj. */
export const MANUAL_MARK_SOURCE = 'manual';

/** Agrega marcas olvidadas. Una hora antes de las 4 a. m. es de la madrugada siguiente. */
export const addManualClockMarks = async (
    clientId: string,
    employee: Pick<Employee, 'id' | 'clock_user_id'>,
    day: string,
    times: readonly string[]
): Promise<void> => {
    if (!employee.clock_user_id || times.length === 0) return;
    const rows = times.map(time => ({
        client_id: clientId,
        employee_id: employee.id,
        clock_user_id: employee.clock_user_id,
        marked_at: new Date(`${time < '04:00' ? addDays(day, 1) : day}T${time}:00-06:00`).toISOString(),
        source_file: MANUAL_MARK_SOURCE,
    }));
    const { error } = await db().from('clock_marks').insert(rows);
    if (error) throw new Error(error.message);
};

/** Solo se borra lo puesto a mano; lo que vino del reloj no se toca. */
export const deleteManualClockMark = async (id: string): Promise<void> => {
    const { error } = await db().from('clock_marks').delete().eq('id', id).eq('source_file', MANUAL_MARK_SOURCE);
    if (error) throw new Error(error.message);
};
