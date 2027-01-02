import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Alert,
    Button,
    Card,
    Empty,
    Grid,
    Input,
    Modal,
    Select,
    Space,
    Spin,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import CommissionFile from '../components/comisiones/CommissionFile';
import FoldersTab from '../components/comisiones/FoldersTab';
import PayableTab from '../components/comisiones/PayableTab';
import ProviderEditor from '../components/comisiones/ProviderEditor';
import RegisterTab from '../components/comisiones/RegisterTab';
import { TONE, cardStyle } from '../components/comisiones/tones';
import type { ColumnsType } from 'antd/es/table';
import {
    PaperClipOutlined,
    PrinterOutlined,
    WhatsAppOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { todayInCostaRica, endOfMonth } from '../domain/ventas/periods';
import PaymentNoticeModal from '../components/payables/PaymentNoticeModal';
import ReceiptsModal from '../components/payables/ReceiptsModal';
import { getReceiptFiles, getReceipts } from '../services/paymentReceipts';
import { formatCommissionPaidMessage, formatStatementText } from '../domain/comisiones/statement';
import { normalizeForSearch } from '../domain/mermas/catalog';
import {
    commissionErrorKey,
    getCommissions,
    getProviderPayment,
    getProviders,
    unmarkCommissionPaid,
    voidCommission,
    type CommissionFilters,
} from '../services/commissions';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import type {
    Commission,
    CommissionProvider,
    CommissionStatus,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;

const STATUS_TAG_COLORS: Record<CommissionStatus, string> = {
    pendiente: 'blue',
    pagada: 'green',
    anulada: 'default',
};

const Commissions: React.FC = () => {
    const { activeClient } = useClient();
    const { t } = useLanguage();
    const { can } = useCan();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const today = useMemo(() => todayInCostaRica(), []);

    const canView = can('commissions.view');
    const canRegister = can('commissions.register');
    const canPay = can('commissions.pay');

    const [providers, setProviders] = useState<CommissionProvider[]>([]);
    const [loadingProviders, setLoadingProviders] = useState(true);
    const [printStatement, setPrintStatement] = useState<{
        providerName: string;
        commissions: Commission[];
    } | null>(null);

    const reloadProviders = useCallback(async () => {
        if (!clientId) return;
        try {
            setProviders(await getProviders(clientId));
        } catch (cause) {
            console.error(cause);
            message.error(t('commissions.loadFail'));
        } finally {
            setLoadingProviders(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        void reloadProviders();
    }, [reloadProviders]);

    const providerNameOf = useCallback(
        (providerId: string): string =>
            providers.find(provider => provider.id === providerId)?.name ?? providerId,
        [providers]
    );

    const defaultTab = canRegister ? 'register' : 'payable';

    const tabItems = [
        ...(canRegister
            ? [{
                key: 'register',
                label: t('commissions.tab.register'),
                children: (
                    <RegisterTab
                        clientId={clientId}
                        currency={currency}
                        today={today}
                        providers={providers}
                        onProvidersChanged={reloadProviders}
                    />
                ),
            }]
            : []),
        ...(canView
            ? [{
                key: 'payable',
                label: t('commissions.tab.payable'),
                children: (
                    <PayableTab
                        clientId={clientId}
                        currency={currency}
                        today={today}
                        canPay={canPay}
                        providers={providers}
                        providerNameOf={providerNameOf}
                        onProvidersChanged={reloadProviders}
                        onPrintStatement={(providerName, commissions) =>
                            setPrintStatement({ providerName, commissions })}
                    />
                ),
            }]
            : []),
        ...(canView
            ? [{
                key: 'history',
                label: t('commissions.tab.history'),
                children: (
                    <HistoryTab
                        clientId={clientId}
                        currency={currency}
                        canPay={canPay}
                        providers={providers}
                        providerNameOf={providerNameOf}
                        onPrintStatement={(providerName, commissions) =>
                            setPrintStatement({ providerName, commissions })}
                    />
                ),
            }]
            : []),
        ...(canPay
            ? [{
                key: 'folders',
                label: t('commissions.tab.folders'),
                children: <FoldersTab clientId={clientId} currency={currency} providerNameOf={providerNameOf} />,
            }]
            : []),
        ...(canRegister
            ? [{
                key: 'providers',
                label: t('commissions.tab.providers'),
                children: (
                    <ProvidersTab
                        canPay={canPay}
                        providers={providers}
                        onChanged={reloadProviders}
                    />
                ),
            }]
            : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>{t('commissions.title')}</Title>
            <Text type="secondary">{t('commissions.subtitle')}</Text>

            {loadingProviders ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                </div>
            ) : tabItems.length === 0 ? (
                <Card variant="borderless" style={{ borderRadius: 16, marginTop: 16 }}>
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.loadFail')} />
                </Card>
            ) : (
                <div style={{ marginTop: 8 }}>
                    <Tabs
                        key={`${defaultTab}-${clientId}`}
                        defaultActiveKey={defaultTab}
                        destroyOnHidden
                        items={tabItems}
                    />
                </div>
            )}

            {createPortal(
                <div id="print-area">
                    {printStatement && (
                        <StatementPrintView
                            providerName={printStatement.providerName}
                            commissions={printStatement.commissions}
                            currency={currency}
                        />
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

// ---------------- Historial ----------------

interface HistoryTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    canPay: boolean;
    providers: CommissionProvider[];
    providerNameOf: (providerId: string) => string;
    onPrintStatement: (providerName: string, commissions: Commission[]) => void;
}

const HistoryTab: React.FC<HistoryTabProps> = ({
    clientId,
    currency,
    canPay,
    providers,
    providerNameOf,
    onPrintStatement,
}) => {
    const { t, language } = useLanguage();
    const { session } = useAuth();
    const { activeClient } = useClient();
    const userId = session?.user.id ?? '';
    const [providerId, setProviderId] = useState<string>('');
    const [status, setStatus] = useState<CommissionStatus | ''>('');
    const [month, setMonth] = useState(todayInCostaRica().slice(0, 7));
    const [rows, setRows] = useState<Commission[]>([]);
    const [loading, setLoading] = useState(true);
    const [actionTarget, setActionTarget] = useState<{ commission: Commission; action: 'void' | 'unmark' } | null>(null);
    const [reason, setReason] = useState('');
    const [acting, setActing] = useState(false);
    const tRef = useRef(t);
    tRef.current = t;

    const fromDay = `${month}-01`;
    const toDay = endOfMonth(fromDay);

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const filters: CommissionFilters = { fromDay, toDay };
            if (providerId) filters.providerId = providerId;
            if (status) filters.status = status;
            setRows(await getCommissions(clientId, filters));
        } catch (cause) {
            console.error(cause);
            message.error(tRef.current('commissions.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, providerId, status, fromDay, toDay]);

    useEffect(() => {
        void load();
    }, [load]);

    const money = (value: number) => formatMoney(value, currency, language);

    const canVoid = (commission: Commission): boolean =>
        commission.status === 'pendiente'
        && (commission.created_by === userId || canPay);

    const runAction = async () => {
        if (!actionTarget || !reason.trim() || acting) return;
        setActing(true);
        try {
            if (actionTarget.action === 'void') {
                await voidCommission(actionTarget.commission.id, reason.trim());
                message.success(t('commissions.voided'));
            } else {
                await unmarkCommissionPaid(actionTarget.commission.id, reason.trim());
                message.success(t('commissions.unmarked'));
            }
            setActionTarget(null);
            setReason('');
            await load();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    const handleCopyStatement = async () => {
        if (!providerId) return;
        const items = rows.filter(row => row.status !== 'anulada');
        try {
            await navigator.clipboard.writeText(formatStatementText({
                title: formatTranslation(t('commissions.statement.title'), {
                    provider: providerNameOf(providerId),
                }),
                commissions: items,
                formatMoney: money,
                totalLabel: t('commissions.statement.total'),
            }));
            message.success(t('commissions.statement.copied'));
        } catch {
            message.error(t('commissions.errors.generic'));
        }
    };

    // Comprobantes y mensaje: solo para quien paga (la base tampoco se los muestra a los demás).
    const [receiptCounts, setReceiptCounts] = useState<ReadonlyMap<string, number>>(new Map());
    const [receiptsFor, setReceiptsFor] = useState<Commission | null>(null);
    const [notice, setNotice] = useState<{ title: string; text: string; phone: string; files: File[]; note: string; ids: string[]; date: string; provider: string } | null>(null);
    const loadReceiptCounts = useCallback(async () => {
        const ids = [...new Set(rows.map(row => row.payment_id).filter((id): id is string => Boolean(id)))];
        if (!canPay || ids.length === 0) return;
        try {
            const counts = new Map<string, number>();
            for (const receipt of await getReceipts(clientId, ids, 'commission')) counts.set(receipt.payment_id, (counts.get(receipt.payment_id) ?? 0) + 1);
            setReceiptCounts(counts);
        } catch (cause) {
            console.error(cause);
        }
    }, [rows, canPay, clientId]);
    useEffect(() => { void loadReceiptCounts(); }, [loadReceiptCounts]);

    const openNotice = async (commission: Commission) => {
        try {
            // Sin comprobante igual se puede avisar; solo se dice.
            const [items, payment, files] = await Promise.all([
                commission.payment_id ? getCommissions(clientId, { paymentId: commission.payment_id }) : [commission],
                getProviderPayment(commission.provider_id),
                commission.payment_id ? getReceiptFiles(clientId, [commission.payment_id], 'commission').catch(cause => { console.error(cause); return null; }) : [],
            ]);
            setNotice({
                title: t('commissions.pay.notify'),
                files: files ?? [],
                note: files === null ? t('payables.notify.filesFail') : files.length === 0 && commission.paid_method !== 'canje' ? t('payables.notify.noReceipt') : '',
                ids: items.map(item => item.id),
                date: commission.paid_date ?? 'sin fecha',
                provider: providerNameOf(commission.provider_id),
                phone: payment?.phone || payment?.sinpe || '',
                text: formatCommissionPaidMessage({
                    restaurant: activeClient?.name ?? '', provider: providerNameOf(commission.provider_id), method: commission.paid_method ?? '', paidDate: commission.paid_date ?? '',
                    reference: commission.paid_reference, items, withReceipt: (files?.length ?? 0) > 0, formatMoney: money, formatDate: value => formatDateLabel(value, 'es'),
                }),
            });
        } catch (cause) {
            console.error(cause);
            message.error(t('commissions.errors.generic'));
        }
    };

    const wide = Grid.useBreakpoint().lg !== false;
    const totalOf = (wanted: CommissionStatus) => round2(rows.filter(row => row.status === wanted).reduce((sum, row) => sum + row.amount, 0));

    const actions = (commission: Commission) => (
        <>
            {canVoid(commission) && (
                <Button type="text" style={{ minHeight: 44 }} onClick={() => { setActionTarget({ commission, action: 'void' }); setReason(''); }}>{t('commissions.void')}</Button>
            )}
            {commission.payment_id && commission.paid_method !== 'canje' && canPay && (
                <Button icon={<PaperClipOutlined />} style={{ minHeight: 44 }} onClick={() => setReceiptsFor(commission)}>{t('payables.receipt.title')} ({receiptCounts.get(commission.payment_id) ?? 0})</Button>
            )}
            {commission.status === 'pagada' && commission.paid_date && canPay && (
                <Button icon={<WhatsAppOutlined />} style={{ minHeight: 44, marginLeft: 6 }} onClick={() => void openNotice(commission)}>{t('commissions.notifyShort')}</Button>
            )}
            {commission.status === 'pagada' && canPay && (
                <Button type="text" style={{ minHeight: 44 }} onClick={() => { setActionTarget({ commission, action: 'unmark' }); setReason(''); }}>{t('commissions.unmark')}</Button>
            )}
        </>
    );

    const columns: ColumnsType<Commission> = [
        {
            title: t('commissions.date'),
            key: 'day',
            width: 110,
            render: (_, commission) => (
                <div>
                    <Text style={{ fontSize: 14 }}>{formatDateLabel(commission.day, language)}</Text>
                    {commission.group_name && (
                        <div><Text type="secondary" style={{ fontSize: 13 }}>{commission.group_name}</Text></div>
                    )}
                </div>
            ),
        },
        {
            title: t('commissions.history.provider'),
            key: 'provider',
            width: 150,
            render: (_, commission) => (
                <div>
                    <Text strong style={{ fontSize: 15 }}>{providerNameOf(commission.provider_id)}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {[formatTranslation(t('commissions.order'), { number: commission.order_id }), commission.table_name, commission.waiter].filter(Boolean).join(' · ')}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('commissions.summary.base'),
            key: 'base',
            width: 110,
            align: 'right' as const,
            render: (_, commission) => <Text style={{ fontSize: 13 }}>{money(commission.base)} · {commission.pct}%</Text>,
        },
        {
            title: t('commissions.summary.amount'),
            key: 'amount',
            width: 110,
            align: 'right' as const,
            render: (_, commission) => <Text strong style={{ fontSize: 17 }}>{money(commission.amount)}</Text>,
        },
        {
            title: t('commissions.history.status'),
            key: 'status',
            width: 160,
            render: (_, commission) => (
                <Space wrap size={[4, 4]}>
                    <Tag color={STATUS_TAG_COLORS[commission.status]}>
                        {t(`commissions.status.${commission.status}` as TranslationKey)}
                    </Tag>
                    {commission.status === 'pagada' && (
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {formatDateLabel(commission.paid_date, language)}
                        </Text>
                    )}
                    {actions(commission)}
                </Space>
            ),
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
                <Select
                    value={providerId || undefined}
                    onChange={value => setProviderId(value ?? '')}
                    allowClear
                    placeholder={t('commissions.history.provider')}
                    style={{ minWidth: 200, minHeight: 44 }}
                    options={providers.map(provider => ({
                        value: provider.id,
                        label: provider.name,
                    }))}
                />
                <Select
                    value={status || undefined}
                    onChange={value => setStatus((value ?? '') as CommissionStatus | '')}
                    allowClear
                    placeholder={t('commissions.history.status')}
                    style={{ minWidth: 160, minHeight: 44 }}
                    options={[
                        { value: 'pendiente', label: t('commissions.status.pendiente') },
                        { value: 'pagada', label: t('commissions.status.pagada') },
                        { value: 'anulada', label: t('commissions.status.anulada') },
                    ]}
                />
                <Input
                    type="month"
                    value={month}
                    onChange={event => {
                        if (event.target.value) setMonth(event.target.value);
                    }}
                    aria-label={t('commissions.history.month')}
                    style={{ width: 170, minHeight: 44 }}
                />
                {providerId && (
                    <>
                        <Button
                            icon={<WhatsAppOutlined />}
                            style={{ minHeight: 44 }}
                            onClick={() => void handleCopyStatement()}
                        >
                            {t('commissions.statement.whatsapp')}
                        </Button>
                        <Button
                            icon={<PrinterOutlined />}
                            style={{ minHeight: 44 }}
                            onClick={() => onPrintStatement(
                                providerNameOf(providerId),
                                rows.filter(row => row.status !== 'anulada')
                            )}
                        >
                            {t('commissions.statement.print')}
                        </Button>
                    </>
                )}
            </Space>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {([['pendiente', TONE.money], ['pagada', TONE.paid]] as const).map(([key, tone]) => (
                    <div key={key} style={{ padding: '8px 14px', borderRadius: 12, background: tone.background, color: tone.color }}>
                        <div style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(totalOf(key))}</div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{t(`commissions.status.${key}`)}</div>
                    </div>
                ))}
            </div>

            {wide ? (
                <Table<Commission>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    columns={columns}
                    dataSource={rows}
                    pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                    scroll={{ x: 640 }}
                    locale={{
                        emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.history.empty')} />,
                    }}
                />
            ) : loading ? <Spin style={{ padding: 32 }} /> : rows.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.history.empty')} />
            ) : rows.map(commission => (
                <article key={commission.id} style={{ ...cardStyle(commission.status === 'pagada' ? TONE.paid.color : commission.status === 'anulada' ? '#94A3B8' : '#2563EB'), padding: '12px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                        <span style={{ minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>{providerNameOf(commission.provider_id)}</span>
                            <span style={{ fontSize: 14, color: TONE.muted.color }}>{[formatDateLabel(commission.day, language), commission.table_name, commission.group_name].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap' }}>{money(commission.amount)}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
                        <Tag color={STATUS_TAG_COLORS[commission.status]}>{t(`commissions.status.${commission.status}` as TranslationKey)}{commission.paid_date && ` · ${formatDateLabel(commission.paid_date, language)}`}</Tag>
                        <span>{actions(commission)}</span>
                    </div>
                </article>
            ))}

            {receiptsFor?.payment_id && (
                <ReceiptsModal
                    clientId={clientId}
                    paymentId={receiptsFor.payment_id}
                    source="commission"
                    title={`${t('payables.receipt.title')} · ${providerNameOf(receiptsFor.provider_id)}`}
                    canEdit={canPay}
                    onClose={() => setReceiptsFor(null)}
                    onChanged={() => void loadReceiptCounts()}
                />
            )}
            <PaymentNoticeModal
                open={notice !== null}
                title={notice?.title ?? ''}
                messageText={notice?.text ?? ''}
                phone={notice?.phone ?? ''}
                files={notice?.files}
                filesNote={notice?.note}
                extra={notice && <CommissionFile clientId={clientId} commissionIds={notice.ids} prefix={notice.date} name={`Comision ${notice.provider}`} label={t('commissions.file.build')} />}
                onChange={text => setNotice(prev => (prev ? { ...prev, text } : prev))}
                onClose={() => setNotice(null)}
            />

            <Modal
                maskClosable={false}
                open={actionTarget !== null}
                title={actionTarget?.action === 'void' ? t('commissions.void') : t('commissions.unmark')}
                onOk={() => void runAction()}
                onCancel={() => setActionTarget(null)}
                okText={actionTarget?.action === 'void' ? t('commissions.void') : t('commissions.unmark')}
                okButtonProps={{ danger: actionTarget?.action === 'void', loading: acting, disabled: !reason.trim() }}
                cancelText={t('sales.history.close')}
            >
                {actionTarget?.action === 'unmark' && actionTarget.commission.payment_id && <Alert type="warning" showIcon style={{ marginBottom: 10 }} message={t('commissions.unmarkWhole')} />}
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {actionTarget?.action === 'void'
                        ? t('commissions.voidReason')
                        : t('commissions.unmarkReason')} *
                </Text>
                <Input.TextArea
                    rows={3}
                    value={reason}
                    onChange={event => setReason(event.target.value)}
                    maxLength={500}
                    autoFocus
                />
            </Modal>
        </Space>
    );
};

// ---------------- Proveedores ----------------

interface ProvidersTabProps {
    canPay: boolean;
    providers: CommissionProvider[];
    onChanged: () => Promise<void>;
}

const ProvidersTab: React.FC<ProvidersTabProps> = ({ canPay, providers, onChanged }) => {
    const { t } = useLanguage();
    const [editing, setEditing] = useState<CommissionProvider | null>(null);
    const [query, setQuery] = useState('');
    const needle = normalizeForSearch(query);
    const shown = providers.filter(provider => !needle
        || normalizeForSearch(`${provider.name} ${provider.company}`).includes(needle));

    const columns: ColumnsType<CommissionProvider> = [
        {
            title: t('commissions.providerName'),
            key: 'provider',
            render: (_, provider) => (
                <div>
                    <Text strong style={{ fontSize: 16 }}>{provider.name}</Text>
                    {provider.company && (
                        <div><Text type="secondary" style={{ fontSize: 13 }}>{provider.company}</Text></div>
                    )}
                </div>
            ),
        },
        {
            title: t('commissions.providers.pct'),
            key: 'pct',
            width: 90,
            align: 'right' as const,
            render: (_, provider) => <Text strong style={{ fontSize: 18, color: '#1D4ED8' }}>{provider.pct}%</Text>,
        },
        {
            title: t('commissions.history.status'),
            key: 'status',
            width: 110,
            render: (_, provider) => (
                <Tag color={provider.active ? 'green' : 'default'}>
                    {provider.active
                        ? t('commissions.providers.active')
                        : t('commissions.providers.inactive')}
                </Tag>
            ),
        },
        {
            title: '',
            key: 'actions',
            width: 110,
            render: (_, provider) => (
                // La base solo deja modificar a quien paga: a los demás no se les ofrece.
                canPay ? <Button style={{ minHeight: 44 }} onClick={() => setEditing(provider)}>{t('waste.edit')}</Button> : null
            ),
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Input
                size="large"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={t('commissions.providerSearch')}
                aria-label={t('commissions.providerSearch')}
                allowClear
                style={{ minHeight: 48, maxWidth: 480 }}
            />
            <Table<CommissionProvider>
                rowKey="id"
                size="small"
                loading={false}
                columns={columns}
                dataSource={shown}
                pagination={false}
                locale={{
                    emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />,
                }}
            />

            {editing && (
                <ProviderEditor key={editing.id} provider={editing} canPay={canPay} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await onChanged(); }} />
            )}
        </Space>
    );
};

// ---------------- Impresión del estado de cuenta ----------------

interface StatementPrintViewProps {
    providerName: string;
    commissions: Commission[];
    currency: 'usd' | 'crc';
}

const StatementPrintView: React.FC<StatementPrintViewProps> = ({
    providerName,
    commissions,
    currency,
}) => {
    const { t, language } = useLanguage();
    const money = (value: number) => formatMoney(value, currency, language);
    const total = round2(commissions.reduce((sum, commission) => sum + commission.amount, 0));

    return (
        <div
            className="print-only"
            style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: 20 }}
        >
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>
                {formatTranslation(t('commissions.statement.title'), { provider: providerName })}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                    <tr>
                        {[
                            t('commissions.date'),
                            t('commissions.group'),
                            t('commissions.guests'),
                            t('closings.detail.orders'),
                            t('commissions.summary.base'),
                            t('commissions.summary.pct'),
                            t('commissions.summary.amount'),
                        ].map(header => (
                            <th
                                key={header}
                                style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'left' }}
                            >
                                {header}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {commissions.map(commission => (
                        <tr key={commission.id}>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{commission.day}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{commission.group_name || '—'}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{commission.guests}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>
                                {[formatTranslation(t('commissions.order'), { number: commission.order_id }), commission.table_name, commission.waiter].filter(Boolean).join(' · ')}
                            </td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{money(commission.base)}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{commission.pct}%</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{money(commission.amount)}</td>
                        </tr>
                    ))}
                    <tr>
                        <td colSpan={6} style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 700 }}>
                            {t('commissions.statement.total')}
                        </td>
                        <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 700 }}>{money(total)}</td>
                    </tr>
                </tbody>
            </table>
        </div>
    );
};

export default Commissions;
