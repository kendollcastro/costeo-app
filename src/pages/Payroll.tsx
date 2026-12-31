import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Empty,
    Grid,
    Input,
    Popconfirm,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    AccountBookOutlined,
    CheckCircleOutlined,
    EditOutlined,
    LeftOutlined,
    PlusOutlined,
    PrinterOutlined,
    ReloadOutlined,
    RightOutlined,
    SaveOutlined,
    SettingOutlined,
    SyncOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLeaveGuard, useUnsavedChanges } from '../hooks/useLeaveGuard';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    Advance,
    Employee,
    EmployeeSalary,
    PayrollConfig,
    PayrollLine,
    PayrollPeriod,
    PersonalAccount,
    ServicePaymentMethod,
} from '../types';
import {
    getClockMarks,
    getEmployees,
    getSalaries,
} from '../services/personal';
import {
    getScheduleEntries,
    getWeekSchedules,
} from '../services/schedules';
import {
    approvePayrollPeriod,
    canApprovePayroll,
    createPayrollPeriod,
    getAdvances,
    getPayrollConfigs,
    getPayrollLines,
    getPayrollPeriodByRange,
    getPersonalAccounts,
    registerPayrollLinePayment,
    savePayrollLines,
    setPayrollLineSigned,
    updatePayrollPeriod,
    type PayrollLineInput,
} from '../services/payroll';
import { getReceipts, uploadReceipts } from '../services/paymentReceipts';
import {
    currentQuincena,
    formatQuincenaRange,
    nextQuincena,
    previousQuincena,
    type QuincenaRange,
} from '../domain/planilla/periodo';
import {
    resolvePayrollConfigAt,
    type PayrollConfigRange,
} from '../domain/planilla/config';
import { calcularLinea } from '../domain/planilla/calcularLinea';
import { camposDeJornada, revisarJornadas, type RevisionJornadas } from '../domain/planilla/jornadas';
import { calcularCcssMensual } from '../domain/planilla/ccss';
import {
    diasPeriodoParaEmpleado,
    diasInRange,
    fechaBaseSalario,
    salarioCambiaEnQuincena,
} from '../domain/planilla/prefill';
import {
    addDays,
    currentWeekStart,
    parseISODate,
} from '../domain/personal/week';
import { resolveSalaryAt } from '../domain/personal/salary';
import {
    areaLabel,
    employeeDisplayName,
    formatDateLabel,
    formatMoney,
    payTypeLabel,
} from '../utils/personal';
import { paymentMethodLabel } from '../utils/service';
import {
    approvalErrorMessage,
    formatTranslation,
    payrollStatusColor,
    payrollStatusLabel,
} from '../utils/planilla';
import { round2 } from '../utils/currency';
import PayrollConfigModal from '../components/planilla/PayrollConfigModal';
import PayrollLineModal from '../components/planilla/PayrollLineModal';
import PayrollPayModal from '../components/planilla/PayrollPayModal';
import PaymentsList from '../components/planilla/PaymentsList';
import ReceiptsModal from '../components/payables/ReceiptsModal';
import HoursReview from '../components/planilla/HoursReview';
import PayrollPrintView from '../components/planilla/PayrollPrintView';

const { Title, Text } = Typography;

type MealConfig = Pick<PayrollConfigRange, 'ccss_employee_rate' | 'meal_amount'>;

interface PrefillExtras {
    /** Turno por persona y día. */
    shifts: Map<string, string>;
    clockMarks: Awaited<ReturnType<typeof getClockMarks>>;
}

const lineKey = (employeeId: string, day: string): string => `${employeeId}|${day}`;

const toLineInput = (line: PayrollLine): PayrollLineInput => ({
    employee_id: line.employee_id,
    days_worked: line.days_worked,
    unpaid_days: line.unpaid_days,
    holidays_worked: line.holidays_worked,
    regular_hours: line.regular_hours,
    overtime_hours: line.overtime_hours,
    other_income: line.other_income,
    regular_pay: line.regular_pay,
    holiday_pay: line.holiday_pay,
    overtime_pay: line.overtime_pay,
    gross: line.gross,
    ccss: line.ccss,
    meal: line.meal,
    personal_accounts: line.personal_accounts,
    advances: line.advances,
    other_deductions: line.other_deductions,
    net: line.net,
    notes: line.notes ?? null,
    personal_account_ids: line.personal_account_ids ?? [],
    advance_ids: line.advance_ids ?? [],
    employee_name: line.employee_name ?? null,
});

const recalcLine = (
    line: PayrollLine,
    employee: Employee,
    salary: EmployeeSalary | null,
    config: MealConfig
): PayrollLine => {
    const esProfesional = employee.pay_type === 'professional';
    const result = calcularLinea(
        {
            pay_type: employee.pay_type,
            meal_deduction: employee.meal_deduction,
        },
        {
            monthly_salary: salary?.monthly_salary ?? 0,
            ccss_reported_monthly: salary?.ccss_reported_monthly ?? 0,
        },
        {
            dias_periodo: line.days_worked,
            dias_sin_goce: line.unpaid_days,
            feriados_trabajados: line.holidays_worked,
            horas_regulares: line.regular_hours,
            horas_extra: line.overtime_hours,
        },
        {
            otros_ingresos: line.other_income,
            cuentas_personales: line.personal_accounts,
            adelantos: line.advances,
            otras_deducciones: line.other_deductions,
            monto_fijo: esProfesional ? line.regular_pay : undefined,
        },
        {
            ccss_employee_rate: config.ccss_employee_rate,
            meal_amount: config.meal_amount,
        }
    );

    return {
        ...line,
        regular_pay: round2(result.pago_regular + result.pago_horas_regulares),
        holiday_pay: result.pago_feriados,
        overtime_pay: result.pago_horas_extra,
        gross: result.bruto,
        ccss: result.ccss,
        meal: result.comida,
        net: result.neto,
    };
};

const loadPrefillExtras = async (
    clientId: string,
    range: QuincenaRange
): Promise<PrefillExtras> => {
    try {
        const weeks: string[] = [];
        let cursor = currentWeekStart(parseISODate(range.start));
        let guard = 0;
        while (cursor <= range.end && guard < 10) {
            weeks.push(cursor);
            cursor = addDays(cursor, 7);
            guard += 1;
        }

        const shifts = new Map<string, string>();
        try {
            const weekSchedules = await Promise.all(
                weeks.map(async week => {
                    const schedules = await getWeekSchedules(clientId, week);
                    return Promise.all(schedules.map(async schedule => {
                        const entries = await getScheduleEntries(schedule.id);
                        return { status: schedule.status, entries };
                    }));
                })
            );
            for (const list of weekSchedules) {
                for (const item of list) {
                    for (const entry of item.entries) {
                        const key = lineKey(entry.employee_id, entry.day);
                        // Prefer published schedules over drafts.
                        if (item.status === 'published' || !shifts.has(key)) {
                            shifts.set(key, entry.shift_label);
                        }
                    }
                }
            }
        } catch (error) {
            console.error(error);
        }

        let clockMarks: Awaited<ReturnType<typeof getClockMarks>> = [];
        try {
            // El día de trabajo va de 4 a. m. a 4 a. m.: quien cierra de madrugada sigue en su turno.
            const fromISO = new Date(`${range.start}T04:00:00-06:00`).toISOString();
            const toISO = new Date(`${addDays(range.end, 1)}T04:00:00-06:00`).toISOString();
            clockMarks = await getClockMarks(clientId, fromISO, toISO);
        } catch (error) {
            console.error(error);
        }

        return { shifts, clockMarks };
    } catch (error) {
        console.error(error);
        return { shifts: new Map(), clockMarks: [] };
    }
};

const eligibleForPeriod = (employee: Employee, range: QuincenaRange): boolean => {
    if (employee.hire_date && employee.hire_date.slice(0, 10) > range.end) return false;
    if (employee.end_date && employee.end_date.slice(0, 10) < range.start) return false;
    return employee.active || Boolean(employee.end_date);
};

const revisionDe = (employee: Employee, range: QuincenaRange, extras: PrefillExtras): RevisionJornadas => {
    const days = diasInRange(range.start, range.end).filter(day =>
        (!employee.hire_date || day >= employee.hire_date.slice(0, 10))
        && (!employee.end_date || day <= employee.end_date.slice(0, 10))
    );
    return revisarJornadas({
        employee,
        days,
        marks: extras.clockMarks,
        shifts: Object.fromEntries(days.map(day => [day, extras.shifts.get(lineKey(employee.id, day)) ?? ''])),
    });
};

const buildPrefilledLines = (params: {
    clientId: string;
    periodId: string;
    range: QuincenaRange;
    employees: Employee[];
    salariesByEmployee: Record<string, EmployeeSalary[]>;
    accounts: PersonalAccount[];
    advances: Advance[];
    extras: PrefillExtras;
    config: MealConfig;
}): PayrollLine[] => {
    const {
        clientId,
        periodId,
        range,
        employees,
        salariesByEmployee,
        accounts,
        advances,
        extras,
        config,
    } = params;
    const result: PayrollLine[] = [];

    for (const employee of employees) {
        if (!eligibleForPeriod(employee, range)) continue;
        const daysWorked = diasPeriodoParaEmpleado(
            range.start,
            range.end,
            employee.hire_date,
            employee.end_date
        );
        if (daysWorked <= 0) continue;

        const salary = resolveSalaryAt(
            salariesByEmployee[employee.id] ?? [],
            fechaBaseSalario(range.start, employee.hire_date)
        );
        const campos = camposDeJornada(revisionDe(employee, range, extras), employee.pay_type);

        const pendingAccounts = accounts.filter(account =>
            account.employee_id === employee.id
            && account.estado === 'pendiente'
            && account.fecha.slice(0, 10) <= range.end
        );
        const pendingAdvances = advances.filter(advance =>
            advance.employee_id === employee.id
            && advance.estado === 'pendiente'
            && advance.fecha.slice(0, 10) <= range.end
        );
        const accountsAmount = round2(
            pendingAccounts.reduce((sum, account) => sum + account.monto, 0)
        );
        const advancesAmount = round2(
            pendingAdvances.reduce((sum, advance) => sum + advance.monto, 0)
        );

        const base: PayrollLine = {
            id: '',
            client_id: clientId,
            period_id: periodId,
            employee_id: employee.id,
            days_worked: daysWorked,
            ...campos,
            other_income: 0,
            regular_pay: employee.pay_type === 'professional' ? (salary?.monthly_salary ?? 0) : 0,
            holiday_pay: 0,
            overtime_pay: 0,
            gross: 0,
            ccss: 0,
            meal: 0,
            personal_accounts: accountsAmount,
            advances: advancesAmount,
            other_deductions: 0,
            net: 0,
            notes: null,
            personal_account_ids: pendingAccounts.map(account => account.id),
            advance_ids: pendingAdvances.map(advance => advance.id),
            employee_name: employeeDisplayName(employee),
            payment_method: null,
            paid_at: null,
            signed: false,
        };
        result.push(recalcLine(base, employee, salary, config));
    }

    return result.sort((a, b) =>
        (a.employee_name || '').localeCompare(b.employee_name || '')
    );
};

const Payroll: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();
    const screens = Grid.useBreakpoint();
    const isMobile = !screens.md;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const canManage = can('payroll.manage');
    const [delegated, setDelegated] = useState(false);
    const canApprove = can('payroll.approve') || delegated;
    const canPay = can('payroll.pay');

    const [range, setRange] = useState<QuincenaRange>(() => currentQuincena());
    const [period, setPeriod] = useState<PayrollPeriod | null>(null);
    const [lines, setLines] = useState<PayrollLine[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [salariesByEmployee, setSalariesByEmployee] = useState<Record<string, EmployeeSalary[]>>({});
    const [configs, setConfigs] = useState<PayrollConfig[]>([]);
    const [accounts, setAccounts] = useState<PersonalAccount[]>([]);
    const [advances, setAdvances] = useState<Advance[]>([]);
    const [extras, setExtras] = useState<PrefillExtras | null>(null);
    const [loading, setLoading] = useState(true);
    const [dirty, setDirty] = useState(false);
    useUnsavedChanges(dirty);
    const { guardLeave, leaveHolder } = useLeaveGuard();
    const [creating, setCreating] = useState(false);
    const [saving, setSaving] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [approving, setApproving] = useState(false);
    const [paying, setPaying] = useState(false);
    const [signingId, setSigningId] = useState<string | null>(null);
    const [payDate, setPayDate] = useState<string>(() => range.end);
    const [configOpen, setConfigOpen] = useState(false);
    const [editingLine, setEditingLine] = useState<PayrollLine | null>(null);
    const [payLine, setPayLine] = useState<PayrollLine | null>(null);
    const [receiptsLine, setReceiptsLine] = useState<PayrollLine | null>(null);
    const [receiptCounts, setReceiptCounts] = useState<Record<string, number>>({});

    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);
    const dirtyRef = useRef(false);

    const periodLabel = useMemo(() => formatQuincenaRange(range, locale), [range, locale]);

    useEffect(() => {
        setPayDate(range.end);
    }, [range.start, range.end]);

    useEffect(() => {
        dirtyRef.current = dirty;
    }, [dirty]);

    const load = useCallback(async (options?: { silent?: boolean; preserveDirty?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const [configRows, allEmployees, periodRow, accountRows, advanceRows] = await Promise.all([
                getPayrollConfigs(clientId),
                getEmployees(clientId),
                getPayrollPeriodByRange(clientId, range.start, range.end),
                getPersonalAccounts(clientId),
                getAdvances(clientId),
            ]);
            const salaryPairs = await Promise.all(
                allEmployees.map(async employee => {
                    const rows = await getSalaries(employee.id);
                    return [employee.id, rows] as const;
                })
            );
            const salaryMap: Record<string, EmployeeSalary[]> = {};
            for (const [employeeId, rows] of salaryPairs) {
                salaryMap[employeeId] = rows;
            }

            let lineRows: PayrollLine[] = [];
            if (periodRow) {
                lineRows = await getPayrollLines(clientId, periodRow.id);
            }
            const closed = periodRow?.status === 'approved' || periodRow?.status === 'paid';
            const extraRows = canManage && !closed ? await loadPrefillExtras(clientId, range) : null;
            const paidIds = canManage ? lineRows.filter(line => line.paid_at).map(line => line.id) : [];
            const [approver, receiptRows] = await Promise.all([
                canManage ? canApprovePayroll(clientId) : false,
                getReceipts(clientId, paidIds, 'payroll'),
            ]);
            if (requestId !== requestRef.current) return;

            const counts: Record<string, number> = {};
            for (const receipt of receiptRows) counts[receipt.payment_id] = (counts[receipt.payment_id] ?? 0) + 1;
            setReceiptCounts(counts);
            setDelegated(approver);
            setExtras(extraRows);
            setConfigs(configRows);
            setEmployees(allEmployees);
            setSalariesByEmployee(salaryMap);
            setAccounts(accountRows);
            setAdvances(advanceRows);
            setPeriod(periodRow);
            if (!(options?.preserveDirty && dirtyRef.current)) {
                setLines(lineRows);
                setDirty(false);
            }
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('payroll.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, range, canManage, t]);

    useEffect(() => {
        void load();
    }, [load]);

    const employeesById = useMemo(() => {
        const map: Record<string, Employee> = {};
        employees.forEach(employee => {
            map[employee.id] = employee;
        });
        return map;
    }, [employees]);

    const resolvedConfig = useMemo(
        () => resolvePayrollConfigAt(configs, range.start),
        [configs, range.start]
    );
    const mealConfig: MealConfig = useMemo(
        () => ({
            ccss_employee_rate: resolvedConfig.ccss_employee_rate,
            meal_amount: resolvedConfig.meal_amount,
        }),
        [resolvedConfig]
    );

    const locked = period ? period.status === 'approved' || period.status === 'paid' : false;
    const canEditLines = canManage && Boolean(period) && !locked;

    const payrollAlerts = useMemo(() => {
        if (locked) return { missingSalary: [] as string[], salaryChange: [] as string[] };
        const missingSalary: string[] = [];
        const salaryChange: string[] = [];
        for (const employee of employees) {
            if (!eligibleForPeriod(employee, range)) continue;
            const days = diasPeriodoParaEmpleado(
                range.start,
                range.end,
                employee.hire_date,
                employee.end_date
            );
            if (days <= 0) continue;
            const salaries = salariesByEmployee[employee.id] ?? [];
            const baseDay = fechaBaseSalario(range.start, employee.hire_date);
            if (!resolveSalaryAt(salaries, baseDay)) {
                missingSalary.push(employeeDisplayName(employee));
            }
            if (salarioCambiaEnQuincena(
                salaries,
                range.start,
                range.end,
                employee.hire_date,
                employee.end_date
            )) {
                salaryChange.push(employeeDisplayName(employee));
            }
        }
        return { missingSalary, salaryChange };
    }, [locked, employees, salariesByEmployee, range]);

    const totals = useMemo(() => {
        return lines.reduce(
            (acc, line) => ({
                gross: round2(acc.gross + line.gross),
                ccss: round2(acc.ccss + line.ccss),
                meal: round2(acc.meal + line.meal),
                accounts: round2(acc.accounts + line.personal_accounts),
                advances: round2(acc.advances + line.advances),
                otherDeductions: round2(acc.otherDeductions + line.other_deductions),
                net: round2(acc.net + line.net),
            }),
            { gross: 0, ccss: 0, meal: 0, accounts: 0, advances: 0, otherDeductions: 0, net: 0 }
        );
    }, [lines]);

    const employerCcssMonthly = useMemo(() => {
        const seen = new Set<string>();
        const rows: Array<{ employee_id: string; reported_monthly: number }> = [];
        for (const line of lines) {
            if (seen.has(line.employee_id)) continue;
            seen.add(line.employee_id);
            const employee = employeesById[line.employee_id];
            if (!employee) continue;
            const salary = resolveSalaryAt(
                salariesByEmployee[employee.id] ?? [],
                fechaBaseSalario(range.start, employee.hire_date)
            );
            rows.push({
                employee_id: employee.id,
                reported_monthly: salary?.ccss_reported_monthly ?? 0,
            });
        }
        return calcularCcssMensual(rows, {
            ccss_employee_rate: resolvedConfig.ccss_employee_rate,
            ccss_employer_rate: resolvedConfig.ccss_employer_rate,
        }).total_employer;
    }, [lines, employeesById, salariesByEmployee, range.start, resolvedConfig]);

    const handleCreate = async (): Promise<void> => {
        if (!clientId || creating || !canManage) return;
        setCreating(true);
        try {
            const created = await createPayrollPeriod(clientId, {
                start_date: range.start,
                end_date: range.end,
                pay_date: payDate || range.end,
            });
            const [configRows, allEmployees, accountRows, advanceRows] = await Promise.all([
                getPayrollConfigs(clientId),
                getEmployees(clientId),
                getPersonalAccounts(clientId),
                getAdvances(clientId),
            ]);
            const salaryPairs = await Promise.all(
                allEmployees.map(async employee => {
                    const rows = await getSalaries(employee.id);
                    return [employee.id, rows] as const;
                })
            );
            const salaryMap: Record<string, EmployeeSalary[]> = {};
            for (const [employeeId, rows] of salaryPairs) {
                salaryMap[employeeId] = rows;
            }
            const extras = await loadPrefillExtras(clientId, range);
            const prefillConfig = resolvePayrollConfigAt(configRows, range.start);
            const prefilled = buildPrefilledLines({
                clientId,
                periodId: created.id,
                range,
                employees: allEmployees,
                salariesByEmployee: salaryMap,
                accounts: accountRows,
                advances: advanceRows,
                extras,
                config: {
                    ccss_employee_rate: prefillConfig.ccss_employee_rate,
                    meal_amount: prefillConfig.meal_amount,
                },
            });
            if (prefilled.length > 0) {
                await savePayrollLines(clientId, created.id, prefilled.map(toLineInput));
            }
            message.success(t('payroll.created'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('payroll.createFail')}${detail}`);
        } finally {
            setCreating(false);
        }
    };

    const handleSave = async (): Promise<void> => {
        if (!clientId || !period || saving || !canEditLines) return;
        setSaving(true);
        try {
            const saved = await savePayrollLines(clientId, period.id, lines.map(toLineInput));
            const byEmployee = new Map(saved.map(line => [line.employee_id, line]));
            setLines(prev => prev.map(line => byEmployee.get(line.employee_id) ?? line));
            setDirty(false);
            message.success(t('payroll.saved'));
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('payroll.saveFail')}${detail}`);
        } finally {
            setSaving(false);
        }
    };

    const handleRecalc = (): void => {
        if (!canEditLines) return;
        setLines(prev => prev.map(line => {
            const employee = employeesById[line.employee_id];
            if (!employee) return line;
            const salary = resolveSalaryAt(
                salariesByEmployee[employee.id] ?? [],
                fechaBaseSalario(range.start, employee.hire_date)
            );
            return recalcLine(line, employee, salary, mealConfig);
        }));
        setDirty(true);
    };

    const reviewPeople = useMemo(() => {
        if (!extras || locked) return [];
        const inPeriod = new Set(lines.map(line => line.employee_id));
        return employees
            .filter(employee => employee.pay_type !== 'professional' && eligibleForPeriod(employee, range)
                && (!period || inPeriod.has(employee.id)))
            .map(employee => ({ employee, revision: revisionDe(employee, range, extras) }))
            .filter(({ revision }) => revision.usaReloj || revision.diasTrabajados > 0);
    }, [extras, locked, employees, lines, period, range]);

    const refreshHours = useCallback(async (): Promise<void> => {
        setExtras(await loadPrefillExtras(clientId, range));
    }, [clientId, range]);

    const handleApplyHours = (): void => {
        if (!canEditLines) return;
        setLines(prev => prev.map(line => {
            const employee = employeesById[line.employee_id];
            const review = reviewPeople.find(item => item.employee.id === line.employee_id);
            if (!employee || !review) return line;
            const salary = resolveSalaryAt(
                salariesByEmployee[employee.id] ?? [],
                fechaBaseSalario(range.start, employee.hire_date)
            );
            return recalcLine({ ...line, ...camposDeJornada(review.revision, employee.pay_type) }, employee, salary, mealConfig);
        }));
        setDirty(true);
        message.info(t('payroll.hours.applied'));
    };

    const handleSubmitReview = async (): Promise<void> => {
        if (!period || submitting || dirty || lines.length === 0 || !canManage) return;
        if (payrollAlerts.missingSalary.length > 0) {
            message.error(t('payroll.alert.submitBlocked'));
            return;
        }
        setSubmitting(true);
        try {
            await updatePayrollPeriod(period.id, { status: 'review' });
            message.success(t('payroll.reviewSent'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('payroll.submitFail')}${detail}`);
        } finally {
            setSubmitting(false);
        }
    };

    const handleApprove = async (): Promise<void> => {
        if (!period || approving || !canApprove || dirty) return;
        if (payrollAlerts.missingSalary.length > 0) {
            message.error(t('payroll.alert.approveBlocked'));
            return;
        }
        setApproving(true);
        try {
            await approvePayrollPeriod(period.id);
            message.success(t('payroll.approved'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            message.error(approvalErrorMessage(error, t, 'payroll.approveFail'));
        } finally {
            setApproving(false);
        }
    };

    const handleRegisterPayment = async (method: ServicePaymentMethod, cash: number, files: File[]): Promise<void> => {
        if (!payLine || paying || !canPay) return;
        setPaying(true);
        try {
            await registerPayrollLinePayment(payLine.id, method, cash);
            message.success(t('payroll.paid'));
            // El pago ya quedó: si un archivo falla se avisa y se puede subir después.
            const failed = files.length > 0 ? await uploadReceipts(clientId, payLine.id, files, 'payroll') : [];
            if (failed.length > 0) message.error(formatTranslation(t('payables.receipt.someFailed'), { names: failed.map(file => file.name).join(', ') }), 10);
            setPayLine(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('payroll.payFail')}${detail}`);
        } finally {
            setPaying(false);
        }
    };

    const handleSign = async (line: PayrollLine, signed: boolean): Promise<void> => {
        if (!canPay || signingId) return;
        setSigningId(line.id);
        try {
            const updated = await setPayrollLineSigned(line.id, signed);
            setLines(prev => prev.map(item => (item.id === updated.id ? updated : item)));
            message.success(t('payroll.signSaved'));
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('payroll.signFail')}${detail}`);
        } finally {
            setSigningId(null);
        }
    };

    const handlePayDateChange = async (value: string): Promise<void> => {
        if (!period || !value || !canManage || locked) return;
        const previous = period.pay_date;
        setPeriod({ ...period, pay_date: value });
        try {
            const updated = await updatePayrollPeriod(period.id, { pay_date: value });
            setPeriod(updated);
        } catch (error) {
            console.error(error);
            setPeriod(prev => (prev ? { ...prev, pay_date: previous } : prev));
            message.error(t('payroll.saveFail'));
        }
    };

    const handleApplyLine = (updated: PayrollLine): void => {
        const employee = employeesById[updated.employee_id];
        if (!employee) return;
        const salary = resolveSalaryAt(
            salariesByEmployee[employee.id] ?? [],
            fechaBaseSalario(range.start, employee.hire_date)
        );
        const calculated = recalcLine(updated, employee, salary, mealConfig);
        setLines(prev => prev.map(item =>
            item.employee_id === calculated.employee_id ? calculated : item
        ));
        setDirty(true);
        setEditingLine(null);
    };

    const employeeName = useCallback((line: PayrollLine): string => {
        const employee = employeesById[line.employee_id];
        return line.employee_name || (employee ? employeeDisplayName(employee) : line.employee_id);
    }, [employeesById]);

    const otherIncomeFor = (line: PayrollLine): number =>
        round2(Math.max(0, line.gross - line.regular_pay - line.holiday_pay - line.overtime_pay));

    const columns: ColumnsType<PayrollLine> = [
        {
            title: t('payroll.col.employee'),
            key: 'employee',
            width: 190,
            fixed: isMobile ? undefined : 'left',
            render: (_, line) => {
                const employee = employeesById[line.employee_id];
                return (
                    <div>
                        <Text strong>{employeeName(line)}</Text>
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {employee?.position || '—'}
                                {employee?.area ? ` · ${areaLabel(employee.area, t)}` : ''}
                            </Text>
                        </div>
                    </div>
                );
            },
        },
        {
            title: t('payroll.col.type'),
            key: 'type',
            width: 130,
            render: (_, line) => {
                const employee = employeesById[line.employee_id];
                return employee ? (
                    <Tag>{payTypeLabel(employee.pay_type, t)}</Tag>
                ) : (
                    <Text type="secondary">—</Text>
                );
            },
        },
        {
            title: t('payroll.col.days'),
            key: 'days',
            width: 110,
            align: 'right',
            render: (_, line) => (
                <div>
                    <div>{line.days_worked - line.unpaid_days}</div>
                    {line.unpaid_days > 0 && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            -{line.unpaid_days} {t('payroll.days.unpaid')}
                        </Text>
                    )}
                    {line.holidays_worked > 0 && (
                        <div>
                            <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 12 }}>
                                {t('payroll.days.holidayShort')}: {line.holidays_worked}
                            </Tag>
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: t('payroll.col.hours'),
            key: 'hours',
            width: 110,
            align: 'right',
            render: (_, line) => {
                const employee = employeesById[line.employee_id];
                if (employee?.pay_type === 'hourly') {
                    return (
                        <div>
                            <div>{line.regular_hours} h</div>
                            {line.overtime_hours > 0 && (
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    +{line.overtime_hours} h
                                </Text>
                            )}
                        </div>
                    );
                }
                return line.overtime_hours > 0 ? `${line.overtime_hours} h` : '—';
            },
        },
        {
            title: t('payroll.col.regularPay'),
            dataIndex: 'regular_pay',
            key: 'regular_pay',
            width: 120,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.holidayPay'),
            dataIndex: 'holiday_pay',
            key: 'holiday_pay',
            width: 110,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.overtimePay'),
            dataIndex: 'overtime_pay',
            key: 'overtime_pay',
            width: 110,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.otherIncome'),
            key: 'other_income',
            width: 110,
            align: 'right',
            render: (_, line) => formatMoney(otherIncomeFor(line), currency, language),
        },
        {
            title: t('payroll.col.gross'),
            dataIndex: 'gross',
            key: 'gross',
            width: 125,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('payroll.col.ccss'),
            dataIndex: 'ccss',
            key: 'ccss',
            width: 110,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.meal'),
            dataIndex: 'meal',
            key: 'meal',
            width: 100,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.accounts'),
            dataIndex: 'personal_accounts',
            key: 'personal_accounts',
            width: 115,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.advances'),
            dataIndex: 'advances',
            key: 'advances',
            width: 105,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.otherDeductions'),
            dataIndex: 'other_deductions',
            key: 'other_deductions',
            width: 110,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('payroll.col.net'),
            dataIndex: 'net',
            key: 'net',
            width: 130,
            align: 'right',
            fixed: isMobile ? undefined : 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('payroll.col.pay'),
            key: 'pay',
            width: 190,
            render: (_, line) => {
                if (line.payment_method) {
                    return (
                        <div>
                            <Tag color="green">{t('payroll.paid')}</Tag>
                            <div>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {paymentMethodLabel(line.payment_method, t)}
                                    {line.cash_amount ? ` ${formatMoney(round2(line.net - line.cash_amount), currency, language)} + ${paymentMethodLabel('cash', t)} ${formatMoney(line.cash_amount, currency, language)}` : ''}
                                    {line.paid_at ? ` · ${formatDateLabel(line.paid_at, language)}` : ''}
                                </Text>
                            </div>
                        </div>
                    );
                }
                return <Tag>{t('payroll.pending')}</Tag>;
            },
        },
        {
            title: t('payroll.col.signature'),
            key: 'signature',
            width: 170,
            render: (_, line) => (
                <Checkbox
                    checked={line.signed}
                    disabled={
                        !canPay
                        || signingId === line.id
                        || !(period?.status === 'approved' || period?.status === 'paid')
                    }
                    onChange={event => void handleSign(line, event.target.checked)}
                    aria-label={`${t('payroll.sign')} ${employeeName(line)}`}
                >
                    {line.signed ? t('payroll.boleta.signed') : t('payroll.boleta.unsigned')}
                </Checkbox>
            ),
        },
        {
            title: t('payroll.col.actions'),
            key: 'actions',
            width: 100,
            fixed: isMobile ? undefined : 'right',
            render: (_, line) => (
                <Button
                    size="small"
                    icon={<EditOutlined />}
                    disabled={!canEditLines}
                    onClick={() => setEditingLine(line)}
                    aria-label={`${t('payroll.edit')} ${employeeName(line)}`}
                >
                    {t('payroll.edit')}
                </Button>
            ),
        },
    ];

    const approveDisabled = locked
        || dirty
        || lines.length === 0
        || saving
        || approving
        || payrollAlerts.missingSalary.length > 0;
    const showApprove = canApprove && period && !locked;
    const showSubmit = canManage && period && period.status === 'draft';

    const quickLinks = [
        can('personalAccounts.view') && { to: '/cuentas-personales', label: t('payroll.link.accounts') },
        can('aguinaldo.view') && { to: '/aguinaldo', label: t('payroll.link.aguinaldo') },
        can('settlements.view') && { to: '/liquidaciones', label: t('payroll.link.settlements') },
        can('ccss.view') && { to: '/ccss', label: t('payroll.link.ccss') },
    ].filter(Boolean) as Array<{ to: string; label: string }>;

    const configForPrint = useMemo(
        () => ({
            ccss_employee_rate: resolvedConfig.ccss_employee_rate,
            ccss_employer_rate: resolvedConfig.ccss_employer_rate,
            meal_amount: resolvedConfig.meal_amount,
        }),
        [resolvedConfig]
    );

    const editingEmployee = editingLine
        ? employeesById[editingLine.employee_id] ?? null
        : null;

    return (
        <div data-testid="payroll-page">
            {leaveHolder}
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                    marginBottom: 16,
                }}
            >
                <div>
                    <Title level={2} style={{ margin: 0 }}>
                        <AccountBookOutlined style={{ marginRight: 8 }} />
                        {t('payroll.title')}
                    </Title>
                    <Text type="secondary">{t('payroll.subtitle')}</Text>
                </div>
                <Space wrap>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load({ preserveDirty: true })}
                        loading={loading}
                    >
                        {t('service.refresh')}
                    </Button>
                    {canManage && (
                        <Button
                            icon={<SettingOutlined />}
                            onClick={() => setConfigOpen(true)}
                        >
                            {t('payroll.config')}
                        </Button>
                    )}
                </Space>
            </div>

            <Card
                variant="borderless"
                style={{
                    borderRadius: 16,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                    marginBottom: 16,
                }}
                styles={{ body: { padding: isMobile ? 12 : 16 } }}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                    }}
                >
                    <Space wrap>
                        <Button
                            icon={<LeftOutlined />}
                            onClick={() => guardLeave(() => setRange(previousQuincena(range)))}
                            aria-label={t('payroll.prevPeriod')}
                        >
                            {isMobile ? '' : t('payroll.prevPeriod')}
                        </Button>
                        <div style={{ textAlign: 'center', minWidth: 170 }}>
                            <Text strong style={{ display: 'block' }} data-testid="payroll-period-range">
                                {periodLabel}
                            </Text>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {t('payroll.payDate')}:{' '}
                                {period && canManage && !locked ? (
                                    <Input
                                        type="date"
                                        size="small"
                                        value={period.pay_date}
                                        onChange={event => void handlePayDateChange(event.target.value)}
                                        style={{ width: 140 }}
                                        aria-label={t('payroll.payDate')}
                                    />
                                ) : (
                                    formatDateLabel(period?.pay_date ?? range.end, language)
                                )}
                            </Text>
                        </div>
                        <Button
                            icon={<RightOutlined />}
                            onClick={() => guardLeave(() => setRange(nextQuincena(range)))}
                            aria-label={t('payroll.nextPeriod')}
                        >
                            {isMobile ? '' : t('payroll.nextPeriod')}
                        </Button>
                        <Button onClick={() => guardLeave(() => setRange(currentQuincena()))}>
                            {t('payroll.thisPeriod')}
                        </Button>
                    </Space>
                    <Space wrap>
                        {period && (
                            <span data-testid="payroll-status">
                                <Tag color={payrollStatusColor(period.status)}>
                                    {payrollStatusLabel(period.status, t)}
                                </Tag>
                            </span>
                        )}
                        {dirty && <Tag color="orange">{t('payroll.dirty')}</Tag>}
                    </Space>
                </div>
                {locked && period && (
                    <Alert
                        type="info"
                        showIcon
                        message={t('payroll.lockedHint')}
                        style={{ marginTop: 12 }}
                    />
                )}
                {!locked && payrollAlerts.missingSalary.length > 0 && (
                    <Alert
                        data-testid="payroll-alert-missing-salary"
                        type="error"
                        showIcon
                        message={t('payroll.alert.missingSalaryTitle')}
                        description={formatTranslation(t('payroll.alert.missingSalaryDesc'), {
                            names: payrollAlerts.missingSalary.join(', '),
                        })}
                        style={{ marginTop: 12 }}
                    />
                )}
                {!locked && payrollAlerts.salaryChange.length > 0 && (
                    <Alert
                        data-testid="payroll-alert-salary-change"
                        type="warning"
                        showIcon
                        message={t('payroll.alert.salaryChangeTitle')}
                        description={formatTranslation(t('payroll.alert.salaryChangeDesc'), {
                            names: payrollAlerts.salaryChange.join(', '),
                        })}
                        style={{ marginTop: 12 }}
                    />
                )}
                {quickLinks.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                        <Text type="secondary" style={{ fontSize: 13, marginRight: 8 }}>
                            {t('payroll.quickLinks')}:
                        </Text>
                        <Space wrap size={[12, 4]}>
                            {quickLinks.map(link => (
                                <Link key={link.to} to={link.to}>
                                    {link.label}
                                </Link>
                            ))}
                        </Space>
                    </div>
                )}
            </Card>

            {!loading && canManage && reviewPeople.length > 0 && (
                <HoursReview
                    people={reviewPeople}
                    clientId={clientId}
                    canFixMarks={can('clock.manage')}
                    onChanged={refreshHours}
                    onApply={canEditLines ? handleApplyHours : undefined}
                />
            )}

            {loading ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    loading
                />
            ) : !period ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    styles={{ body: { padding: isMobile ? 12 : 16 } }}
                >
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={
                            <div>
                                <Text strong style={{ display: 'block' }}>
                                    {t('payroll.newTitle')}
                                </Text>
                                <Text type="secondary">
                                    {periodLabel} · {t('payroll.prefillHint')}
                                </Text>
                            </div>
                        }
                    />
                    {canManage ? (
                        <div style={{ textAlign: 'center', marginTop: 16 }}>
                            <Space wrap>
                                <div>
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('payroll.payDate')}
                                    </Text>
                                    <Input
                                        type="date"
                                        value={payDate}
                                        onChange={event => setPayDate(event.target.value)}
                                        style={{ width: 160 }}
                                        aria-label={t('payroll.payDate')}
                                    />
                                </div>
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    loading={creating}
                                    onClick={() => void handleCreate()}
                                    style={{ marginTop: 18 }}
                                    data-testid="payroll-create"
                                >
                                    {t('payroll.create')}
                                </Button>
                            </Space>
                        </div>
                    ) : (
                        <div style={{ textAlign: 'center', marginTop: 12 }}>
                            <Text type="secondary">{t('payroll.emptyLines')}</Text>
                        </div>
                    )}
                </Card>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {locked && lines.length > 0 && (
                        <PaymentsList
                            clientId={clientId}
                            periodId={period.id}
                            prefix={period.end_date}
                            fileName={`Planilla ${activeClient?.name ?? ''}`}
                            lines={lines}
                            currency={currency}
                            canPay={canPay && period.status === 'approved'}
                            canManage={canManage}
                            receiptCounts={receiptCounts}
                            nameOf={employeeName}
                            onPay={setPayLine}
                            onReceipts={setReceiptsLine}
                        />
                    )}
                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                        styles={{ body: { padding: isMobile ? 12 : 16 } }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 12,
                                flexWrap: 'wrap',
                                marginBottom: 12,
                            }}
                        >
                            <div style={{ flex: 1, minWidth: 220 }}>
                                <Title level={4} style={{ margin: 0 }}>
                                    {t('payroll.period')}
                                </Title>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {t('payroll.prefillHint')}
                                </Text>
                            </div>
                            <Space wrap>
                                {canEditLines && (
                                    <>
                                        <Button
                                            icon={<SyncOutlined />}
                                            onClick={handleRecalc}
                                            disabled={lines.length === 0}
                                        >
                                            {t('payroll.recalc')}
                                        </Button>
                                    </>
                                )}
                                {canEditLines && (
                                    <Button
                                        type="primary"
                                        icon={<SaveOutlined />}
                                        loading={saving}
                                        disabled={!dirty || lines.length === 0}
                                        onClick={() => void handleSave()}
                                        data-testid="payroll-save"
                                    >
                                        {t('payroll.save')}
                                    </Button>
                                )}
                                {showSubmit && (
                                    <Button
                                        icon={<CheckCircleOutlined />}
                                        loading={submitting}
                                        disabled={
                                            dirty
                                            || saving
                                            || lines.length === 0
                                            || payrollAlerts.missingSalary.length > 0
                                        }
                                        onClick={() => void handleSubmitReview()}
                                    >
                                        {t('payroll.submitReview')}
                                    </Button>
                                )}
                                {showApprove && (
                                    <span data-testid="payroll-approve">
                                        <Popconfirm
                                            title={
                                                <div>
                                                    <div>{t('payroll.approveConfirmTitle')}</div>
                                                    <div style={{ fontWeight: 400, fontSize: 13, marginTop: 4 }}>
                                                        {formatTranslation(t('payroll.approveConfirmDesc'), {
                                                            total: formatMoney(totals.net, currency, language),
                                                            count: lines.length,
                                                        })}
                                                    </div>
                                                </div>
                                            }
                                            okText={t('payroll.approve')}
                                            cancelText={t('payroll.cancel')}
                                            onConfirm={() => void handleApprove()}
                                            disabled={approveDisabled}
                                        >
                                            <Button
                                                type="primary"
                                                icon={<CheckCircleOutlined />}
                                                loading={approving}
                                                disabled={approveDisabled}
                                            >
                                                {t('payroll.approve')}
                                            </Button>
                                        </Popconfirm>
                                    </span>
                                )}
                                {!canApprove && period && !locked && (
                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                        {t('payroll.approveOnlyOwner')}
                                    </Text>
                                )}
                            </Space>
                        </div>

                        {showApprove && approveDisabled && (
                            <Text type="secondary" style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
                                {dirty
                                    ? t('payroll.dirty')
                                    : lines.length === 0
                                        ? t('payroll.emptyLinesHint')
                                        : ''}
                            </Text>
                        )}

                        <Table<PayrollLine>
                            rowKey={line => line.id || line.employee_id}
                            size="small"
                            bordered
                            loading={loading}
                            columns={columns}
                            dataSource={lines}
                            pagination={false}
                            scroll={{ x: 1970 }}
                            locale={{
                                emptyText: (
                                    <div style={{ padding: 24 }}>
                                        <Empty
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                            description={
                                                <div>
                                                    <Text strong style={{ display: 'block' }}>
                                                        {t('payroll.emptyLines')}
                                                    </Text>
                                                    <Text type="secondary">
                                                        {t('payroll.emptyLinesHint')}
                                                    </Text>
                                                </div>
                                            }
                                        />
                                    </div>
                                ),
                            }}
                        />
                    </Card>

                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                        styles={{ body: { padding: isMobile ? 12 : 16 } }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 12,
                                flexWrap: 'wrap',
                                marginBottom: 12,
                            }}
                        >
                            <Title level={4} style={{ margin: 0 }}>
                                {t('payroll.totals')}
                            </Title>
                            <Space wrap>
                                <Button
                                    icon={<PrinterOutlined />}
                                    disabled={!period || lines.length === 0}
                                    onClick={() => window.print()}
                                    data-testid="payroll-print"
                                >
                                    {t('payroll.print')}
                                </Button>
                            </Space>
                        </div>
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                                gap: 12,
                            }}
                        >
                            {[
                                { label: t('payroll.total.gross'), value: totals.gross },
                                { label: t('payroll.total.ccss'), value: totals.ccss },
                                { label: t('payroll.total.meal'), value: totals.meal },
                                { label: t('payroll.total.accounts'), value: totals.accounts },
                                { label: t('payroll.total.advances'), value: totals.advances },
                                { label: t('payroll.total.otherDeductions'), value: totals.otherDeductions },
                                { label: t('payroll.total.net'), value: totals.net, strong: true },
                                { label: t('payroll.total.employerCcss'), value: employerCcssMonthly },
                            ].map(item => (
                                <div
                                    key={item.label}
                                    style={{
                                        border: '1px solid #F3F4F6',
                                        borderRadius: 12,
                                        padding: 12,
                                    }}
                                >
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {item.label}
                                    </Text>
                                    <div
                                        data-testid={`payroll-total-${item.label}`}
                                        style={{
                                            fontSize: item.strong ? 22 : 16,
                                            fontWeight: item.strong ? 700 : 600,
                                            marginTop: 4,
                                            fontVariantNumeric: 'tabular-nums',
                                        }}
                                    >
                                        {formatMoney(item.value, currency, language)}
                                    </div>
                                </div>
                            ))}
                        </div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 10 }}>
                            {t('payroll.total.employees')}: {lines.length} · {t('payroll.printHint')}
                        </Text>
                    </Card>
                </div>
            )}

            {configOpen && (
                <PayrollConfigModal
                    open
                    clientId={clientId}
                    configs={configs}
                    canManage={canManage}
                    onClose={() => setConfigOpen(false)}
                    onChanged={rows => setConfigs(rows)}
                />
            )}

            {editingLine && (
                <PayrollLineModal
                    key={editingLine.id}
                    open
                    line={editingLine}
                    employee={editingEmployee}
                    pendingAccounts={accounts}
                    pendingAdvances={advances}
                    locked={!canEditLines}
                    currency={currency}
                    onCancel={() => setEditingLine(null)}
                    onApply={handleApplyLine}
                />
            )}

            {payLine && (
                <PayrollPayModal
                    line={payLine}
                    name={employeeName(payLine)}
                    currency={currency}
                    loading={paying}
                    onCancel={() => setPayLine(null)}
                    onConfirm={(method, cash, files) => void handleRegisterPayment(method, cash, files)}
                />
            )}
            {receiptsLine && (
                <ReceiptsModal
                    clientId={clientId}
                    paymentId={receiptsLine.id}
                    title={`${t('payroll.receipts')} · ${employeeName(receiptsLine)}`}
                    canEdit={canManage}
                    source="payroll"
                    onClose={() => setReceiptsLine(null)}
                    onChanged={() => void load({ silent: true, preserveDirty: true })}
                />
            )}

            {period && lines.length > 0 && createPortal(
                <div id="print-area">
                    <PayrollPrintView
                        clientName={activeClient?.name || ''}
                        currency={currency}
                        period={period}
                        lines={lines}
                        employeesById={employeesById}
                        config={configForPrint}
                        employerCcssMonthly={employerCcssMonthly}
                    />
                </div>,
                document.body
            )}
        </div>
    );
};

export default Payroll;
