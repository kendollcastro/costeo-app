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
    Select,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    CheckCircleOutlined,
    GiftOutlined,
    PrinterOutlined,
    ReloadOutlined,
    SyncOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    AguinaldoLine,
    AguinaldoLineDetail,
    AguinaldoRun,
    Employee,
    PayrollPeriod,
    ServicePaymentMethod,
} from '../types';
import { getEmployees } from '../services/personal';
import {
    approveAguinaldoRun,
    createAguinaldoRun,
    deleteAguinaldoLines,
    getAguinaldoLines,
    getAguinaldoRuns,
    getPayrollLines,
    getPayrollPeriods,
    registerAguinaldoLinePayment,
    saveAguinaldoLines,
    setAguinaldoLineSigned,
    type AguinaldoLineInput,
} from '../services/payroll';
import {
    aguinaldoWindow,
    calcularAguinaldoDetalle,
} from '../domain/planilla/aguinaldo';
import { formatQuincenaRange } from '../domain/planilla/periodo';
import {
    employeeDisplayName,
    formatDateLabel,
    formatDateTimeLabel,
    formatMoney,
} from '../utils/personal';
import { paymentMethodLabel } from '../utils/service';
import {
    aguinaldoStatusLabel,
    approvalErrorMessage,
    formatTranslation,
} from '../utils/planilla';
import { round2 } from '../utils/currency';
import PaymentMethodModal from '../components/planilla/PaymentMethodModal';
import AguinaldoPrintView from '../components/planilla/AguinaldoPrintView';

const { Title, Text } = Typography;

const aguinaldoStatusColor = (status: AguinaldoRun['status']): string => {
    if (status === 'paid') return 'green';
    if (status === 'approved') return 'blue';
    return 'default';
};

const Aguinaldo: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const canManage = can('aguinaldo.manage');
    const canApprove = can('aguinaldo.approve');
    const canPay = can('aguinaldo.pay');

    const [year, setYear] = useState<number>(() => new Date().getFullYear());
    const [run, setRun] = useState<AguinaldoRun | null>(null);
    const [lines, setLines] = useState<AguinaldoLine[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);
    const [approving, setApproving] = useState(false);
    const [paying, setPaying] = useState(false);
    const [signingId, setSigningId] = useState<string | null>(null);
    const [breakdownLine, setBreakdownLine] = useState<AguinaldoLine | null>(null);
    const [payLine, setPayLine] = useState<AguinaldoLine | null>(null);

    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);

    const windowRange = useMemo(() => aguinaldoWindow(year), [year]);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const [runs, employeeRows] = await Promise.all([
                getAguinaldoRuns(clientId),
                getEmployees(clientId),
            ]);
            const match = runs.find(row => row.year === year) ?? null;
            const lineRows = match ? await getAguinaldoLines(clientId, match.id) : [];
            if (requestId !== requestRef.current) return;
            setEmployees(employeeRows);
            setRun(match);
            setLines(lineRows);
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('aguinaldo.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, year, t]);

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

    const employeeName = useCallback((line: AguinaldoLine): string => {
        if (line.employee_name) return line.employee_name;
        const employee = employeesById[line.employee_id];
        return employee ? employeeDisplayName(employee) : line.employee_id;
    }, [employeesById]);

    const totalAmount = useMemo(
        () => round2(lines.reduce((sum, line) => sum + line.amount, 0)),
        [lines]
    );
    const totalGross = useMemo(
        () => round2(lines.reduce((sum, line) => sum + line.gross_total, 0)),
        [lines]
    );

    const handleGenerate = async (): Promise<void> => {
        if (!clientId || generating || !canManage) return;
        if (run && run.status !== 'draft') return;
        setGenerating(true);
        try {
            const [employeeRows, periods, allLines] = await Promise.all([
                getEmployees(clientId),
                getPayrollPeriods(clientId),
                getPayrollLines(clientId),
            ]);
            const group = aguinaldoWindow(year);
            const periodById = new Map<string, PayrollPeriod>();
            periods.forEach(period => periodById.set(period.id, period));

            const linesByEmployee = new Map<string, Array<{
                gross: number;
                period_start: string;
                period_end: string;
            }>>();
            for (const line of allLines) {
                const period = periodById.get(line.period_id);
                if (!period) continue;
                if (period.end_date < group.start || period.end_date > group.end) continue;
                const list = linesByEmployee.get(line.employee_id) ?? [];
                list.push({
                    gross: line.gross,
                    period_start: period.start_date,
                    period_end: period.end_date,
                });
                linesByEmployee.set(line.employee_id, list);
            }

            const employeeById = new Map<string, Employee>();
            employeeRows.forEach(employee => employeeById.set(employee.id, employee));

            const drafts: AguinaldoLineInput[] = [];
            for (const [employeeId, periodLines] of linesByEmployee.entries()) {
                const employee = employeeById.get(employeeId);
                if (!employee || employee.pay_type === 'professional') continue;
                periodLines.sort((a, b) => a.period_start.localeCompare(b.period_start));
                const result = calcularAguinaldoDetalle(
                    { pay_type: employee.pay_type },
                    periodLines,
                    year
                );
                const detail: AguinaldoLineDetail[] = result.lineas.map(item => ({
                    period_start: item.period_start,
                    period_end: item.period_end,
                    gross: item.gross,
                    period_label: item.period_start && item.period_end
                        ? formatQuincenaRange(
                            { start: item.period_start, end: item.period_end },
                            locale
                        )
                        : undefined,
                }));
                drafts.push({
                    employee_id: employee.id,
                    gross_total: result.bruto,
                    amount: result.aguinaldo,
                    detail,
                    employee_name: employeeDisplayName(employee),
                });
            }

            let targetRun = run;
            if (!targetRun) {
                targetRun = await createAguinaldoRun(clientId, year);
            }
            await deleteAguinaldoLines(clientId, targetRun.id);
            if (drafts.length > 0) {
                await saveAguinaldoLines(clientId, targetRun.id, drafts);
            }
            message.success(t('aguinaldo.generated'));
            setRun(targetRun);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('aguinaldo.generateFail')}${detail}`);
        } finally {
            setGenerating(false);
        }
    };

    const handleApprove = async (): Promise<void> => {
        if (!run || approving || !canApprove || run.status !== 'draft' || lines.length === 0) return;
        setApproving(true);
        try {
            await approveAguinaldoRun(run.id);
            message.success(t('aguinaldo.approved'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            message.error(approvalErrorMessage(error, t, 'aguinaldo.approveFail'));
        } finally {
            setApproving(false);
        }
    };

    const handleRegisterPayment = async (method: ServicePaymentMethod): Promise<void> => {
        if (!payLine || paying) return;
        setPaying(true);
        try {
            await registerAguinaldoLinePayment(payLine.id, method);
            message.success(t('aguinaldo.paid'));
            setPayLine(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('aguinaldo.payFail')}${detail}`);
        } finally {
            setPaying(false);
        }
    };

    const handleSign = async (line: AguinaldoLine, signed: boolean): Promise<void> => {
        if (!canPay || signingId) return;
        setSigningId(line.id);
        try {
            const updated = await setAguinaldoLineSigned(line.id, signed);
            setLines(prev => prev.map(item => (item.id === updated.id ? updated : item)));
            message.success(t('aguinaldo.signSaved'));
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('aguinaldo.signFail')}${detail}`);
        } finally {
            setSigningId(null);
        }
    };

    const locked = run ? run.status === 'approved' || run.status === 'paid' : false;
    const showApprove = canApprove && run && run.status === 'draft' && lines.length > 0;
    const showGenerate = canManage && (!run || run.status === 'draft');

    const columns: ColumnsType<AguinaldoLine> = [
        {
            title: t('aguinaldo.col.employee'),
            key: 'employee',
            width: 230,
            fixed: 'left',
            render: (_, line) => {
                const employee = employeesById[line.employee_id];
                return (
                    <div>
                        <Text strong>{employeeName(line)}</Text>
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
            title: t('aguinaldo.col.gross'),
            dataIndex: 'gross_total',
            key: 'gross_total',
            width: 150,
            align: 'right',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('aguinaldo.col.amount'),
            dataIndex: 'amount',
            key: 'amount',
            width: 150,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('aguinaldo.col.breakdown'),
            key: 'breakdown',
            width: 130,
            render: (_, line) => (
                <Button size="small" onClick={() => setBreakdownLine(line)}>
                    {t('aguinaldo.viewBreakdown')}
                </Button>
            ),
        },
        {
            title: t('aguinaldo.col.method'),
            key: 'method',
            width: 160,
            render: (_, line) => {
                if (!line.payment_method) return <Tag>{t('payroll.pending')}</Tag>;
                return (
                    <div>
                        <Tag color="green">{t('payroll.paid')}</Tag>
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {paymentMethodLabel(line.payment_method, t)}
                            </Text>
                        </div>
                    </div>
                );
            },
        },
        {
            title: t('aguinaldo.col.paidAt'),
            key: 'paidAt',
            width: 140,
            render: (_, line) => (
                line.paid_at ? formatDateTimeLabel(line.paid_at, language) : '—'
            ),
        },
        {
            title: t('aguinaldo.col.signature'),
            key: 'signature',
            width: 170,
            render: (_, line) => (
                <Checkbox
                    checked={line.signed}
                    disabled={
                        !canPay
                        || signingId === line.id
                        || !(run?.status === 'approved' || run?.status === 'paid')
                    }
                    onChange={event => void handleSign(line, event.target.checked)}
                    aria-label={`${t('aguinaldo.sign')} ${employeeName(line)}`}
                >
                    {line.signed ? t('payroll.boleta.signed') : t('payroll.boleta.unsigned')}
                </Checkbox>
            ),
        },
        {
            title: t('aguinaldo.col.actions'),
            key: 'actions',
            width: 160,
            fixed: 'right',
            render: (_, line) => {
                if (line.payment_method) return null;
                if (canPay && run?.status === 'approved') {
                    return (
                        <Button
                            size="small"
                            type="primary"
                            onClick={() => setPayLine(line)}
                        >
                            {t('aguinaldo.pay')}
                        </Button>
                    );
                }
                return null;
            },
        },
    ];

    const yearOptions = [0, 1, 2, 3]
        .map(offset => new Date().getFullYear() - 2 + offset)
        .map(value => ({ value, label: String(value) }));

    const breakdownRows = (breakdownLine?.detail ?? []).map((item, index) => ({
        ...item,
        key: `${breakdownLine?.id ?? 'line'}-${index}`,
    }));

    return (
        <div data-testid="aguinaldo-page">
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
                        <GiftOutlined style={{ marginRight: 8 }} />
                        {t('aguinaldo.title')}
                    </Title>
                    <Text type="secondary">{t('aguinaldo.subtitle')}</Text>
                </div>
                <Space wrap>
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('aguinaldo.year')}
                        </Text>
                        <Select<number>
                            value={year}
                            onChange={setYear}
                            options={yearOptions}
                            style={{ width: 110 }}
                            aria-label={t('aguinaldo.year')}
                        />
                    </div>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load({ silent: true })}
                        loading={loading}
                        style={{ marginTop: 18 }}
                    >
                        {t('payslips.refresh')}
                    </Button>
                    {showGenerate && (
                        <span data-testid="aguinaldo-generate" style={{ marginTop: 18 }}>
                            <Popconfirm
                                title={t('aguinaldo.generateConfirmTitle')}
                                description={formatTranslation(t('aguinaldo.generateConfirmDesc'), {
                                    start: formatDateLabel(windowRange.start, language),
                                    end: formatDateLabel(windowRange.end, language),
                                })}
                                okText={run ? t('aguinaldo.regenerate') : t('aguinaldo.generate')}
                                cancelText={t('payroll.cancel')}
                                onConfirm={() => void handleGenerate()}
                                disabled={generating}
                            >
                                <Button
                                    type="primary"
                                    icon={run ? <SyncOutlined /> : <GiftOutlined />}
                                    loading={generating}
                                >
                                    {run ? t('aguinaldo.regenerate') : t('aguinaldo.generate')}
                                </Button>
                            </Popconfirm>
                        </span>
                    )}
                    {run && lines.length > 0 && (
                        <Button
                            icon={<PrinterOutlined />}
                            onClick={() => window.print()}
                            style={{ marginTop: 18 }}
                            data-testid="aguinaldo-print"
                        >
                            {t('aguinaldo.print')}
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
                styles={{ body: { padding: 16 } }}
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
                    <div>
                        <Text strong style={{ display: 'block' }}>
                            {t('aguinaldo.window')}:{' '}
                            {formatTranslation(t('aguinaldo.windowValue'), {
                                start: formatDateLabel(windowRange.start, language),
                                end: formatDateLabel(windowRange.end, language),
                            })}
                        </Text>
                        {run && (
                            <div style={{ marginTop: 4 }}>
                                <Tag color={aguinaldoStatusColor(run.status)}>
                                    {aguinaldoStatusLabel(run.status, t)}
                                </Tag>
                            </div>
                        )}
                    </div>
                    <Space wrap>
                        {showApprove && (
                            <span data-testid="aguinaldo-approve">
                                <Popconfirm
                                    title={t('aguinaldo.approveConfirmTitle')}
                                    description={formatTranslation(t('aguinaldo.approveConfirmDesc'), {
                                        total: formatMoney(totalAmount, currency, language),
                                        count: lines.length,
                                    })}
                                    okText={t('aguinaldo.approve')}
                                    cancelText={t('payroll.cancel')}
                                    onConfirm={() => void handleApprove()}
                                    disabled={approving}
                                >
                                    <Button
                                        type="primary"
                                        icon={<CheckCircleOutlined />}
                                        loading={approving}
                                    >
                                        {t('aguinaldo.approve')}
                                    </Button>
                                </Popconfirm>
                            </span>
                        )}
                        {!canApprove && run && run.status === 'draft' && (
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {t('aguinaldo.approveOnlyOwner')}
                            </Text>
                        )}
                    </Space>
                </div>
                {locked && (
                    <Alert
                        type="info"
                        showIcon
                        message={t('aguinaldo.lockedHint')}
                        style={{ marginTop: 12 }}
                    />
                )}
            </Card>

            {loading ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    loading
                />
            ) : !run ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                >
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={
                            <div>
                                <Text strong style={{ display: 'block' }}>
                                    {t('aguinaldo.noRun')}
                                </Text>
                                <Text type="secondary">{t('aguinaldo.noRunHint')}</Text>
                            </div>
                        }
                    />
                </Card>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    >
                        <Table<AguinaldoLine>
                            rowKey="id"
                            size="small"
                            bordered
                            loading={loading}
                            columns={columns}
                            dataSource={lines}
                            pagination={false}
                            scroll={{ x: 1250 }}
                            locale={{
                                emptyText: (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description={t('aguinaldo.noRunHint')}
                                    />
                                ),
                            }}
                        />
                    </Card>

                    {run && (
                        <Card
                            variant="borderless"
                            style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                        >
                            <div
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                                    gap: 12,
                                }}
                            >
                                {[
                                    { label: t('aguinaldo.totalGross'), value: totalGross },
                                    { label: t('aguinaldo.total'), value: totalAmount, strong: true },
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
                                            data-testid={`aguinaldo-total-${item.label}`}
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
                                <div
                                    style={{
                                        border: '1px solid #F3F4F6',
                                        borderRadius: 12,
                                        padding: 12,
                                    }}
                                >
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('aguinaldo.employeeCount')}
                                    </Text>
                                    <div style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
                                        {lines.length}
                                    </div>
                                </div>
                            </div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 10 }}>
                                {t('aguinaldo.printHint')}
                            </Text>
                        </Card>
                    )}
                </div>
            )}

            <Modal
                maskClosable={false}
                open={Boolean(breakdownLine)}
                title={`${t('aguinaldo.breakdownTitle')}${breakdownLine ? ` · ${employeeName(breakdownLine)}` : ''}`}
                onCancel={() => setBreakdownLine(null)}
                footer={null}
                width={640}
                destroyOnHidden
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    {t('aguinaldo.breakdownHint')}
                </Text>
                <Table<AguinaldoLineDetail & { key: string }>
                    rowKey="key"
                    size="small"
                    pagination={false}
                    dataSource={breakdownRows}
                    locale={{ emptyText: '—' }}
                    columns={[
                        {
                            title: t('aguinaldo.breakdown.period'),
                            key: 'period',
                            render: (_, row) => (
                                row.period_label
                                || (row.period_start && row.period_end
                                    ? `${formatDateLabel(row.period_start, language)} – ${formatDateLabel(row.period_end, language)}`
                                    : '—')
                            ),
                        },
                        {
                            title: t('aguinaldo.breakdown.gross'),
                            dataIndex: 'gross',
                            key: 'gross',
                            align: 'right',
                            render: (value: number) => formatMoney(value, currency, language),
                        },
                    ]}
                    summary={() => breakdownLine ? (
                        <>
                            <Table.Summary.Row>
                                <Table.Summary.Cell index={0}>
                                    <Text strong>{t('aguinaldo.col.gross')}</Text>
                                </Table.Summary.Cell>
                                <Table.Summary.Cell index={1} align="right">
                                    <Text strong>{formatMoney(breakdownLine.gross_total, currency, language)}</Text>
                                </Table.Summary.Cell>
                            </Table.Summary.Row>
                            <Table.Summary.Row>
                                <Table.Summary.Cell index={0}>
                                    <Text strong>{t('aguinaldo.col.amount')}</Text>
                                </Table.Summary.Cell>
                                <Table.Summary.Cell index={1} align="right">
                                    <Text strong>{formatMoney(breakdownLine.amount, currency, language)}</Text>
                                </Table.Summary.Cell>
                            </Table.Summary.Row>
                        </>
                    ) : null}
                />
            </Modal>

            {payLine && (
                <PaymentMethodModal
                    open
                    title={`${t('aguinaldo.payTitle')} · ${employeeName(payLine)}`}
                    hint={t('payroll.payHint')}
                    confirmLabel={t('aguinaldo.payConfirm')}
                    loading={paying}
                    onCancel={() => setPayLine(null)}
                    onConfirm={method => void handleRegisterPayment(method)}
                />
            )}

            {run && lines.length > 0 && createPortal(
                <div id="print-area">
                    <AguinaldoPrintView
                        clientName={activeClient?.name || ''}
                        currency={currency}
                        year={run.year}
                        startDate={run.start_date}
                        endDate={run.end_date}
                        status={run.status}
                        lines={lines}
                        employeesById={employeesById}
                        includeSummary
                    />
                </div>,
                document.body
            )}
        </div>
    );
};

export default Aguinaldo;
