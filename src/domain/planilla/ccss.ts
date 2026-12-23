import { round2 } from '../../utils/currency';

export interface CcssEmpleadoInput {
    employee_id: string;
    name?: string;
    reported_monthly: number;
}

export interface CcssLinea {
    employee_id: string;
    name?: string;
    reported_monthly: number;
    employee_amount: number;
    employer_amount: number;
}

export interface CcssResumen {
    lineas: CcssLinea[];
    total_reported: number;
    total_employee: number;
    total_employer: number;
}

/**
 * Reporte CCSS mensual: por persona, sobre el salario mensual reportado.
 * Se redondea por persona y luego se suma (ej. tres reportes de ₡300.000
 * al 26,83% dan ₡80.490,00 cada uno y ₡241.470,00 en total).
 */
export const calcularCcssMensual = (
    empleados: readonly CcssEmpleadoInput[],
    config: { ccss_employee_rate: number; ccss_employer_rate: number }
): CcssResumen => {
    const lineas = empleados.map(empleado => {
        const reported = Number(empleado.reported_monthly) > 0 ? Number(empleado.reported_monthly) : 0;
        return {
            employee_id: empleado.employee_id,
            name: empleado.name,
            reported_monthly: round2(reported),
            employee_amount: round2(reported * config.ccss_employee_rate),
            employer_amount: round2(reported * config.ccss_employer_rate),
        };
    });

    return {
        lineas,
        total_reported: round2(lineas.reduce((sum, line) => sum + line.reported_monthly, 0)),
        total_employee: round2(lineas.reduce((sum, line) => sum + line.employee_amount, 0)),
        total_employer: round2(lineas.reduce((sum, line) => sum + line.employer_amount, 0)),
    };
};
