import type { EmployeePayType } from '../../types';

/**
 * Importador CSV de colaboradores para /personal.
 *
 * Acepta encabezados en español o inglés, delimitador coma, punto y coma o
 * tabulador, y columnas opcionales de salario inicial (se crea la primera
 * fila de `employee_salaries`). Soporta comillas dobles y saltos escapados.
 */
export interface EmployeeCsvRow {
    line: number;
    full_name: string;
    display_name?: string;
    position?: string;
    area?: string;
    hire_date?: string;
    end_date?: string;
    end_reason?: string;
    pay_type: EmployeePayType;
    receives_service_charge: boolean;
    meal_deduction: boolean;
    clock_user_id?: string;
    monthly_salary?: number;
    ccss_reported_monthly?: number;
    notes?: string;
    active: boolean;
}

export interface EmployeeCsvError {
    line: number;
    message: string;
}

export interface EmployeeCsvParseResult {
    rows: EmployeeCsvRow[];
    errors: EmployeeCsvError[];
}

type Field =
    | 'full_name'
    | 'display_name'
    | 'position'
    | 'area'
    | 'hire_date'
    | 'end_date'
    | 'end_reason'
    | 'pay_type'
    | 'receives_service_charge'
    | 'meal_deduction'
    | 'clock_user_id'
    | 'monthly_salary'
    | 'ccss_reported_monthly'
    | 'notes'
    | 'active';

const HEADER_ALIASES: Record<string, Field> = {
    full_name: 'full_name',
    nombre: 'full_name',
    nombre_completo: 'full_name',
    colaborador: 'full_name',
    display_name: 'display_name',
    nombre_mostrar: 'display_name',
    alias: 'display_name',
    position: 'position',
    puesto: 'position',
    cargo: 'position',
    area: 'area',
    hire_date: 'hire_date',
    fecha_ingreso: 'hire_date',
    ingreso: 'hire_date',
    end_date: 'end_date',
    fecha_salida: 'end_date',
    salida: 'end_date',
    end_reason: 'end_reason',
    motivo_salida: 'end_reason',
    pay_type: 'pay_type',
    jornada: 'pay_type',
    tipo_pago: 'pay_type',
    receives_service_charge: 'receives_service_charge',
    recibe_10: 'receives_service_charge',
    recibe_diez: 'receives_service_charge',
    recibe_10_por_ciento: 'receives_service_charge',
    meal_deduction: 'meal_deduction',
    rebajo_comida: 'meal_deduction',
    lleva_rebajo_comida: 'meal_deduction',
    clock_user_id: 'clock_user_id',
    reloj: 'clock_user_id',
    id_reloj: 'clock_user_id',
    clock_id: 'clock_user_id',
    monthly_salary: 'monthly_salary',
    salario: 'monthly_salary',
    salario_mensual: 'monthly_salary',
    ccss_reported_monthly: 'ccss_reported_monthly',
    ccss: 'ccss_reported_monthly',
    salario_ccss: 'ccss_reported_monthly',
    reportado_ccss: 'ccss_reported_monthly',
    monto_ccss: 'ccss_reported_monthly',
    notes: 'notes',
    notas: 'notes',
    active: 'active',
    activo: 'active',
};

const normalizeToken = (value: string): string =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

const detectDelimiter = (text: string): string => {
    const firstLine = text.split(/\r?\n/).find(line => line.trim().length > 0) ?? '';
    const candidates = [';', ',', '\t'];
    let best = ',';
    let bestCount = -1;
    for (const candidate of candidates) {
        const count = firstLine.split(candidate).length - 1;
        if (count > bestCount) {
            best = candidate;
            bestCount = count;
        }
    }
    return best;
};

interface RawCsvRow {
    line: number;
    cells: string[];
}

const parseDelimited = (content: string, delimiter: string): RawCsvRow[] => {
    const text = content.replace(/^\uFEFF/, '');
    const rows: RawCsvRow[] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;
    let line = 1;
    let rowStartLine = 1;

    const pushRow = () => {
        row.push(cell);
        rows.push({ line: rowStartLine, cells: row });
        row = [];
        cell = '';
    };

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                cell += ch;
                if (ch === '\n') line += 1;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === delimiter) {
            row.push(cell);
            cell = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i += 1;
            pushRow();
            line += 1;
            rowStartLine = line;
        } else {
            cell += ch;
        }
    }

    if (cell.length > 0 || row.length > 0) {
        pushRow();
    }

    return rows.filter(r => r.cells.some(c => c.trim().length > 0));
};

const parseBoolean = (value: string | undefined, fallback = false): boolean => {
    if (value === undefined || value.trim() === '') return fallback;
    const token = normalizeToken(value);
    if (['true', '1', 'si', 's', 'yes', 'y', 'x', 'verdadero'].includes(token)) return true;
    if (['false', '0', 'no', 'n', '', 'falso', 'ninguno'].includes(token)) return false;
    return fallback;
};

const parseNumber = (value: string | undefined): number | undefined => {
    if (value === undefined) return undefined;
    let cleaned = value.trim().replace(/[₡$€\s]/g, '');
    if (!cleaned) return undefined;

    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');
    if (hasComma && hasDot) {
        if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
            cleaned = cleaned.replace(/\./g, '').replace(',', '.');
        } else {
            cleaned = cleaned.replace(/,/g, '');
        }
    } else if (hasComma) {
        if (/^\d+,\d{1,2}$/.test(cleaned)) {
            cleaned = cleaned.replace(',', '.');
        } else {
            cleaned = cleaned.replace(/,/g, '');
        }
    } else if (hasDot) {
        if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
            cleaned = cleaned.replace(/\./g, '');
        }
    }

    const number = Number(cleaned);
    return Number.isFinite(number) ? number : undefined;
};

const pad2 = (value: number): string => String(value).padStart(2, '0');

const normalizeDate = (value: string | undefined): string | undefined | null => {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;

    let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
    if (match) {
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const check = new Date(year, month - 1, day);
        if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
            return null;
        }
        return `${year}-${pad2(month)}-${pad2(day)}`;
    }

    match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
    if (match) {
        // Formato Costa Rica: dd/mm/yyyy
        const day = Number(match[1]);
        const month = Number(match[2]);
        const year = Number(match[3]);
        const check = new Date(year, month - 1, day);
        if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
            return null;
        }
        return `${year}-${pad2(month)}-${pad2(day)}`;
    }

    return null;
};

const normalizePayType = (value: string | undefined): EmployeePayType | null => {
    if (value === undefined || value.trim() === '') return 'monthly';
    const token = normalizeToken(value);
    if (['monthly', 'mensual', 'completa', 'jornada_completa', 'full_time', 'tiempo_completo'].includes(token)) {
        return 'monthly';
    }
    if (['half_time', 'medio_tiempo', 'medio', 'part_time', 'jornada_parcial'].includes(token)) {
        return 'half_time';
    }
    if (['hourly', 'por_horas', 'horas', 'por_hora'].includes(token)) {
        return 'hourly';
    }
    if (['professional', 'servicios_profesionales', 'servicio_profesional', 'profesional'].includes(token)) {
        return 'professional';
    }
    return null;
};

export const parseEmployeeCsv = (content: string): EmployeeCsvParseResult => {
    const rows: EmployeeCsvRow[] = [];
    const errors: EmployeeCsvError[] = [];

    if (!content.trim()) {
        return { rows, errors };
    }

    const delimiter = detectDelimiter(content.replace(/^\uFEFF/, ''));
    const rawRows = parseDelimited(content, delimiter);
    if (rawRows.length === 0) return { rows, errors };

    const headerRow = rawRows[0];
    const fields = headerRow.cells.map(cell => HEADER_ALIASES[normalizeToken(cell)] ?? null);

    if (!fields.includes('full_name')) {
        errors.push({
            line: headerRow.line,
            message: 'El CSV debe incluir una columna de nombre (full_name / nombre)',
        });
        return { rows, errors };
    }

    for (const raw of rawRows.slice(1)) {
        const get = (field: Field): string | undefined => {
            const index = fields.indexOf(field);
            if (index === -1) return undefined;
            return raw.cells[index];
        };

        const fullName = (get('full_name') ?? '').trim();
        if (!fullName) {
            errors.push({ line: raw.line, message: 'Falta el nombre completo' });
            continue;
        }

        const payType = normalizePayType(get('pay_type'));
        if (!payType) {
            errors.push({
                line: raw.line,
                message: `Jornada inválida: "${get('pay_type') ?? ''}"`,
            });
            continue;
        }

        const hireDate = normalizeDate(get('hire_date'));
        if (hireDate === null) {
            errors.push({ line: raw.line, message: 'Fecha de ingreso inválida' });
            continue;
        }
        const endDate = normalizeDate(get('end_date'));
        if (endDate === null) {
            errors.push({ line: raw.line, message: 'Fecha de salida inválida' });
            continue;
        }

        const rawMonthly = get('monthly_salary');
        const monthlySalary = parseNumber(rawMonthly);
        if (rawMonthly !== undefined && rawMonthly.trim() !== '' && monthlySalary === undefined) {
            errors.push({ line: raw.line, message: 'Salario mensual inválido' });
            continue;
        }
        const rawCcss = get('ccss_reported_monthly');
        const ccss = parseNumber(rawCcss);
        if (rawCcss !== undefined && rawCcss.trim() !== '' && ccss === undefined) {
            errors.push({ line: raw.line, message: 'Salario CCSS inválido' });
            continue;
        }

        const option = (field: Field): string | undefined => {
            const value = (get(field) ?? '').trim();
            return value ? value : undefined;
        };

        rows.push({
            line: raw.line,
            full_name: fullName,
            display_name: option('display_name'),
            position: option('position'),
            area: option('area'),
            hire_date: hireDate,
            end_date: endDate,
            end_reason: option('end_reason'),
            pay_type: payType,
            receives_service_charge: parseBoolean(get('receives_service_charge')),
            meal_deduction: parseBoolean(get('meal_deduction')),
            clock_user_id: option('clock_user_id'),
            monthly_salary: monthlySalary,
            ccss_reported_monthly: ccss,
            notes: option('notes'),
            active: parseBoolean(get('active'), true),
        });
    }

    return { rows, errors };
};
