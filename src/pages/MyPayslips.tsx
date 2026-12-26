import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Button,
    Card,
    Empty,
    Space,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    FileTextOutlined,
    PrinterOutlined,
    ReloadOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    AguinaldoLine,
    AguinaldoRun,
    Employee,
    PayrollConfig,
    PayrollLine,
    PayrollPeriod,
    Settlement,
} from '../types';
import { getMyEmployee } from '../services/personal';
import {
    getAguinaldoLines,
    getAguinaldoRuns,
    getPayrollConfigs,
    getPayrollLines,
    getPayrollPeriods,
    getSettlements,
} from '../services/payroll';
import { formatQuincenaRange } from '../domain/planilla/periodo';
import { resolvePayrollConfigAt } from '../domain/planilla/config';
import {
    formatDateLabel,
    formatDateTimeLabel,
    formatMoney,
} from '../utils/personal';
import {
    aguinaldoStatusLabel,
    payrollStatusColor,
    payrollStatusLabel,
    settlementReasonLabel,
    settlementStatusColor,
    settlementStatusLabel,
} from '../utils/planilla';
import { paymentMethodLabel } from '../utils/service';
import { round2 } from '../utils/currency';
import PayrollPrintView from '../components/planilla/PayrollPrintView';
import AguinaldoPrintView from '../components/planilla/AguinaldoPrintView';
import SettlementPrintView from '../components/planilla/SettlementPrintView';

const { Title, Text } = Typography;

type PayslipTab = 'payroll' | 'aguinaldo' | 'settlements';

interface PayrollRow {
    line: PayrollLine;
    period: PayrollPeriod;
}

interface AguinaldoRow {
    line: AguinaldoLine;
    run: AguinaldoRun;
}

type PrintTarget =
    | {
        type: 'payroll';
        items: Array<{ period: PayrollPeriod; lines: PayrollLine[] }>;
    }
    | {
        type: 'aguinaldo';
        items: Array<{ run: AguinaldoRun; lines: AguinaldoLine[] }>;
    }
    | {
        type: 'settlement';
        items: Settlement[];
    };

const aguinaldoStatusColor = (status: AguinaldoRun['status']): string => {
    if (status === 'paid') return 'green';
    if (status === 'approved') return 'blue';
    return 'default';
};

const MyPayslips: React.FC = () => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { t, language } = useLanguage();
    const { can } = useCan();

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id;
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const canViewConfigs = can('payroll.view');

    const [employee, setEmployee] = useState<Employee | null>(null);
    const [configs, setConfigs] = useState<PayrollConfig[]>([]);
    const [payrollRows, setPayrollRows] = useState<PayrollRow[]>([]);
    const [aguinaldoRows, setAguinaldoRows] = useState<AguinaldoRow[]>([]);
    const [settlementRows, setSettlementRows] = useState<Settlement[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<PayslipTab>('payroll');
    const [printTarget, setPrintTarget] = useState<PrintTarget | null>(null);
    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId || !userId) {
            setEmployee(null);
            setPayrollRows([]);
            setAguinaldoRows([]);
            setSettlementRows([]);
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const emp = await getMyEmployee(clientId, userId);
            if (requestId !== requestRef.current) return;
            if (!emp) {
                setEmployee(null);
                setConfigs([]);
                setPayrollRows([]);
                setAguinaldoRows([]);
                setSettlementRows([]);
                loadedOnceRef.current = true;
                return;
            }
            const [
                periodRows,
                lineRows,
                aguinaldoRunRows,
                aguinaldoLineRows,
                settlementData,
                configRows,
            ] = await Promise.all([
                getPayrollPeriods(clientId),
                getPayrollLines(clientId),
                getAguinaldoRuns(clientId),
                getAguinaldoLines(clientId),
                getSettlements(clientId),
                canViewConfigs ? getPayrollConfigs(clientId).catch(() => []) : Promise.resolve([]),
            ]);

            const periodById = new Map<string, PayrollPeriod>();
            periodRows.forEach(period => periodById.set(period.id, period));
            const nextPayrollRows: PayrollRow[] = [];
            for (const line of lineRows) {
                if (line.employee_id !== emp.id) continue;
                const period = periodById.get(line.period_id);
                if (!period) continue;
                if (period.status !== 'approved' && period.status !== 'paid') continue;
                nextPayrollRows.push({ line, period });
            }
            nextPayrollRows.sort((a, b) => b.period.start_date.localeCompare(a.period.start_date));

            const runById = new Map<string, AguinaldoRun>();
            aguinaldoRunRows.forEach(run => runById.set(run.id, run));
            const nextAguinaldoRows: AguinaldoRow[] = [];
            for (const line of aguinaldoLineRows) {
                if (line.employee_id !== emp.id) continue;
                const run = runById.get(line.run_id);
                if (!run) continue;
                if (run.status !== 'approved' && run.status !== 'paid') continue;
                nextAguinaldoRows.push({ line, run });
            }
            nextAguinaldoRows.sort((a, b) => b.run.year - a.run.year);

            const nextSettlementRows = settlementData
                .filter(settlement =>
                    settlement.employee_id === emp.id
                    && (settlement.status === 'approved' || settlement.status === 'paid')
                )
                .sort((a, b) => b.termination_date.localeCompare(a.termination_date));

            if (requestId !== requestRef.current) return;
            setEmployee(emp);
            setConfigs(configRows);
            setPayrollRows(nextPayrollRows);
            setAguinaldoRows(nextAguinaldoRows);
            setSettlementRows(nextSettlementRows);
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('payslips.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, userId, t, canViewConfigs]);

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

    const totalPaid = useMemo(
        () => round2(
            payrollRows.reduce(
                (sum, row) => sum + (row.line.paid_at ? row.line.net : 0),
                0
            )
            + aguinaldoRows.reduce(
                (sum, row) => sum + (row.line.paid_at ? row.line.amount : 0),
                0
            )
            + settlementRows.reduce(
                (sum, settlement) => sum + (settlement.paid_at ? settlement.net : 0),
                0
            )
        ),
        [payrollRows, aguinaldoRows, settlementRows]
    );

    const employeesById = useMemo<Record<string, Employee>>(
        () => (employee ? { [employee.id]: employee } : {}),
        [employee]
    );

    const money = (value: number): string => formatMoney(value, currency, language);

    const payrollColumns: ColumnsType<PayrollRow> = [
        {
            title: t('payslips.period'),
            key: 'period',
            width: 240,
            render: (_, row) => (
                <div>
                    <Text strong>
                        {formatQuincenaRange(
                            { start: row.period.start_date, end: row.period.end_date },
                            locale
                        )}
                    </Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {formatDateLabel(row.period.pay_date, language)}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('payslips.amount'),
            key: 'amount',
            width: 140,
            align: 'right',
            render: (_, row) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {money(row.line.net)}
                </Text>
            ),
        },
        {
            title: t('payslips.method'),
            key: 'method',
            width: 150,
            render: (_, row) => (
                row.line.payment_method
                    ? paymentMethodLabel(row.line.payment_method, t)
                    : '—'
            ),
        },
        {
            title: t('payslips.paidAt'),
            key: 'paidAt',
            width: 170,
            render: (_, row) => (
                row.line.paid_at
                    ? formatDateTimeLabel(row.line.paid_at, language)
                    : '—'
            ),
        },
        {
            title: t('payslips.status'),
            key: 'status',
            width: 160,
            render: (_, row) => (
                <Space direction="vertical" size={4}>
                    <Tag color={payrollStatusColor(row.period.status)}>
                        {payrollStatusLabel(row.period.status, t)}
                    </Tag>
                    <Tag color={row.line.signed ? 'green' : 'default'}>
                        {row.line.signed
                            ? t('payslips.signed')
                            : t('payslips.unsigned')}
                    </Tag>
                </Space>
            ),
        },
        {
            title: '',
            key: 'print',
            width: 110,
            render: (_, row) => (
                <Button
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => setPrintTarget({
                        type: 'payroll',
                        items: [{ period: row.period, lines: [row.line] }],
                    })}
                    aria-label={`${t('payslips.print')} ${formatQuincenaRange(
                        { start: row.period.start_date, end: row.period.end_date },
                        locale
                    )}`}
                >
                    {t('payslips.print')}
                </Button>
            ),
        },
    ];

    const aguinaldoColumns: ColumnsType<AguinaldoRow> = [
        {
            title: t('payslips.period'),
            key: 'period',
            width: 240,
            render: (_, row) => (
                <div>
                    <Text strong>{`${t('aguinaldo.title')} ${row.run.year}`}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {formatDateLabel(row.run.start_date, language)} –{' '}
                            {formatDateLabel(row.run.end_date, language)}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('payslips.amount'),
            key: 'amount',
            width: 140,
            align: 'right',
            render: (_, row) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {money(row.line.amount)}
                </Text>
            ),
        },
        {
            title: t('payslips.method'),
            key: 'method',
            width: 150,
            render: (_, row) => (
                row.line.payment_method
                    ? paymentMethodLabel(row.line.payment_method, t)
                    : '—'
            ),
        },
        {
            title: t('payslips.paidAt'),
            key: 'paidAt',
            width: 170,
            render: (_, row) => (
                row.line.paid_at
                    ? formatDateTimeLabel(row.line.paid_at, language)
                    : '—'
            ),
        },
        {
            title: t('payslips.status'),
            key: 'status',
            width: 160,
            render: (_, row) => (
                <Space direction="vertical" size={4}>
                    <Tag color={aguinaldoStatusColor(row.run.status)}>
                        {aguinaldoStatusLabel(row.run.status, t)}
                    </Tag>
                    <Tag color={row.line.signed ? 'green' : 'default'}>
                        {row.line.signed
                            ? t('payslips.signed')
                            : t('payslips.unsigned')}
                    </Tag>
                </Space>
            ),
        },
        {
            title: '',
            key: 'print',
            width: 110,
            render: (_, row) => (
                <Button
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => setPrintTarget({
                        type: 'aguinaldo',
                        items: [{ run: row.run, lines: [row.line] }],
                    })}
                    aria-label={`${t('payslips.print')} ${t('aguinaldo.title')} ${row.run.year}`}
                >
                    {t('payslips.print')}
                </Button>
            ),
        },
    ];

    const settlementColumns: ColumnsType<Settlement> = [
        {
            title: t('payslips.period'),
            key: 'period',
            width: 240,
            render: (_, row) => (
                <div>
                    <Text strong>{formatDateLabel(row.termination_date, language)}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {settlementReasonLabel(row.reason, t)}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('payslips.amount'),
            dataIndex: 'net',
            key: 'net',
            width: 140,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {money(value)}
                </Text>
            ),
        },
        {
            title: t('payslips.method'),
            key: 'method',
            width: 150,
            render: (_, row) => (
                row.payment_method ? paymentMethodLabel(row.payment_method, t) : '—'
            ),
        },
        {
            title: t('payslips.paidAt'),
            key: 'paidAt',
            width: 170,
            render: (_, row) => (
                row.paid_at
                    ? formatDateTimeLabel(row.paid_at, language)
                    : '—'
            ),
        },
        {
            title: t('payslips.status'),
            key: 'status',
            width: 160,
            render: (_, row) => (
                <Space direction="vertical" size={4}>
                    <Tag color={settlementStatusColor(row.status)}>
                        {settlementStatusLabel(row.status, t)}
                    </Tag>
                    <Tag color={row.signed ? 'green' : 'default'}>
                        {row.signed
                            ? t('payslips.signed')
                            : t('payslips.unsigned')}
                    </Tag>
                </Space>
            ),
        },
        {
            title: '',
            key: 'print',
            width: 110,
            render: (_, row) => (
                <Button
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => setPrintTarget({
                        type: 'settlement',
                        items: [row],
                    })}
                    aria-label={`${t('payslips.print')} ${formatDateLabel(row.termination_date, language)}`}
                >
                    {t('payslips.print')}
                </Button>
            ),
        },
    ];

    const activeRowCount = activeTab === 'payroll'
        ? payrollRows.length
        : activeTab === 'aguinaldo'
            ? aguinaldoRows.length
            : settlementRows.length;

    const handlePrintAll = (): void => {
        if (activeTab === 'payroll' && payrollRows.length > 0) {
            setPrintTarget({
                type: 'payroll',
                items: payrollRows.map(row => ({
                    period: row.period,
                    lines: [row.line],
                })),
            });
            return;
        }
        if (activeTab === 'aguinaldo' && aguinaldoRows.length > 0) {
            setPrintTarget({
                type: 'aguinaldo',
                items: aguinaldoRows.map(row => ({
                    run: row.run,
                    lines: [row.line],
                })),
            });
            return;
        }
        if (activeTab === 'settlements' && settlementRows.length > 0) {
            setPrintTarget({
                type: 'settlement',
                items: settlementRows,
            });
        }
    };

    const emptyTable = (description: string) => (
        <div style={{ padding: 24 }}>
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<Text strong>{description}</Text>}
            />
        </div>
    );

    return (
        <div data-testid="payslips-page" style={{ maxWidth: 1080, margin: '0 auto' }}>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                }}
            >
                <div>
                    <Title level={2} style={{ margin: 0 }}>
                        <FileTextOutlined style={{ marginRight: 8 }} />
                        {t('payslips.title')}
                    </Title>
                    <Text type="secondary">
                        {employee
                            ? `${employee.display_name?.trim() || employee.full_name} · ${t('payslips.subtitle')}`
                            : t('payslips.subtitle')}
                    </Text>
                </div>
                <Space wrap>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load({ silent: true })}
                        loading={loading}
                    >
                        {t('payslips.refresh')}
                    </Button>
                    {employee && (
                        <Button
                            icon={<PrinterOutlined />}
                            disabled={activeRowCount === 0}
                            onClick={handlePrintAll}
                        >
                            {t('payslips.printAll')}
                        </Button>
                    )}
                </Space>
            </div>

            <div style={{ marginTop: 16 }}>
                {loading && !employee ? (
                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                        loading
                    />
                ) : !employee ? (
                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    >
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={t('payslips.noEmployee')}
                        />
                    </Card>
                ) : (
                    <>
                        <Card
                            variant="borderless"
                            style={{
                                borderRadius: 16,
                                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                                marginBottom: 16,
                            }}
                            styles={{ body: { padding: 16 } }}
                        >
                            <Text type="secondary">{t('payslips.totalPaid')}</Text>
                            <div
                                data-testid="payslips-total"
                                style={{
                                    fontSize: 28,
                                    fontWeight: 700,
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {money(totalPaid)}
                            </div>
                        </Card>

                        <Card
                            variant="borderless"
                            style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                        >
                            <Tabs
                                activeKey={activeTab}
                                onChange={key => setActiveTab(key as PayslipTab)}
                                items={[
                                    {
                                        key: 'payroll',
                                        label: t('payslips.tab.payroll'),
                                        children: (
                                            <Table<PayrollRow>
                                                rowKey={row => row.line.id}
                                                size="small"
                                                loading={loading}
                                                columns={payrollColumns}
                                                dataSource={payrollRows}
                                                pagination={false}
                                                scroll={{ x: 950 }}
                                                locale={{
                                                    emptyText: emptyTable(t('payslips.empty')),
                                                }}
                                            />
                                        ),
                                    },
                                    {
                                        key: 'aguinaldo',
                                        label: t('payslips.tab.aguinaldo'),
                                        children: (
                                            <Table<AguinaldoRow>
                                                rowKey={row => row.line.id}
                                                size="small"
                                                loading={loading}
                                                columns={aguinaldoColumns}
                                                dataSource={aguinaldoRows}
                                                pagination={false}
                                                scroll={{ x: 950 }}
                                                locale={{
                                                    emptyText: emptyTable(t('payslips.empty')),
                                                }}
                                            />
                                        ),
                                    },
                                    {
                                        key: 'settlements',
                                        label: t('payslips.tab.settlements'),
                                        children: (
                                            <Table<Settlement>
                                                rowKey="id"
                                                size="small"
                                                loading={loading}
                                                columns={settlementColumns}
                                                dataSource={settlementRows}
                                                pagination={false}
                                                scroll={{ x: 950 }}
                                                locale={{
                                                    emptyText: emptyTable(t('payslips.empty')),
                                                }}
                                            />
                                        ),
                                    },
                                ]}
                            />
                        </Card>
                    </>
                )}
            </div>

            {printTarget && createPortal(
                <div id="print-area" data-testid="payslips-print">
                    {printTarget.type === 'payroll' && printTarget.items.map(item => (
                        <PayrollPrintView
                            key={item.period.id}
                            clientName={activeClient?.name || ''}
                            currency={currency}
                            period={item.period}
                            lines={item.lines}
                            employeesById={employeesById}
                            config={resolvePayrollConfigAt(configs, item.period.start_date)}
                            boletasOnly
                        />
                    ))}
                    {printTarget.type === 'aguinaldo' && printTarget.items.map(item => (
                        <AguinaldoPrintView
                            key={item.run.id}
                            clientName={activeClient?.name || ''}
                            currency={currency}
                            year={item.run.year}
                            startDate={item.run.start_date}
                            endDate={item.run.end_date}
                            status={item.run.status}
                            lines={item.lines}
                            employeesById={employeesById}
                            includeSummary={false}
                        />
                    ))}
                    {printTarget.type === 'settlement' && printTarget.items.map(settlement => (
                        <SettlementPrintView
                            key={settlement.id}
                            mode="boleta"
                            clientName={activeClient?.name || ''}
                            currency={currency}
                            settlement={settlement}
                            employee={employee}
                        />
                    ))}
                </div>,
                document.body
            )}
        </div>
    );
};

export default MyPayslips;
