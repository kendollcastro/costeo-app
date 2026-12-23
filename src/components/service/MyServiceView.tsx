import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Button,
    Card,
    Empty,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    PercentageOutlined,
    PrinterOutlined,
    ReloadOutlined,
} from '@ant-design/icons';
import { useClient } from '../../contexts/ClientContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { getMyEmployee } from '../../services/personal';
import { getServicePayouts, getServicePeriodsByIds } from '../../services/service';
import type { Employee, ServicePayout, ServicePeriod } from '../../types';
import {
    employeeDisplayName,
    formatDateLabel,
    formatDateTimeLabel,
    formatMoney,
} from '../../utils/personal';
import { paymentMethodLabel, periodStatusLabel } from '../../utils/service';
import { round2 } from '../../utils/currency';
import {
    formatServicePeriodRange,
    paymentDayForPeriod,
} from '../../domain/servicio/period';
import ServiceBoletasPrintView from './ServiceBoletasPrintView';

const { Title, Text } = Typography;

interface OwnPayoutRow {
    payout: ServicePayout;
    period: ServicePeriod;
}

const MyServiceView: React.FC = () => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { t, language } = useLanguage();

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id;
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const [employee, setEmployee] = useState<Employee | null>(null);
    const [payouts, setPayouts] = useState<ServicePayout[]>([]);
    const [periods, setPeriods] = useState<Record<string, ServicePeriod>>({});
    const [loading, setLoading] = useState(true);
    const [printTarget, setPrintTarget] = useState<{
        payout: ServicePayout;
        period: ServicePeriod;
    } | null>(null);

    const load = useCallback(async () => {
        if (!clientId || !userId) {
            setEmployee(null);
            setPayouts([]);
            setPeriods({});
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const [emp, allPayouts] = await Promise.all([
                getMyEmployee(clientId, userId),
                getServicePayouts(clientId),
            ]);
            const ownPayouts = emp
                ? allPayouts.filter(payout => payout.employee_id === emp.id)
                : [];
            const periodIds = Array.from(new Set(ownPayouts.map(payout => payout.period_id)));
            const periodRows = periodIds.length > 0
                ? await getServicePeriodsByIds(periodIds)
                : [];
            const periodMap: Record<string, ServicePeriod> = {};
            periodRows.forEach(period => {
                periodMap[period.id] = period;
            });
            setEmployee(emp);
            setPayouts(ownPayouts);
            setPeriods(periodMap);
        } catch (error) {
            console.error(error);
            message.error(t('service.my.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, userId, t]);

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

    const rows = useMemo<OwnPayoutRow[]>(() => {
        return payouts
            .map(payout => ({ payout, period: periods[payout.period_id] }))
            .filter((row): row is OwnPayoutRow => Boolean(row.period))
            .sort((a, b) => b.period.start_day.localeCompare(a.period.start_day));
    }, [payouts, periods]);

    const totalPaid = useMemo(
        () => round2(rows.reduce(
            (sum, row) => sum + (row.payout.paid_at ? row.payout.amount : 0),
            0
        )),
        [rows]
    );

    const employeeName = employee ? employeeDisplayName(employee) : '';

    const columns: ColumnsType<OwnPayoutRow> = [
        {
            title: t('service.my.period'),
            key: 'period',
            width: 240,
            render: (_, row) => (
                <div>
                    <Text strong>{formatServicePeriodRange(row.period.start_day, locale)}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            {t('service.paymentDate')}:{' '}
                            {formatDateLabel(paymentDayForPeriod(row.period.start_day), language)}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('service.payouts.amount'),
            key: 'amount',
            width: 130,
            align: 'right',
            render: (_, row) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(row.payout.amount, currency, language)}
                </Text>
            ),
        },
        {
            title: t('service.my.method'),
            key: 'method',
            width: 150,
            render: (_, row) => paymentMethodLabel(row.payout.method, t),
        },
        {
            title: t('service.my.paidAt'),
            key: 'paidAt',
            width: 170,
            render: (_, row) => (
                row.payout.paid_at
                    ? formatDateTimeLabel(row.payout.paid_at, language)
                    : '—'
            ),
        },
        {
            title: t('service.my.status'),
            key: 'status',
            width: 140,
            render: (_, row) => (
                <Space direction="vertical" size={4}>
                    <Tag color={row.period.status === 'paid' ? 'green' : 'blue'}>
                        {periodStatusLabel(row.period.status, t)}
                    </Tag>
                    <Tag color={row.payout.signed ? 'green' : 'default'}>
                        {row.payout.signed
                            ? t('service.boleta.signed')
                            : t('service.boleta.unsigned')}
                    </Tag>
                </Space>
            ),
        },
        {
            title: t('service.my.receipt'),
            key: 'receipt',
            width: 120,
            render: (_, row) => (
                <Button
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => setPrintTarget({ payout: row.payout, period: row.period })}
                    aria-label={`${t('service.my.receipt')} ${formatServicePeriodRange(row.period.start_day, locale)}`}
                >
                    {t('service.my.receipt')}
                </Button>
            ),
        },
    ];

    return (
        <div data-testid="my-service-view" style={{ maxWidth: 1040, margin: '0 auto' }}>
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
                        <PercentageOutlined style={{ marginRight: 8 }} />
                        {t('service.my.title')}
                    </Title>
                    <Text type="secondary">
                        {employee ? `${employeeName} · ${t('service.my.subtitle')}` : t('service.my.subtitle')}
                    </Text>
                </div>
                <span data-testid="my-service-refresh">
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load()}
                        loading={loading}
                    >
                        {t('service.refresh')}
                    </Button>
                </span>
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
                            description={
                                <div>
                                    <Text strong style={{ display: 'block' }}>
                                        {t('mySchedule.noEmployee')}
                                    </Text>
                                    <Text type="secondary">{t('mySchedule.noEmployeeHint')}</Text>
                                </div>
                            }
                        />
                    </Card>
                ) : (
                    <>
                        <Card
                            variant="borderless"
                            style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                            styles={{ body: { padding: 16 } }}
                        >
                            <Text type="secondary">{t('service.my.totalPaid')}</Text>
                            <div
                                data-testid="my-service-total"
                                style={{
                                    fontSize: 28,
                                    fontWeight: 700,
                                    marginBottom: 12,
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {formatMoney(totalPaid, currency, language)}
                            </div>

                            <Table<OwnPayoutRow>
                                rowKey={row => row.payout.id}
                                size="small"
                                columns={columns}
                                dataSource={rows}
                                loading={loading}
                                pagination={false}
                                scroll={{ x: 950 }}
                                locale={{
                                    emptyText: (
                                        <div style={{ padding: 24 }}>
                                            <Empty
                                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                description={
                                                    <Text strong>{t('service.my.empty')}</Text>
                                                }
                                            />
                                        </div>
                                    ),
                                }}
                            />
                        </Card>

                        {printTarget && createPortal(
                            <div id="print-area" data-testid="my-service-print">
                                <ServiceBoletasPrintView
                                    clientName={activeClient?.name || ''}
                                    currency={currency}
                                    periodStart={printTarget.period.start_day}
                                    periodStatus={printTarget.period.status}
                                    paidAt={printTarget.period.paid_at}
                                    boletas={[{
                                        employee_id: printTarget.payout.employee_id,
                                        employeeName,
                                        area: employee?.area ?? null,
                                        amount: printTarget.payout.amount,
                                        method: printTarget.payout.method ?? null,
                                        paidAt: printTarget.payout.paid_at ?? null,
                                        signed: printTarget.payout.signed,
                                    }]}
                                />
                            </div>,
                            document.body
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default MyServiceView;
