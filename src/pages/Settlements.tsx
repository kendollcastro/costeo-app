import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Empty,
    Modal,
    Popconfirm,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    CheckCircleOutlined,
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
    PrinterOutlined,
    ReloadOutlined,
    SolutionOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    Employee,
    EmployeeSalary,
    PayrollConfig,
    PayrollLine,
    PayrollPeriod,
    ServicePaymentMethod,
    Settlement,
} from '../types';
import { getEmployees, getSalaries } from '../services/personal';
import {
    approveSettlement,
    deleteSettlement,
    getPayrollConfigs,
    getPayrollLines,
    getPayrollPeriods,
    getSettlements,
    registerSettlementPayment,
    setSettlementSigned,
} from '../services/payroll';
import {
    employeeDisplayName,
    formatDateLabel,
    formatDateTimeLabel,
    formatMoney,
} from '../utils/personal';
import { paymentMethodLabel } from '../utils/service';
import {
    approvalErrorMessage,
    formatTranslation,
    settlementManualSeveranceMissing,
    settlementReasonLabel,
    settlementRequiresManualSeverance,
    settlementStatusColor,
    settlementStatusLabel,
} from '../utils/planilla';
import PaymentMethodModal from '../components/planilla/PaymentMethodModal';
import SettlementPrintView from '../components/planilla/SettlementPrintView';
import SettlementWizard from '../components/planilla/SettlementWizard';

const { Title, Text } = Typography;

interface DetailModalProps {
    open: boolean;
    settlement: Settlement;
    employee: Employee | null;
    currency: 'crc' | 'usd';
    canManage: boolean;
    canApprove: boolean;
    canPay: boolean;
    approving: boolean;
    signing: boolean;
    onClose: () => void;
    onEdit: (settlement: Settlement) => void;
    onDelete: (settlement: Settlement) => void;
    onApprove: (settlement: Settlement) => void;
    onPay: (settlement: Settlement) => void;
    onSign: (settlement: Settlement, signed: boolean) => void;
    onPrint: (settlement: Settlement, mode: 'boleta' | 'letter') => void;
}

const SettlementDetailModal: React.FC<DetailModalProps> = ({
    open,
    settlement,
    employee,
    currency,
    canManage,
    canApprove,
    canPay,
    approving,
    signing,
    onClose,
    onEdit,
    onDelete,
    onApprove,
    onPay,
    onSign,
    onPrint,
}) => {
    const { t, language } = useLanguage();
    const money = (value: number): string => formatMoney(value, currency, language);
    const name = employee ? employeeDisplayName(employee) : settlement.employee_id;

    const breakdown = (settlement.breakdown ?? {}) as Record<string, unknown>;
    const num = (key: string, fallback: number): number => {
        const value = Number(breakdown[key]);
        return Number.isFinite(value) ? value : fallback;
    };
    const regularHoursPay = num('pago_horas_regulares', 0);
    const overtimePay = num('pago_horas_extra', 0);
    const holidayPay = num('pago_feriados', 0);
    const requiresManualSeverance = settlementRequiresManualSeverance(settlement);
    const manualSeverancePending = settlementManualSeveranceMissing(settlement);

    const daysLabel = (value: number): string =>
        `${value} ${language === 'en' ? 'days' : 'días'}`;

    const rows: Array<{ label: string; value: number }> = [
        {
            label: t('settlements.breakdown.pendingSalary'),
            value: settlement.pending_salary,
        },
    ];
    if (regularHoursPay > 0) {
        rows.push({
            label: `${t('settlements.breakdown.regularHours')} (${settlement.regular_hours} h)`,
            value: regularHoursPay,
        });
    }
    if (overtimePay > 0) {
        rows.push({
            label: `${t('settlements.breakdown.overtime')} (${settlement.overtime_hours} h)`,
            value: overtimePay,
        });
    }
    if (holidayPay > 0) {
        rows.push({
            label: t('settlements.breakdown.holidays'),
            value: holidayPay,
        });
    }
    rows.push({
        label: `${t('settlements.breakdown.vacation')} (${daysLabel(settlement.vacation_days)})`,
        value: settlement.vacation_amount,
    });
    rows.push({
        label: t('settlements.breakdown.aguinaldo'),
        value: settlement.aguinaldo_amount,
    });
    if (settlement.notice_amount > 0) {
        rows.push({
            label: `${t('settlements.breakdown.notice')} (${daysLabel(settlement.notice_days)})`,
            value: settlement.notice_amount,
        });
    }
    if (requiresManualSeverance) {
        rows.push({
            label: t('settlements.breakdown.manualSeverance'),
            value: settlement.severance_amount,
        });
    } else if (settlement.severance_amount > 0) {
        rows.push({
            label: `${t('settlements.breakdown.severance')} (${daysLabel(settlement.severance_days)})`,
            value: settlement.severance_amount,
        });
    }
    if (settlement.other_income > 0) {
        rows.push({
            label: t('settlements.breakdown.otherIncome'),
            value: settlement.other_income,
        });
    }

    const infoItems: Array<{ label: string; content: React.ReactNode }> = [
        {
            label: t('settlements.employee'),
            content: (
                <div>
                    <Text strong>{name}</Text>
                    {employee?.position ? (
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {employee.position}
                            </Text>
                        </div>
                    ) : null}
                </div>
            ),
        },
        {
            label: t('settlements.exitDate'),
            content: formatDateLabel(settlement.termination_date, language),
        },
        {
            label: t('settlements.reason'),
            content: settlementReasonLabel(settlement.reason, t),
        },
        {
            label: t('settlements.withResponsibility'),
            content: settlement.with_responsibility
                ? t('settlements.yes')
                : t('settlements.no'),
        },
        {
            label: t('settlements.hireDate'),
            content: formatDateLabel(settlement.hire_date || null, language),
        },
        {
            label: t('settlements.seniority'),
            content: daysLabel(settlement.seniority_days),
        },
        {
            label: t('settlements.salary'),
            content: money(settlement.monthly_salary),
        },
        {
            label: t('payslips.status'),
            content: (
                <Tag color={settlementStatusColor(settlement.status)}>
                    {settlementStatusLabel(settlement.status, t)}
                </Tag>
            ),
        },
    ];

    if (settlement.payment_method) {
        infoItems.push({
            label: t('payslips.method'),
            content: paymentMethodLabel(settlement.payment_method, t),
        });
        infoItems.push({
            label: t('payslips.paidAt'),
            content: settlement.paid_at
                ? formatDateTimeLabel(settlement.paid_at, language)
                : '—',
        });
    }

    const footer = (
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
                    icon={<PrinterOutlined />}
                    onClick={() => onPrint(settlement, 'boleta')}
                    data-testid="settlement-detail-print-boleta"
                >
                    {t('settlements.printBoleta')}
                </Button>
                {(settlement.reason === 'despido' || settlement.reason === 'mutuo_acuerdo') && (
                    <Button
                        icon={<PrinterOutlined />}
                        onClick={() => onPrint(settlement, 'letter')}
                        data-testid="settlement-detail-print-letter"
                    >
                        {t('settlements.printLetter')}
                    </Button>
                )}
            </Space>
            <Space wrap>
                {settlement.status === 'draft' && canManage && (
                    <>
                        <Button
                            icon={<EditOutlined />}
                            onClick={() => onEdit(settlement)}
                        >
                            {t('payroll.edit')}
                        </Button>
                        <Popconfirm
                            title={t('settlements.deleteConfirm')}
                            okText={t('settlements.delete')}
                            cancelText={t('payroll.cancel')}
                            onConfirm={() => onDelete(settlement)}
                        >
                            <Button danger icon={<DeleteOutlined />}>
                                {t('settlements.delete')}
                            </Button>
                        </Popconfirm>
                    </>
                )}
                {settlement.status === 'draft' && canApprove && (
                    <span data-testid="settlement-approve">
                        <Popconfirm
                            title={t('settlements.approveConfirmTitle')}
                            description={formatTranslation(t('settlements.approveConfirmDesc'), {
                                total: money(settlement.net),
                            })}
                            okText={t('settlements.approve')}
                            cancelText={t('payroll.cancel')}
                            onConfirm={() => onApprove(settlement)}
                            disabled={approving || manualSeverancePending}
                        >
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                loading={approving}
                                disabled={manualSeverancePending}
                            >
                                {t('settlements.approve')}
                            </Button>
                        </Popconfirm>
                    </span>
                )}
                {settlement.status === 'approved' && canPay && (
                    <Button
                        type="primary"
                        onClick={() => onPay(settlement)}
                        data-testid="settlement-pay"
                    >
                        {t('settlements.pay')}
                    </Button>
                )}
                <Button onClick={onClose}>{t('payroll.cancel')}</Button>
            </Space>
        </div>
    );

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('settlements.editTitle')}
            onCancel={onClose}
            footer={footer}
            width={760}
            destroyOnHidden
        >
            {settlement.status === 'approved' || settlement.status === 'paid' ? (
                <Checkbox
                    checked={settlement.signed}
                    disabled={!canPay || signing}
                    onChange={event => onSign(settlement, event.target.checked)}
                    style={{ marginBottom: 12 }}
                >
                    {settlement.signed
                        ? t('payroll.boleta.signed')
                        : t('payroll.boleta.unsigned')}
                </Checkbox>
            ) : null}
            {settlement.status === 'draft' && !canApprove && (
                <div style={{ marginBottom: 12 }}>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {t('settlements.approveOnlyOwner')}
                    </Text>
                </div>
            )}
            {settlement.status === 'draft' && manualSeverancePending && (
                <Alert
                    type="warning"
                    showIcon
                    message={t('settlements.manualSeverancePending')}
                    style={{ marginBottom: 12 }}
                />
            )}

            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                    gap: 12,
                    marginBottom: 16,
                }}
            >
                {infoItems.map(item => (
                    <div key={item.label}>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {item.label}
                        </Text>
                        <div style={{ fontSize: 13 }}>{item.content}</div>
                    </div>
                ))}
            </div>

            <div
                style={{
                    border: '1px solid #E5E7EB',
                    borderRadius: 12,
                    padding: 12,
                }}
            >
                <Title level={5} style={{ marginTop: 0 }}>
                    {t('settlements.breakdownTitle')}
                </Title>
                {rows.map(row => (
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
                    }}
                >
                    <Text strong>{t('settlements.breakdown.gross')}</Text>
                    <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {money(settlement.gross)}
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
                        −{money(settlement.meal)}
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
                        −{money(settlement.other_deductions)}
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
                        {money(settlement.net)}
                    </Text>
                </div>
            </div>

            {settlement.notes && (
                <div style={{ marginTop: 12 }}>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('settlements.notes')}
                    </Text>
                    <Text>{settlement.notes}</Text>
                </div>
            )}
        </Modal>
    );
};

const Settlements: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';

    const canManage = can('settlements.manage');
    const canApprove = can('settlements.approve');
    const canPay = can('settlements.pay');

    const [settlements, setSettlements] = useState<Settlement[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [salariesByEmployee, setSalariesByEmployee] = useState<Record<string, EmployeeSalary[]>>({});
    const [configs, setConfigs] = useState<PayrollConfig[]>([]);
    const [payrollPeriods, setPayrollPeriods] = useState<PayrollPeriod[]>([]);
    const [payrollLines, setPayrollLines] = useState<PayrollLine[]>([]);
    const [loading, setLoading] = useState(true);

    const [wizardOpen, setWizardOpen] = useState(false);
    const [editingSettlement, setEditingSettlement] = useState<Settlement | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [payTarget, setPayTarget] = useState<Settlement | null>(null);
    const [printTarget, setPrintTarget] = useState<{
        settlement: Settlement;
        mode: 'boleta' | 'letter';
    } | null>(null);

    const [approving, setApproving] = useState(false);
    const [paying, setPaying] = useState(false);
    const [signing, setSigning] = useState(false);
    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const [
                settlementRows,
                employeeRows,
                configRows,
                periodRows,
                lineRows,
            ] = await Promise.all([
                getSettlements(clientId),
                getEmployees(clientId),
                getPayrollConfigs(clientId),
                getPayrollPeriods(clientId),
                getPayrollLines(clientId),
            ]);
            const salaryPairs = await Promise.all(
                employeeRows.map(async employee => {
                    const rows = await getSalaries(employee.id);
                    return [employee.id, rows] as const;
                })
            );
            const salaryMap: Record<string, EmployeeSalary[]> = {};
            for (const [employeeId, rows] of salaryPairs) {
                salaryMap[employeeId] = rows;
            }
            if (requestId !== requestRef.current) return;
            setSettlements(settlementRows);
            setEmployees(employeeRows);
            setConfigs(configRows);
            setPayrollPeriods(periodRows);
            setPayrollLines(lineRows);
            setSalariesByEmployee(salaryMap);
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('settlements.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(() => {
        if (!printTarget) return;
        const timer = window.setTimeout(() => {
            window.print();
        }, 80);
        return () => window.clearTimeout(timer);
    }, [printTarget]);

    const employeesById = useMemo(() => {
        const map: Record<string, Employee> = {};
        employees.forEach(employee => {
            map[employee.id] = employee;
        });
        return map;
    }, [employees]);

    const detailSettlement = detailId
        ? settlements.find(item => item.id === detailId) ?? null
        : null;

    const employeeName = useCallback((employeeId: string): string => {
        const employee = employeesById[employeeId];
        return employee ? employeeDisplayName(employee) : employeeId;
    }, [employeesById]);

    const handleSaved = async (): Promise<void> => {
        await load({ silent: true });
    };

    const handleFinished = (saved: Settlement): void => {
        setWizardOpen(false);
        setEditingSettlement(null);
        setDetailId(saved.id);
        void load({ silent: true });
    };

    const handleEdit = (settlement: Settlement): void => {
        setDetailId(null);
        setEditingSettlement(settlement);
        setWizardOpen(true);
    };

    const handleDelete = async (settlement: Settlement): Promise<void> => {
        if (!canManage) return;
        try {
            await deleteSettlement(settlement.id);
            message.success(t('settlements.deleted'));
            setDetailId(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('settlements.saveFail')}${detail}`);
        }
    };

    const handleApprove = async (settlement: Settlement): Promise<void> => {
        if (!canApprove || approving) return;
        if (settlementManualSeveranceMissing(settlement)) {
            message.error(t('settlements.manualSeverancePending'));
            return;
        }
        setApproving(true);
        try {
            await approveSettlement(settlement.id);
            message.success(t('settlements.approved'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            message.error(approvalErrorMessage(error, t, 'settlements.approveFail'));
        } finally {
            setApproving(false);
        }
    };

    const handleRegisterPayment = async (method: ServicePaymentMethod): Promise<void> => {
        if (!payTarget || paying) return;
        setPaying(true);
        try {
            await registerSettlementPayment(payTarget.id, method);
            message.success(t('settlements.paid'));
            setPayTarget(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('settlements.payFail')}${detail}`);
        } finally {
            setPaying(false);
        }
    };

    const handleSign = async (settlement: Settlement, signed: boolean): Promise<void> => {
        if (!canPay || signing) return;
        setSigning(true);
        try {
            await setSettlementSigned(settlement.id, signed);
            message.success(t('settlements.signSaved'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('settlements.signFail')}${detail}`);
        } finally {
            setSigning(false);
        }
    };

    const openNew = (): void => {
        setEditingSettlement(null);
        setWizardOpen(true);
    };

    const handlePrint = (settlement: Settlement, mode: 'boleta' | 'letter'): void => {
        setPrintTarget({ settlement, mode });
    };

    const columns: ColumnsType<Settlement> = [
        {
            title: t('settlements.col.employee'),
            key: 'employee',
            width: 230,
            render: (_, row) => {
                const employee = employeesById[row.employee_id];
                return (
                    <div>
                        <Text strong>{employeeName(row.employee_id)}</Text>
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {employee?.position || '—'}
                            </Text>
                        </div>
                    </div>
                );
            },
        },
        {
            title: t('settlements.col.exitDate'),
            dataIndex: 'termination_date',
            key: 'termination_date',
            width: 130,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('settlements.col.reason'),
            dataIndex: 'reason',
            key: 'reason',
            width: 150,
            render: (value: Settlement['reason']) => settlementReasonLabel(value, t),
        },
        {
            title: t('settlements.col.responsibility'),
            dataIndex: 'with_responsibility',
            key: 'with_responsibility',
            width: 130,
            render: (value: boolean) => (
                <Tag color={value ? 'green' : 'default'}>
                    {value ? t('settlements.yes') : t('settlements.no')}
                </Tag>
            ),
        },
        {
            title: t('settlements.col.net'),
            dataIndex: 'net',
            key: 'net',
            width: 140,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('settlements.col.status'),
            dataIndex: 'status',
            key: 'status',
            width: 130,
            render: (value: Settlement['status']) => (
                <Tag color={settlementStatusColor(value)}>
                    {settlementStatusLabel(value, t)}
                </Tag>
            ),
        },
        {
            title: t('settlements.col.actions'),
            key: 'actions',
            fixed: 'right',
            width: 110,
            render: (_, row) => (
                <Button
                    size="small"
                    onClick={() => setDetailId(row.id)}
                    aria-label={`${t('settlements.view')} ${employeeName(row.employee_id)}`}
                >
                    {t('settlements.view')}
                </Button>
            ),
        },
    ];

    return (
        <div data-testid="settlements-page">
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
                        <SolutionOutlined style={{ marginRight: 8 }} />
                        {t('settlements.title')}
                    </Title>
                    <Text type="secondary">{t('settlements.subtitle')}</Text>
                </div>
                <Space wrap>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load({ silent: true })}
                        loading={loading}
                    >
                        {t('payslips.refresh')}
                    </Button>
                    {canManage && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={openNew}
                            data-testid="settlements-new"
                        >
                            {t('settlements.new')}
                        </Button>
                    )}
                </Space>
            </div>

            {loading ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    loading
                />
            ) : (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                >
                    <Table<Settlement>
                        rowKey="id"
                        size="small"
                        columns={columns}
                        dataSource={settlements}
                        pagination={{ pageSize: 20, hideOnSinglePage: true }}
                        scroll={{ x: 1000 }}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={
                                        <div>
                                            <Text strong style={{ display: 'block' }}>
                                                {t('settlements.noSettlements')}
                                            </Text>
                                            <Text type="secondary">
                                                {t('settlements.noSettlementsHint')}
                                            </Text>
                                        </div>
                                    }
                                />
                            ),
                        }}
                    />
                </Card>
            )}

            {wizardOpen && (
                <SettlementWizard
                    key={editingSettlement?.id ?? 'new'}
                    open
                    clientId={clientId}
                    employees={employees}
                    salariesByEmployee={salariesByEmployee}
                    configs={configs}
                    payrollPeriods={payrollPeriods}
                    payrollLines={payrollLines}
                    editing={editingSettlement}
                    currency={currency}
                    onCancel={() => {
                        setWizardOpen(false);
                        setEditingSettlement(null);
                    }}
                    onSaved={handleSaved}
                    onFinished={handleFinished}
                    onPrint={handlePrint}
                />
            )}

            {detailSettlement && (
                <SettlementDetailModal
                    open
                    settlement={detailSettlement}
                    employee={employeesById[detailSettlement.employee_id] ?? null}
                    currency={currency}
                    canManage={canManage}
                    canApprove={canApprove}
                    canPay={canPay}
                    approving={approving}
                    signing={signing}
                    onClose={() => setDetailId(null)}
                    onEdit={handleEdit}
                    onDelete={settlement => void handleDelete(settlement)}
                    onApprove={settlement => void handleApprove(settlement)}
                    onPay={settlement => setPayTarget(settlement)}
                    onSign={(settlement, signed) => void handleSign(settlement, signed)}
                    onPrint={handlePrint}
                />
            )}

            {payTarget && (
                <PaymentMethodModal
                    open
                    title={`${t('settlements.payTitle')} · ${employeeName(payTarget.employee_id)}`}
                    hint={t('payroll.payHint')}
                    confirmLabel={t('settlements.payConfirm')}
                    loading={paying}
                    onCancel={() => setPayTarget(null)}
                    onConfirm={method => void handleRegisterPayment(method)}
                />
            )}

            {createPortal(
                <div id="print-area">
                    {printTarget && (
                        <SettlementPrintView
                            mode={printTarget.mode}
                            clientName={activeClient?.name || ''}
                            currency={currency}
                            settlement={printTarget.settlement}
                            employee={employeesById[printTarget.settlement.employee_id] ?? null}
                        />
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

export default Settlements;
