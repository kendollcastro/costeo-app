import React, { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Input,
    Modal,
    Select,
    Space,
    Steps,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../common/NumberField';
import {
    CheckCircleOutlined,
    PrinterOutlined,
    SaveOutlined,
} from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import type {
    Employee,
    EmployeeSalary,
    PayrollConfig,
    PayrollLine,
    PayrollPeriod,
    Settlement,
    SettlementReason,
} from '../../types';
import {
    createSettlement,
    updateSettlement,
    type SettlementInput,
} from '../../services/payroll';
import {
    calcularLiquidacion,
    daysBetweenInclusive,
    mesesAntiguedad,
    requiereCesantiaManual,
    type LiquidacionResultado,
} from '../../domain/planilla/liquidacion';
import { aguinaldoWindow } from '../../domain/planilla/aguinaldo';
import { resolvePayrollConfigAt } from '../../domain/planilla/config';
import { resolveSalaryAt } from '../../domain/personal/salary';
import {
    employeeDisplayName,
    formatDateLabel,
    formatMoney,
} from '../../utils/personal';
import { settlementReasonLabel } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

const { Text, Title } = Typography;

const REASONS: readonly SettlementReason[] = [
    'renuncia',
    'despido',
    'mutuo_acuerdo',
    'periodo_prueba',
    'otro',
];

const todayISO = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

interface Props {
    open: boolean;
    clientId: string;
    employees: Employee[];
    salariesByEmployee: Record<string, EmployeeSalary[]>;
    configs: PayrollConfig[];
    payrollPeriods: PayrollPeriod[];
    payrollLines: PayrollLine[];
    editing: Settlement | null;
    currency: 'crc' | 'usd';
    onCancel: () => void;
    onSaved: (settlement: Settlement) => Promise<void> | void;
    onFinished: (settlement: Settlement) => void;
    onPrint: (settlement: Settlement, mode: 'boleta' | 'letter') => void;
}

const SettlementWizard: React.FC<Props> = ({
    open,
    clientId,
    employees,
    salariesByEmployee,
    configs,
    payrollPeriods,
    payrollLines,
    editing,
    currency,
    onCancel,
    onSaved,
    onFinished,
    onPrint,
}) => {
    const { t, language } = useLanguage();

    const [step, setStep] = useState<number>(editing ? 1 : 0);
    const [saved, setSaved] = useState<Settlement | null>(null);
    const [saving, setSaving] = useState(false);

    const editingBreakdown = (editing?.breakdown ?? {}) as Record<string, unknown>;
    const editingManualEntered = editingBreakdown.requiere_cesantia_manual === true
        && editingBreakdown.cesantia_manual_ingresada === true;

    const [employeeId, setEmployeeId] = useState(editing?.employee_id ?? '');
    const [reason, setReason] = useState<SettlementReason>(editing?.reason ?? 'renuncia');
    const [terminationDate, setTerminationDate] = useState(
        editing?.termination_date ?? todayISO()
    );
    const [withResponsibility, setWithResponsibility] = useState(
        editing?.with_responsibility ?? false
    );
    const [hireDate, setHireDate] = useState(
        editing?.hire_date ? editing.hire_date.slice(0, 10) : ''
    );
    const [monthlySalary, setMonthlySalary] = useState(editing?.monthly_salary ?? 0);
    const [pendingDays, setPendingDays] = useState(editing?.pending_days ?? 0);
    const [regularHours, setRegularHours] = useState(editing?.regular_hours ?? 0);
    const [overtimeHours, setOvertimeHours] = useState(editing?.overtime_hours ?? 0);
    const [holidaysWorked, setHolidaysWorked] = useState(editing?.holidays_worked ?? 0);
    const [aguinaldoIncome, setAguinaldoIncome] = useState(editing?.aguinaldo_income ?? 0);
    const [vacationDays, setVacationDays] = useState(
        editing ? String(editing.vacation_days) : ''
    );
    const [manualSeverance, setManualSeverance] = useState<string>(() => {
        if (!editing || !editingManualEntered) return '';
        const raw = editingBreakdown.cesantia_manual;
        const value = raw !== undefined && raw !== null && Number.isFinite(Number(raw))
            ? Number(raw)
            : Number(editing.severance_amount ?? 0);
        return String(value);
    });
    const [otherIncome, setOtherIncome] = useState(editing?.other_income ?? 0);
    const [meal, setMeal] = useState(editing?.meal ?? 0);
    const [otherDeductions, setOtherDeductions] = useState(editing?.other_deductions ?? 0);
    const [notes, setNotes] = useState(editing?.notes ?? '');

    const employee = useMemo(
        () => employees.find(item => item.id === employeeId) ?? null,
        [employees, employeeId]
    );

    const seniorityDays = useMemo(
        () => (hireDate && terminationDate ? daysBetweenInclusive(hireDate, terminationDate) : 0),
        [hireDate, terminationDate]
    );

    const seniorityMonths = useMemo(
        () => mesesAntiguedad(
            { hire_date: hireDate || null },
            {
                fecha_salida: terminationDate || todayISO(),
                antiguedad_dias: seniorityDays,
            }
        ),
        [hireDate, terminationDate, seniorityDays]
    );

    const noticeApplies = withResponsibility
        && reason !== 'renuncia'
        && seniorityMonths >= 3;

    const requiresManualSeverance = useMemo(
        () => requiereCesantiaManual(
            { hire_date: hireDate || null },
            {
                fecha_salida: terminationDate || todayISO(),
                motivo: reason,
                con_responsabilidad: withResponsibility,
                antiguedad_dias: seniorityDays,
            }
        ),
        [hireDate, terminationDate, reason, withResponsibility, seniorityDays]
    );

    const manualSeveranceTrimmed = manualSeverance.trim();
    const manualSeveranceNumber = manualSeveranceTrimmed === ''
        ? null
        : Number(manualSeveranceTrimmed);
    const manualSeveranceValid = manualSeveranceNumber !== null
        && Number.isFinite(manualSeveranceNumber)
        && manualSeveranceNumber >= 0;
    const manualSeveranceMissing = requiresManualSeverance && !manualSeveranceValid;

    const config = useMemo(
        () => resolvePayrollConfigAt(configs, terminationDate || todayISO()),
        [configs, terminationDate]
    );

    const prefillFromEmployee = (target: Employee, date: string): void => {
        setHireDate(target.hire_date ? target.hire_date.slice(0, 10) : '');
        const salary = resolveSalaryAt(salariesByEmployee[target.id] ?? [], date);
        setMonthlySalary(salary?.monthly_salary ?? 0);
        const resolved = resolvePayrollConfigAt(configs, date);
        setMeal(target.meal_deduction ? resolved.meal_amount : 0);

        if (target.pay_type === 'professional') {
            setAguinaldoIncome(0);
            return;
        }
        const year = Number(date.slice(0, 4)) || new Date().getFullYear();
        const group = aguinaldoWindow(year);
        const periodById = new Map<string, PayrollPeriod>();
        payrollPeriods.forEach(period => periodById.set(period.id, period));
        const income = payrollLines
            .filter(line => line.employee_id === target.id)
            .reduce((sum, line) => {
                const period = periodById.get(line.period_id);
                if (!period) return sum;
                if (period.end_date < group.start || period.end_date > date) return sum;
                return sum + line.gross;
            }, 0);
        setAguinaldoIncome(round2(income));
    };

    const handleEmployeeChange = (id: string): void => {
        setEmployeeId(id);
        const target = employees.find(item => item.id === id);
        if (target) prefillFromEmployee(target, terminationDate || todayISO());
    };

    const handleTerminationDateChange = (value: string): void => {
        setTerminationDate(value);
        if (employee && value) prefillFromEmployee(employee, value);
    };

    const vacationDaysInput = vacationDays.trim() === ''
        ? undefined
        : Number(vacationDays);

    const result: LiquidacionResultado = useMemo(
        () => calcularLiquidacion(
            {
                pay_type: employee?.pay_type,
                meal_deduction: employee?.meal_deduction,
                hire_date: hireDate || null,
            },
            { monthly_salary: monthlySalary },
            {
                fecha_salida: terminationDate || todayISO(),
                motivo: reason,
                con_responsabilidad: withResponsibility,
                dias_pendientes: pendingDays,
                horas_regulares: regularHours,
                horas_extra: overtimeHours,
                feriados_trabajados: holidaysWorked,
                ingresos_aguinaldo: aguinaldoIncome,
                antiguedad_dias: seniorityDays,
                vacaciones_dias: vacationDaysInput,
                comida: meal,
                otras_deducciones: otherDeductions,
                otros_ingresos: otherIncome,
                cesantia_manual: requiresManualSeverance && manualSeveranceValid
                    ? manualSeveranceNumber ?? undefined
                    : undefined,
            },
            { meal_amount: config.meal_amount }
        ),
        [
            employee,
            hireDate,
            monthlySalary,
            terminationDate,
            reason,
            withResponsibility,
            pendingDays,
            regularHours,
            overtimeHours,
            holidaysWorked,
            aguinaldoIncome,
            seniorityDays,
            vacationDaysInput,
            meal,
            otherDeductions,
            otherIncome,
            requiresManualSeverance,
            manualSeveranceValid,
            manualSeveranceNumber,
            config.meal_amount,
        ]
    );

    const money = (value: number): string => formatMoney(value, currency, language);
    const daysLabel = (value: number): string =>
        `${value} ${language === 'en' ? 'days' : 'días'}`;

    const handleSave = async (): Promise<void> => {
        if (!clientId || !employeeId || !terminationDate || saving) return;
        if (requiresManualSeverance && !manualSeveranceValid) {
            message.error(t('settlements.manualSeveranceRequired'));
            return;
        }
        setSaving(true);
        try {
            const breakdown: Record<string, unknown> = {
                ...result,
                requiere_cesantia_manual: requiresManualSeverance,
                cesantia_manual_ingresada: requiresManualSeverance ? manualSeveranceValid : false,
                ...(requiresManualSeverance && manualSeveranceNumber !== null
                    ? { cesantia_manual: round2(manualSeveranceNumber) }
                    : {}),
            };
            const payload: SettlementInput = {
                employee_id: employeeId,
                termination_date: terminationDate,
                reason,
                with_responsibility: withResponsibility,
                hire_date: hireDate || null,
                monthly_salary: monthlySalary,
                seniority_days: result.antiguedad_dias,
                pending_days: pendingDays,
                regular_hours: regularHours,
                overtime_hours: overtimeHours,
                holidays_worked: holidaysWorked,
                aguinaldo_income: aguinaldoIncome,
                pending_salary: result.salario_pendiente,
                vacation_days: result.vacaciones_dias,
                vacation_amount: result.vacaciones,
                aguinaldo_amount: result.aguinaldo,
                notice_days: result.preaviso_dias,
                notice_amount: result.preaviso,
                severance_days: result.cesantia_dias,
                severance_amount: result.cesantia,
                other_income: result.otros_ingresos,
                gross: result.bruto,
                meal: result.comida,
                other_deductions: result.otras_deducciones,
                net: result.neto,
                notes: notes.trim() || null,
                breakdown,
            };
            const savedRow = editing
                ? await updateSettlement(editing.id, payload)
                : await createSettlement(clientId, payload);
            setSaved(savedRow);
            setStep(2);
            message.success(t('settlements.saved'));
            await onSaved(savedRow);
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('settlements.saveFail')}${detail}`);
        } finally {
            setSaving(false);
        }
    };

    const handleClose = (): void => {
        if (saved) {
            onFinished(saved);
        } else {
            onCancel();
        }
    };

    const headerEmployee = employee ? employeeDisplayName(employee) : '';

    const previewRows: Array<{ label: string; value: number }> = [
        { label: t('settlements.breakdown.pendingSalary'), value: result.salario_pendiente },
    ];
    if (result.pago_horas_regulares > 0) {
        previewRows.push({
            label: `${t('settlements.breakdown.regularHours')} (${regularHours} h)`,
            value: result.pago_horas_regulares,
        });
    }
    if (result.pago_horas_extra > 0) {
        previewRows.push({
            label: `${t('settlements.breakdown.overtime')} (${overtimeHours} h)`,
            value: result.pago_horas_extra,
        });
    }
    if (result.pago_feriados > 0) {
        previewRows.push({
            label: t('settlements.breakdown.holidays'),
            value: result.pago_feriados,
        });
    }
    previewRows.push({
        label: `${t('settlements.breakdown.vacation')} (${daysLabel(result.vacaciones_dias)})`,
        value: result.vacaciones,
    });
    previewRows.push({
        label: t('settlements.breakdown.aguinaldo'),
        value: result.aguinaldo,
    });
    if (result.preaviso > 0) {
        previewRows.push({
            label: `${t('settlements.breakdown.notice')} (${daysLabel(result.preaviso_dias)})`,
            value: result.preaviso,
        });
    }
    if (requiresManualSeverance || result.cesantia > 0) {
        previewRows.push({
            label: requiresManualSeverance
                ? t('settlements.breakdown.manualSeverance')
                : `${t('settlements.breakdown.severance')} (${daysLabel(result.cesantia_dias)})`,
            value: result.cesantia,
        });
    }
    if (result.otros_ingresos > 0) {
        previewRows.push({
            label: t('settlements.breakdown.otherIncome'),
            value: result.otros_ingresos,
        });
    }

    const footer = step === 0 ? (
        <Space>
            <Button onClick={onCancel}>{t('payroll.cancel')}</Button>
            <Button
                type="primary"
                disabled={!employeeId || !terminationDate}
                onClick={() => setStep(1)}
                data-testid="settlement-next"
            >
                {t('settlements.next')}
            </Button>
        </Space>
    ) : step === 1 ? (
        <Space wrap>
            <Button onClick={() => setStep(0)}>{t('settlements.back')}</Button>
            <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                disabled={!employeeId || !terminationDate || manualSeveranceMissing}
                onClick={() => void handleSave()}
                data-testid="settlement-save"
            >
                {t('settlements.saveDraft')}
            </Button>
        </Space>
    ) : (
        <Space wrap>
            {saved && (
                <>
                    <Button
                        icon={<PrinterOutlined />}
                        onClick={() => onPrint(saved, 'boleta')}
                        data-testid="settlement-print-boleta"
                    >
                        {t('settlements.printBoleta')}
                    </Button>
                    {(saved.reason === 'despido' || saved.reason === 'mutuo_acuerdo') && (
                        <Button
                            icon={<PrinterOutlined />}
                            onClick={() => onPrint(saved, 'letter')}
                            data-testid="settlement-print-letter"
                        >
                            {t('settlements.printLetter')}
                        </Button>
                    )}
                </>
            )}
            <Button type="primary" onClick={handleClose} data-testid="settlement-done">
                {t('settlements.step.done')}
            </Button>
        </Space>
    );

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={editing ? t('settlements.editTitle') : t('settlements.wizardTitle')}
            onCancel={handleClose}
            footer={footer}
            width={820}
            destroyOnHidden
        >
            <Steps
                current={step}
                size="small"
                style={{ marginBottom: 20 }}
                items={[
                    { title: t('settlements.step.reason') },
                    { title: t('settlements.step.calc') },
                    { title: t('settlements.step.done') },
                ]}
            />

            {step === 0 && (
                <Space direction="vertical" size={14} style={{ width: '100%' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.employee')}
                            </Text>
                            <Select<string>
                                value={employeeId || undefined}
                                onChange={handleEmployeeChange}
                                disabled={Boolean(editing)}
                                style={{ width: '100%' }}
                                placeholder={t('settlements.employee')}
                                options={employees.map(item => ({
                                    value: item.id,
                                    label: employeeDisplayName(item),
                                }))}
                                aria-label={t('settlements.employee')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.reason')}
                            </Text>
                            <Select<SettlementReason>
                                value={reason}
                                onChange={setReason}
                                style={{ width: '100%' }}
                                options={REASONS.map(item => ({
                                    value: item,
                                    label: settlementReasonLabel(item, t),
                                }))}
                                aria-label={t('settlements.reason')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.exitDate')}
                            </Text>
                            <Input
                                type="date"
                                value={terminationDate}
                                onChange={event => handleTerminationDateChange(event.target.value)}
                                aria-label={t('settlements.exitDate')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.hireDate')}
                            </Text>
                            <Input
                                type="date"
                                value={hireDate}
                                onChange={event => setHireDate(event.target.value)}
                                aria-label={t('settlements.hireDate')}
                            />
                        </div>
                    </div>

                    <div style={{ border: '1px solid #F3F4F6', borderRadius: 12, padding: 12 }}>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('settlements.seniority')}
                        </Text>
                        <Text strong>
                            {hireDate && terminationDate
                                ? `${daysLabel(seniorityDays)} (${seniorityMonths} ${language === 'en' ? 'months' : 'meses'})`
                                : '—'}
                        </Text>
                    </div>

                    <Checkbox
                        checked={withResponsibility}
                        onChange={event => setWithResponsibility(event.target.checked)}
                    >
                        {t('settlements.withResponsibility')}
                    </Checkbox>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {t('settlements.withResponsibilityHint')}
                    </Text>
                    {requiresManualSeverance && (
                        <Alert
                            type="warning"
                            showIcon
                            message={t('settlements.manualSeveranceNote')}
                        />
                    )}
                    {!noticeApplies && (
                        <Alert
                            type="info"
                            showIcon
                            message={t('settlements.noResponsibility')}
                        />
                    )}
                </Space>
            )}

            {step === 1 && (
                <div>
                    <div
                        style={{
                            marginBottom: 14,
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: '#F9FAFB',
                        }}
                    >
                        <Text strong>
                            {headerEmployee} · {settlementReasonLabel(reason, t)}
                        </Text>
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {t('settlements.exitDate')}: {formatDateLabel(terminationDate, language)}
                                {' · '}
                                {t('settlements.hireDate')}: {formatDateLabel(hireDate || null, language)}
                                {' · '}
                                {t('settlements.seniority')}: {daysLabel(seniorityDays)}
                            </Text>
                        </div>
                    </div>

                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                            gap: 12,
                        }}
                    >
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.salary')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={1000}
                                value={monthlySalary}
                                onChange={value => setMonthlySalary(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.salary')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.pendingDays')}
                            </Text>
                            <InputNumber
                                min={0}
                                max={31}
                                step={0.5}
                                value={pendingDays}
                                onChange={value => setPendingDays(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.pendingDays')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.regularHours')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={0.5}
                                value={regularHours}
                                onChange={value => setRegularHours(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.regularHours')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.overtimeHours')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={0.5}
                                value={overtimeHours}
                                onChange={value => setOvertimeHours(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.overtimeHours')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.holidays')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={0.5}
                                value={holidaysWorked}
                                onChange={value => setHolidaysWorked(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.holidays')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.aguinaldoIncome')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={1000}
                                value={aguinaldoIncome}
                                onChange={value => setAguinaldoIncome(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.aguinaldoIncome')}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {t('settlements.aguinaldoIncomeHint')}
                            </Text>
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.vacationDays')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={0.5}
                                value={vacationDays === '' ? null : Number(vacationDays)}
                                onChange={value => setVacationDays(
                                    value === null || value === undefined ? '' : String(value)
                                )}
                                style={{ width: '100%' }}
                                placeholder={String(round2(seniorityDays / 30))}
                                aria-label={t('settlements.vacationDays')}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {t('settlements.vacationDaysHint')}
                            </Text>
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.otherIncome')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={1000}
                                value={otherIncome}
                                onChange={value => setOtherIncome(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.otherIncome')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.meal')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={500}
                                value={meal}
                                onChange={value => setMeal(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.meal')}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.otherDeductions')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={1000}
                                value={otherDeductions}
                                onChange={value => setOtherDeductions(Number(value ?? 0))}
                                style={{ width: '100%' }}
                                aria-label={t('settlements.otherDeductions')}
                            />
                        </div>
                    </div>

                    {requiresManualSeverance && (
                        <div style={{ marginTop: 14 }}>
                            <Alert
                                type="warning"
                                showIcon
                                message={t('settlements.manualSeveranceNote')}
                                style={{ marginBottom: 10 }}
                            />
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('settlements.manualSeverance')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={1000}
                                value={manualSeveranceTrimmed === '' ? null : Number(manualSeveranceTrimmed)}
                                onChange={value => setManualSeverance(
                                    value === null || value === undefined ? '' : String(value)
                                )}
                                style={{ width: '100%' }}
                                status={manualSeveranceMissing ? 'error' : undefined}
                                aria-label={t('settlements.manualSeverance')}
                            />
                            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                                {t('settlements.manualSeveranceHint')}
                            </Text>
                            {manualSeveranceMissing && (
                                <Text type="danger" style={{ fontSize: 13 }}>
                                    {t('settlements.manualSeveranceRequired')}
                                </Text>
                            )}
                        </div>
                    )}

                    <div style={{ marginTop: 12 }}>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('settlements.notes')}
                        </Text>
                        <Input.TextArea
                            rows={2}
                            value={notes}
                            onChange={event => setNotes(event.target.value)}
                            aria-label={t('settlements.notes')}
                        />
                    </div>

                    {!result.aplica_preaviso_cesantia && (
                        <Alert
                            type="info"
                            showIcon
                            message={t('settlements.noResponsibility')}
                            style={{ marginTop: 12 }}
                        />
                    )}

                    <div
                        data-testid="settlement-preview"
                        style={{
                            marginTop: 16,
                            border: '1px solid #E5E7EB',
                            borderRadius: 12,
                            padding: 12,
                        }}
                    >
                        <Title level={5} style={{ marginTop: 0 }}>
                            {t('settlements.breakdownTitle')}
                        </Title>
                        {previewRows.map(row => (
                            <div
                                key={row.label}
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    gap: 12,
                                    padding: '3px 0',
                                    fontSize: 13,
                                }}
                            >
                                <Text>{row.label}</Text>
                                <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {money(row.value)}
                                </Text>
                            </div>
                        ))}
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 12,
                                padding: '5px 0',
                                borderTop: '1px solid #E5E7EB',
                                marginTop: 6,
                                fontWeight: 700,
                            }}
                        >
                            <Text strong>{t('settlements.breakdown.gross')}</Text>
                            <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                                {money(result.bruto)}
                            </Text>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 12,
                                padding: '3px 0',
                                fontSize: 13,
                            }}
                        >
                            <Text>{t('settlements.breakdown.meal')}</Text>
                            <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                                −{money(result.comida)}
                            </Text>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 12,
                                padding: '3px 0',
                                fontSize: 13,
                            }}
                        >
                            <Text>{t('settlements.breakdown.otherDeductions')}</Text>
                            <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                                −{money(result.otras_deducciones)}
                            </Text>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 12,
                                padding: '6px 0 0',
                                borderTop: '1px solid #E5E7EB',
                                marginTop: 6,
                            }}
                        >
                            <Text strong style={{ fontSize: 15 }}>
                                {t('settlements.breakdown.net')}
                            </Text>
                            <Text strong style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>
                                {money(result.neto)}
                            </Text>
                        </div>
                    </div>
                </div>
            )}

            {step === 2 && saved && (
                <div data-testid="settlement-done" style={{ textAlign: 'center', padding: '16px 0' }}>
                    <CheckCircleOutlined style={{ fontSize: 46, color: '#16A34A' }} />
                    <Title level={4} style={{ marginTop: 12 }}>
                        {t('settlements.saved')}
                    </Title>
                    <Text style={{ display: 'block' }}>
                        {headerEmployee} · {settlementReasonLabel(saved.reason, t)} ·{' '}
                        {formatDateLabel(saved.termination_date, language)}
                    </Text>
                    <div
                        style={{
                            fontSize: 26,
                            fontWeight: 700,
                            marginTop: 12,
                            fontVariantNumeric: 'tabular-nums',
                        }}
                    >
                        {money(saved.net)}
                    </div>
                </div>
            )}
        </Modal>
    );
};

export default SettlementWizard;
