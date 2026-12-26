import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    Empty,
    Input,
    Modal,
    Row,
    Select,
    Space,
    Spin,
    Switch,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import {
    PlusOutlined,
    CheckOutlined,
    CopyOutlined,
    PrinterOutlined,
    ReloadOutlined,
    WarningOutlined,
    WhatsAppOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { todayInCostaRica, endOfMonth } from '../domain/ventas/periods';
import { groupPayable, nextTuesday, type PayableGroup } from '../domain/comisiones/grouping';
import {
    findSimilarProviders,
    formatStatementText,
    paymentDataIssues,
} from '../domain/comisiones/statement';
import {
    canUsePaymentForm,
    failPaymentInfo,
    idlePaymentInfo,
    isPaymentInfoError,
    isPaymentInfoLoading,
    paymentInfoFor,
    receivePaymentInfo,
    shouldApplyPaymentInfo,
    startPaymentInfo,
    type PaymentInfoState,
} from '../domain/payments/paymentInfo';
import { normalizeForSearch } from '../domain/mermas/catalog';
import {
    commissionErrorKey,
    createProvider,
    getChangedCommissions,
    getCommissionOrders,
    getCommissions,
    getProviderPayment,
    getProviders,
    markCommissionsPaid,
    registerCommission,
    saveProviderPayment,
    unmarkCommissionPaid,
    updateProvider,
    voidCommission,
    type CommissionFilters,
} from '../services/commissions';
import { syncInvuSalesHistoryWindow } from '../services/invuSales';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import type {
    Commission,
    CommissionOrderCandidate,
    CommissionPaymentData,
    CommissionPayMethod,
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

const bigButtonStyle: React.CSSProperties = { minHeight: 52, fontSize: 14 };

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

// ---------------- Registrar ----------------

interface RegisterTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    today: string;
    providers: CommissionProvider[];
    onProvidersChanged: () => Promise<void>;
}

const RegisterTab: React.FC<RegisterTabProps> = ({
    clientId,
    currency,
    today,
    providers,
    onProvidersChanged,
}) => {
    const { t, language } = useLanguage();
    const [date, setDate] = useState(today);
    const [orders, setOrders] = useState<CommissionOrderCandidate[]>([]);
    const [loadingOrders, setLoadingOrders] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [query, setQuery] = useState('');
    const [selectedOrder, setSelectedOrder] = useState<CommissionOrderCandidate | null>(null);
    const [providerQuery, setProviderQuery] = useState('');
    const [selectedProvider, setSelectedProvider] = useState<CommissionProvider | null>(null);
    const [newProviderOpen, setNewProviderOpen] = useState(false);
    const [newProviderName, setNewProviderName] = useState('');
    const [newProviderCompany, setNewProviderCompany] = useState('');
    const [similarConfirmed, setSimilarConfirmed] = useState(false);
    const [creatingProvider, setCreatingProvider] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [guests, setGuests] = useState<number | null>(null);
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);
    const tRef = useRef(t);
    tRef.current = t;

    const loadOrders = useCallback(async () => {
        if (!clientId || !date) return;
        setLoadingOrders(true);
        try {
            setOrders(await getCommissionOrders(clientId, date));
        } catch (cause) {
            console.error(cause);
            message.error(tRef.current('commissions.loadFail'));
            setOrders([]);
        } finally {
            setLoadingOrders(false);
        }
    }, [clientId, date]);

    useEffect(() => {
        void loadOrders();
    }, [loadOrders]);

    const handleSync = async () => {
        if (!clientId || syncing || !date) return;
        setSyncing(true);
        try {
            await syncInvuSalesHistoryWindow(clientId, date, 1);
            await loadOrders();
        } catch (cause) {
            console.error(cause);
            const detail = cause instanceof Error && cause.message ? cause.message : '';
            message.error({
                content: detail
                    ? formatTranslation(t('sales.syncFailDetail'), { message: detail })
                    : t('sales.syncFail'),
                duration: 6,
            });
        } finally {
            setSyncing(false);
        }
    };

    const filteredOrders = useMemo(() => {
        const needle = normalizeForSearch(query);
        if (!needle) return orders;
        return orders.filter(order =>
            normalizeForSearch(order.table_name).includes(needle)
            || normalizeForSearch(order.invoice).includes(needle)
            || normalizeForSearch(order.waiter).includes(needle)
            || normalizeForSearch(order.num_cita).includes(needle)
        );
    }, [orders, query]);

    const filteredProviders = useMemo(() => {
        const needle = normalizeForSearch(providerQuery);
        if (!needle) return providers.filter(provider => provider.active);
        return providers.filter(provider =>
            provider.active
            && (normalizeForSearch(provider.name).includes(needle)
                || normalizeForSearch(provider.company).includes(needle))
        );
    }, [providers, providerQuery]);

    const similarProviders = useMemo(
        () => findSimilarProviders(providers, newProviderName, newProviderCompany),
        [providers, newProviderName, newProviderCompany]
    );

    const handleCreateProvider = async () => {
        if (creatingProvider || !newProviderName.trim()) return;
        if (similarProviders.length > 0 && !similarConfirmed) {
            setSimilarConfirmed(true);
            return;
        }
        setCreatingProvider(true);
        try {
            const created = await createProvider(clientId, {
                name: newProviderName.trim(),
                company: newProviderCompany.trim(),
            });
            setSelectedProvider(created);
            setNewProviderName('');
            setNewProviderCompany('');
            setSimilarConfirmed(false);
            await onProvidersChanged();
            message.success(t('commissions.providers.saved'));
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setCreatingProvider(false);
        }
    };

    const pickOrder = (order: CommissionOrderCandidate) => {
        setSelectedOrder(order);
        setGuests(prev => (prev === null ? order.guests : prev));
    };

    const summaryAmount = selectedOrder && selectedProvider
        ? round2((selectedOrder.base * selectedProvider.pct) / 100)
        : null;

    const handleSave = async () => {
        if (!selectedOrder || !selectedProvider || saving) return;
        setSaving(true);
        try {
            await registerCommission({
                providerId: selectedProvider.id,
                orderId: selectedOrder.order_id,
                groupName: groupName.trim(),
                guests,
                notes: notes.trim(),
            });
            message.success(t('commissions.saved'));
            setSelectedOrder(null);
            setSelectedProvider(null);
            setGroupName('');
            setGuests(null);
            setNotes('');
            await loadOrders();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const money = (value: number) => formatMoney(value, currency, language);

    return (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Space wrap>
                <Input
                    type="date"
                    size="large"
                    value={date}
                    max={today}
                    onChange={event => {
                        setDate(event.target.value || today);
                        setSelectedOrder(null);
                    }}
                    aria-label={t('commissions.date')}
                    style={{ minHeight: 48, width: 180 }}
                />
                <Button
                    icon={<ReloadOutlined />}
                    loading={syncing}
                    disabled={syncing}
                    style={{ minHeight: 48 }}
                    onClick={() => void handleSync()}
                >
                    {t('commissions.refresh')}
                </Button>
            </Space>

            <div>
                <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                    {t('commissions.pickOrder')}
                </Title>
                <Input
                    size="large"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder={t('commissions.searchOrders')}
                    allowClear
                    style={{ minHeight: 48, marginBottom: 8 }}
                />
                {loadingOrders ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
                        <Spin />
                    </div>
                ) : filteredOrders.length === 0 ? (
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {t('commissions.searchOrders')}
                    </Text>
                ) : (
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        {filteredOrders.map(order => {
                            const blocked = Boolean(order.registered_provider) || order.base <= 0;
                            const selected = selectedOrder?.order_id === order.order_id;
                            return (
                                <Button
                                    key={order.order_id}
                                    block
                                    type={selected ? 'primary' : 'default'}
                                    disabled={blocked}
                                    style={{ ...bigButtonStyle, height: 'auto', padding: '10px 12px', textAlign: 'left' }}
                                    onClick={() => pickOrder(order)}
                                >
                                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, width: '100%', flexWrap: 'wrap' }}>
                                        <span>
                                            <span style={{ fontSize: 14 }}>
                                                {order.closed_time || '—'} · {order.table_name || '—'}
                                                {' · '}{order.waiter || '—'}
                                            </span>
                                            <span style={{ display: 'block', fontSize: 13, opacity: 0.75 }}>
                                                {order.invoice || order.num_cita} · {order.guests} pers.
                                            </span>
                                        </span>
                                        <span style={{ textAlign: 'right' }}>
                                            <span style={{ display: 'block', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                                                {money(order.total)}
                                            </span>
                                            <span style={{ display: 'block', fontSize: 13, opacity: 0.75 }}>
                                                Base {money(order.base)}
                                            </span>
                                        </span>
                                    </span>
                                    {order.registered_provider && (
                                        <span style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
                                            {formatTranslation(t('commissions.alreadyRegistered'), {
                                                name: order.registered_provider,
                                            })}
                                        </span>
                                    )}
                                    {!order.registered_provider && order.base <= 0 && (
                                        <span style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
                                            {t('commissions.noBase')}
                                        </span>
                                    )}
                                </Button>
                            );
                        })}
                    </Space>
                )}
            </div>

            <div>
                <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                    {t('commissions.pickProvider')}
                </Title>
                <Input
                    size="large"
                    value={providerQuery}
                    onChange={event => setProviderQuery(event.target.value)}
                    placeholder={t('commissions.providerSearch')}
                    allowClear
                    style={{ minHeight: 48, marginBottom: 8 }}
                />
                <Space wrap size={[8, 8]}>
                    {filteredProviders.map(provider => (
                        <Button
                            key={provider.id}
                            type={selectedProvider?.id === provider.id ? 'primary' : 'default'}
                            style={{ minHeight: 48, fontSize: 14 }}
                            onClick={() => setSelectedProvider(provider)}
                        >
                            {provider.name} · {provider.pct}%
                        </Button>
                    ))}
                </Space>

                {!newProviderOpen ? (
                    <Button icon={<PlusOutlined />} style={{ minHeight: 44, marginTop: 12 }} onClick={() => setNewProviderOpen(true)}>
                        {t('commissions.newProvider')}
                    </Button>
                ) : (
                <Card size="small" title={t('commissions.newProvider')} style={{ marginTop: 12 }}>
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        <Row gutter={[8, 8]}>
                            <Col xs={24} md={12}>
                                <Input
                                    size="large"
                                    value={newProviderName}
                                    onChange={event => {
                                        setNewProviderName(event.target.value);
                                        setSimilarConfirmed(false);
                                    }}
                                    placeholder={t('commissions.providerName')}
                                    aria-label={t('commissions.providerName')}
                                    maxLength={120}
                                    style={{ minHeight: 44 }}
                                />
                            </Col>
                            <Col xs={24} md={12}>
                                <Input
                                    size="large"
                                    value={newProviderCompany}
                                    onChange={event => {
                                        setNewProviderCompany(event.target.value);
                                        setSimilarConfirmed(false);
                                    }}
                                    placeholder={t('commissions.providerCompany')}
                                    aria-label={t('commissions.providerCompany')}
                                    maxLength={120}
                                    style={{ minHeight: 44 }}
                                />
                            </Col>
                        </Row>
                        {similarProviders.length > 0 && newProviderName.trim() !== '' && (
                            <Alert
                                type="warning"
                                showIcon
                                message={formatTranslation(t('commissions.similarWarning'), {
                                    name: similarProviders.map(provider => provider.name).join(', '),
                                })}
                            />
                        )}
                        <Button
                            icon={<CheckOutlined />}
                            loading={creatingProvider}
                            disabled={!newProviderName.trim()}
                            style={{ minHeight: 44 }}
                            onClick={() => void handleCreateProvider()}
                        >
                            {similarProviders.length > 0 && similarConfirmed
                                ? t('commissions.createAnyway')
                                : t('commissions.providers.add')}
                        </Button>
                    </Space>
                </Card>
                )}
            </div>

            <Row gutter={[12, 12]}>
                <Col xs={24} md={12}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.group')}
                    </Text>
                    <Input
                        size="large"
                        value={groupName}
                        onChange={event => setGroupName(event.target.value)}
                        maxLength={160}
                        style={{ minHeight: 44 }}
                    />
                </Col>
                <Col xs={24} md={4}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.guests')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={1000}
                        precision={0}
                        controls={false}
                        value={guests}
                        onChange={value => setGuests(value)}
                        style={{ width: '100%', minHeight: 44 }}
                        placeholder={selectedOrder ? String(selectedOrder.guests) : '—'}
                    />
                </Col>
                <Col xs={24} md={8}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.notes')}
                    </Text>
                    <Input
                        size="large"
                        value={notes}
                        onChange={event => setNotes(event.target.value)}
                        maxLength={500}
                        style={{ minHeight: 44 }}
                    />
                </Col>
            </Row>

            {selectedOrder && selectedProvider && summaryAmount !== null && (
                <Card size="small" title={t('commissions.summary.title')}>
                    <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                            <Text>{t('commissions.summary.base')}</Text>
                            <Text strong>{money(selectedOrder.base)}</Text>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                            <Text>{t('commissions.summary.pct')}</Text>
                            <Text strong>{selectedProvider.pct}%</Text>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                            <Text>{t('commissions.summary.amount')}</Text>
                            <Text strong>{money(summaryAmount)}</Text>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                            <Text>{t('commissions.summary.due')}</Text>
                            <Text strong>{formatDateLabel(nextTuesday(today), language)}</Text>
                        </div>
                    </Space>
                </Card>
            )}

            <Button
                type="primary"
                size="large"
                block
                icon={<CheckOutlined />}
                loading={saving}
                disabled={!selectedOrder || !selectedProvider || saving}
                style={{ minHeight: 56, fontSize: 16 }}
                onClick={() => void handleSave()}
            >
                {t('commissions.save')}
            </Button>
        </Space>
    );
}

// ---------------- Por pagar ----------------

interface PayableTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    today: string;
    canPay: boolean;
    providers: CommissionProvider[];
    providerNameOf: (providerId: string) => string;
    onPrintStatement: (providerName: string, commissions: Commission[]) => void;
}

const PayableTab: React.FC<PayableTabProps> = ({
    clientId,
    currency,
    today,
    canPay,
    providerNameOf,
    onPrintStatement,
}) => {
    const { t, language } = useLanguage();
    const [commissions, setCommissions] = useState<Commission[]>([]);
    const [changed, setChanged] = useState<Map<string, number>>(new Map());
    const [loading, setLoading] = useState(true);
    const [payGroup, setPayGroup] = useState<PayableGroup | null>(null);
    const tRef = useRef(t);
    tRef.current = t;

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const [rows, changedRows] = await Promise.all([
                getCommissions(clientId, { status: 'pendiente' }),
                getChangedCommissions(clientId).catch(() => new Map<string, number>()),
            ]);
            setCommissions(rows);
            setChanged(changedRows);
        } catch (cause) {
            console.error(cause);
            message.error(tRef.current('commissions.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId]);

    useEffect(() => {
        void load();
    }, [load]);

    const groups = useMemo(
        () => groupPayable(commissions, providerNameOf, today),
        [commissions, providerNameOf, today]
    );

    const money = (value: number) => formatMoney(value, currency, language);

    const statementText = (providerName: string, items: Commission[]): string =>
        formatStatementText({
            title: formatTranslation(t('commissions.statement.title'), { provider: providerName }),
            commissions: items,
            formatMoney: money,
            totalLabel: t('commissions.statement.total'),
        });

    const copyStatement = async (providerName: string, items: Commission[]) => {
        try {
            await navigator.clipboard.writeText(statementText(providerName, items));
            message.success(t('commissions.statement.copied'));
        } catch {
            message.error(t('commissions.errors.generic'));
        }
    };

    if (loading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                <Spin size="large" />
            </div>
        );
    }

    if (groups.length === 0) {
        return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.payable.empty')} />;
    }

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {groups.map(group => (
                <Card key={group.key} size="small" style={{ borderRadius: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <div>
                            <Text strong style={{ fontSize: 15 }}>
                                {formatDateLabel(group.dueDate, language)} · {group.providerName}
                            </Text>
                            {group.isPastDue && (
                                <Tag color="orange" style={{ marginLeft: 8 }}>
                                    {t('commissions.payable.pastDue')}
                                </Tag>
                            )}
                            <div>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {group.count} · {t('commissions.payable.total')}: {money(group.total)}
                                </Text>
                            </div>
                        </div>
                        <Space wrap size={[6, 6]}>
                            <Button
                                size="small"
                                icon={<WhatsAppOutlined />}
                                style={{ minHeight: 40 }}
                                onClick={() => void copyStatement(group.providerName, group.items)}
                            >
                                {t('commissions.statement.whatsapp')}
                            </Button>
                            <Button
                                size="small"
                                icon={<PrinterOutlined />}
                                style={{ minHeight: 40 }}
                                onClick={() => onPrintStatement(group.providerName, group.items)}
                            >
                                {t('commissions.statement.print')}
                            </Button>
                            {canPay && (
                                <Button
                                    size="small"
                                    type="primary"
                                    style={{ minHeight: 40 }}
                                    onClick={() => setPayGroup(group)}
                                >
                                    {t('commissions.pay.title')}
                                </Button>
                            )}
                        </Space>
                    </div>
                    <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 8 }}>
                        {group.items.map(item => (
                            <div key={item.id} style={{ fontSize: 13 }}>
                                <Text>
                                    {item.day} · {item.group_name || '—'} · {item.invoice || item.num_cita}
                                    {' · '}{money(item.base)} · {item.pct}% · <Text strong>{money(item.amount)}</Text>
                                </Text>
                                {changed.has(item.id) && (
                                    <div>
                                        <Text type="danger" style={{ fontSize: 13 }}>
                                            <WarningOutlined /> {t('commissions.payable.changed')}
                                        </Text>
                                    </div>
                                )}
                            </div>
                        ))}
                    </Space>
                </Card>
            ))}

            {payGroup && (
                <PayModal
                    group={payGroup}
                    changed={changed}
                    today={today}
                    money={money}
                    onClose={() => setPayGroup(null)}
                    onPaid={async () => {
                        setPayGroup(null);
                        await load();
                    }}
                />
            )}
        </Space>
    );
};

interface PayModalProps {
    group: PayableGroup;
    changed: Map<string, number>;
    today: string;
    money: (value: number) => string;
    onClose: () => void;
    onPaid: () => Promise<void>;
}

const PayModal: React.FC<PayModalProps> = ({ group, changed, today, money, onClose, onPaid }) => {
    const { t } = useLanguage();
    const [selectedIds, setSelectedIds] = useState<string[]>(
        () => group.items.filter(item => !changed.has(item.id)).map(item => item.id)
    );
    const [date, setDate] = useState(today);
    const [method, setMethod] = useState<CommissionPayMethod>('sinpe');
    const [reference, setReference] = useState('');
    const [paymentState, setPaymentState] = useState<PaymentInfoState<CommissionPaymentData>>(() => idlePaymentInfo());
    const [saving, setSaving] = useState(false);

    const requestedRef = useRef('');

    const loadPaymentInfo = useCallback(async (providerId: string) => {
        requestedRef.current = providerId;
        setPaymentState(startPaymentInfo(providerId));
        try {
            const data = await getProviderPayment(providerId);
            // Respuesta tardía de otro proveedor: se ignora (ni estado ni medio).
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            setPaymentState(receivePaymentInfo(providerId, data));
            if (data) setMethod(data.method);
        } catch (cause) {
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            console.error(cause);
            setPaymentState(failPaymentInfo(providerId));
        }
    }, []);

    useEffect(() => {
        void loadPaymentInfo(group.providerId);
    }, [group.providerId, loadPaymentInfo]);

    const paymentData = paymentInfoFor(paymentState, group.providerId);
    const issues = paymentDataIssues(paymentData);
    const missingLabels = issues.map(field =>
        field === 'sinpe' ? t('commissions.payment.missingSinpe') : t('commissions.payment.missingIban')
    );

    const copyValue = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t('commissions.pay.copied'));
        } catch {
            message.error(t('commissions.errors.generic'));
        }
    };

    const paymentRows: { label: string; value: string }[] = paymentData
        ? [
            ...(paymentData.method === 'sinpe' && paymentData.sinpe
                ? [{ label: t('commissions.payment.sinpe'), value: paymentData.sinpe }]
                : []),
            ...(paymentData.method === 'sinpe' && paymentData.sinpe_name
                ? [{ label: t('commissions.payment.sinpeName'), value: paymentData.sinpe_name }]
                : []),
            ...(paymentData.method === 'transferencia' && paymentData.iban
                ? [{ label: t('commissions.payment.iban'), value: paymentData.iban }]
                : []),
            ...(paymentData.method === 'transferencia' && paymentData.bank
                ? [{ label: t('commissions.payment.bank'), value: paymentData.bank }]
                : []),
            ...(paymentData.account_name
                ? [{ label: t('commissions.payment.accountName'), value: paymentData.account_name }]
                : []),
            ...(paymentData.holder_id
                ? [{ label: t('commissions.payment.holderId'), value: paymentData.holder_id }]
                : []),
            ...(paymentData.phone
                ? [{ label: t('commissions.payment.phone'), value: paymentData.phone }]
                : []),
            ...(paymentData.email
                ? [{ label: t('commissions.payment.email'), value: paymentData.email }]
                : []),
        ]
        : [];

    const handleConfirm = async () => {
        if (selectedIds.length === 0 || saving) return;
        setSaving(true);
        try {
            await markCommissionsPaid(selectedIds, date, method, reference.trim());
            message.success(t('commissions.pay.done'));
            await onPaid();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open
            title={`${t('commissions.pay.title')} — ${group.providerName}`}
            onCancel={onClose}
            footer={null}
            width={680}
            destroyOnHidden
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Alert type="info" showIcon message={t('commissions.pay.noteOnly')} />

                {isPaymentInfoLoading(paymentState, group.providerId) ? (
                    <Space>
                        <Spin size="small" />
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('payment.loading')}</Text>
                    </Space>
                ) : isPaymentInfoError(paymentState, group.providerId) ? (
                    <Alert
                        type="error"
                        showIcon
                        message={t('payment.loadFail')}
                        action={(
                            <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadPaymentInfo(group.providerId)}>
                                {t('payment.retry')}
                            </Button>
                        )}
                    />
                ) : paymentData ? (
                    <Card size="small" title={t('commissions.payment.title')}>
                        <Space direction="vertical" size={6} style={{ width: '100%' }}>
                            <Text style={{ fontSize: 13 }}>
                                {t('commissions.payment.method')}: {t(`commissions.pay.method.${paymentData.method}` as TranslationKey)}
                            </Text>
                            {paymentRows.map(row => (
                                <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                                    <Text style={{ fontSize: 13 }}>
                                        {row.label}: <Text strong>{row.value}</Text>
                                    </Text>
                                    <Button
                                        size="small"
                                        icon={<CopyOutlined />}
                                        style={{ minHeight: 36 }}
                                        onClick={() => void copyValue(row.value)}
                                    >
                                        {t('commissions.pay.copy')}
                                    </Button>
                                </div>
                            ))}
                            {missingLabels.length > 0 && (
                                <Alert
                                    type="warning"
                                    showIcon
                                    message={formatTranslation(t('commissions.providers.missingData'), {
                                        fields: missingLabels.join(', '),
                                    })}
                                />
                            )}
                        </Space>
                    </Card>
                ) : (
                    <Alert type="warning" showIcon message={t('commissions.providers.noPaymentData')} />
                )}

                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                    {group.items.map(item => {
                        const isChanged = changed.has(item.id);
                        return (
                            <div key={item.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                <Checkbox
                                    checked={selectedIds.includes(item.id)}
                                    disabled={isChanged}
                                    onChange={event => setSelectedIds(prev =>
                                        event.target.checked
                                            ? [...prev, item.id]
                                            : prev.filter(id => id !== item.id)
                                    )}
                                    style={{ marginTop: 4 }}
                                />
                                <div>
                                    <Text style={{ fontSize: 13 }}>
                                        {item.day} · {item.invoice || item.num_cita} · {money(item.amount)}
                                    </Text>
                                    {isChanged && (
                                        <div>
                                            <Text type="danger" style={{ fontSize: 13 }}>
                                                <WarningOutlined /> {t('commissions.payable.changed')}
                                            </Text>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </Space>

                <Row gutter={[12, 12]}>
                    <Col xs={24} md={8}>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.pay.date')}
                        </Text>
                        <Input
                            type="date"
                            size="large"
                            value={date}
                            max={today}
                            onChange={event => setDate(event.target.value || today)}
                            style={{ minHeight: 44 }}
                        />
                    </Col>
                    <Col xs={24} md={8}>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.pay.method')}
                        </Text>
                        <Select
                            size="large"
                            value={method}
                            onChange={value => setMethod(value as CommissionPayMethod)}
                            style={{ width: '100%', minHeight: 44 }}
                            options={[
                                { value: 'sinpe', label: t('commissions.pay.method.sinpe') },
                                { value: 'transferencia', label: t('commissions.pay.method.transferencia') },
                                { value: 'efectivo', label: t('commissions.pay.method.efectivo') },
                            ]}
                        />
                    </Col>
                    <Col xs={24} md={8}>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.pay.reference')}
                        </Text>
                        <Input
                            size="large"
                            value={reference}
                            onChange={event => setReference(event.target.value)}
                            maxLength={120}
                            style={{ minHeight: 44 }}
                        />
                    </Col>
                </Row>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        loading={saving}
                        disabled={selectedIds.length === 0 || saving}
                        style={{ minHeight: 48 }}
                        onClick={() => void handleConfirm()}
                    >
                        {t('commissions.pay.confirm')} ({selectedIds.length})
                    </Button>
                </div>
            </Space>
        </Modal>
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

    const columns: ColumnsType<Commission> = [
        {
            title: t('commissions.date'),
            key: 'day',
            width: 110,
            render: (_, commission) => (
                <div>
                    <Text style={{ fontSize: 13 }}>{commission.day}</Text>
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
                    <Text style={{ fontSize: 13 }}>{providerNameOf(commission.provider_id)}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {commission.table_name || '—'} · {commission.waiter || '—'} · {commission.invoice || commission.num_cita}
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
            render: (_, commission) => <Text strong style={{ fontSize: 13 }}>{money(commission.amount)}</Text>,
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
                            {commission.paid_date}
                        </Text>
                    )}
                    {canVoid(commission) && (
                        <Button
                            size="small"
                            danger
                            style={{ minHeight: 32 }}
                            onClick={() => {
                                setActionTarget({ commission, action: 'void' });
                                setReason('');
                            }}
                        >
                            {t('commissions.void')}
                        </Button>
                    )}
                    {commission.status === 'pagada' && canPay && (
                        <Button
                            size="small"
                            style={{ minHeight: 32 }}
                            onClick={() => {
                                setActionTarget({ commission, action: 'unmark' });
                                setReason('');
                            }}
                        >
                            {t('commissions.unmark')}
                        </Button>
                    )}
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

            <Table<Commission>
                rowKey="id"
                size="small"
                loading={loading}
                columns={columns}
                dataSource={rows}
                pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                scroll={{ x: 640 }}
                locale={{
                    emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />,
                }}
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
    const [draft, setDraft] = useState<{ name: string; company: string; pct: number | null; active: boolean }>({
        name: '',
        company: '',
        pct: null,
        active: true,
    });
    const [paymentState, setPaymentState] = useState<PaymentInfoState<CommissionPaymentData>>(() => idlePaymentInfo());
    const [saving, setSaving] = useState(false);

    const requestedRef = useRef('');

    const loadPaymentInfo = useCallback(async (providerId: string) => {
        requestedRef.current = providerId;
        if (!canPay) return;
        setPaymentState(startPaymentInfo(providerId));
        try {
            const data = await getProviderPayment(providerId);
            // Respuesta tardía de otro proveedor: se ignora.
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            setPaymentState(receivePaymentInfo(providerId, data));
        } catch (cause) {
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            console.error(cause);
            setPaymentState(failPaymentInfo(providerId));
        }
    }, [canPay]);

    const openEdit = (provider: CommissionProvider) => {
        setEditing(provider);
        setDraft({
            name: provider.name,
            company: provider.company,
            pct: provider.pct,
            active: provider.active,
        });
        // Al abrir otro proveedor se limpia el estado anterior.
        setPaymentState(idlePaymentInfo());
        void loadPaymentInfo(provider.id);
    };

    const handleSave = async () => {
        if (!editing || saving) return;
        setSaving(true);
        try {
            await updateProvider(editing.id, {
                name: draft.name.trim(),
                company: draft.company.trim(),
                ...(canPay && draft.pct !== null ? { pct: draft.pct } : {}),
                active: draft.active,
            });
            // Si la carga de datos de pago falló, NO se guardan.
            const paymentToSave = editing ? paymentInfoFor(paymentState, editing.id) : null;
            if (editing && canPay && canUsePaymentForm(paymentState, editing.id) && paymentToSave) {
                await saveProviderPayment(paymentToSave);
            }
            message.success(t('commissions.providers.saved'));
            setEditing(null);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const columns: ColumnsType<CommissionProvider> = [
        {
            title: t('commissions.providerName'),
            key: 'provider',
            render: (_, provider) => (
                <div>
                    <Text strong style={{ fontSize: 13 }}>{provider.name}</Text>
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
            render: (_, provider) => <Text style={{ fontSize: 13 }}>{provider.pct}%</Text>,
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
                <Button size="small" style={{ minHeight: 36 }} onClick={() => void openEdit(provider)}>
                    {t('waste.edit')}
                </Button>
            ),
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Table<CommissionProvider>
                rowKey="id"
                size="small"
                loading={false}
                columns={columns}
                dataSource={providers}
                pagination={false}
                locale={{
                    emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />,
                }}
            />

            <Modal
                maskClosable={false}
                open={editing !== null}
                title={editing?.name}
                onOk={() => void handleSave()}
                onCancel={() => setEditing(null)}
                okText={t('commissions.payment.save')}
                okButtonProps={{ loading: saving }}
                cancelText={t('sales.history.close')}
                width={560}
            >
                <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    <div>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.providerName')}
                        </Text>
                        <Input
                            size="large"
                            value={draft.name}
                            onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))}
                            maxLength={120}
                            style={{ minHeight: 44 }}
                        />
                    </div>
                    <div>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.providerCompany')}
                        </Text>
                        <Input
                            size="large"
                            value={draft.company}
                            onChange={event => setDraft(prev => ({ ...prev, company: event.target.value }))}
                            maxLength={120}
                            style={{ minHeight: 44 }}
                        />
                    </div>
                    {canPay && (
                        <div>
                            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                {t('commissions.providers.pct')}
                            </Text>
                            <InputNumber
                                min={0}
                                max={30}
                                precision={2}
                                controls={false}
                                value={draft.pct}
                                onChange={value => setDraft(prev => ({ ...prev, pct: value }))}
                                style={{ width: '100%', minHeight: 44 }}
                            />
                        </div>
                    )}
                    <Space>
                        <Switch
                            checked={draft.active}
                            onChange={value => setDraft(prev => ({ ...prev, active: value }))}
                        />
                        <Text style={{ fontSize: 13 }}>{t('commissions.providers.active')}</Text>
                    </Space>

                    {canPay && editing && isPaymentInfoLoading(paymentState, editing.id) && (
                        <Space>
                            <Spin size="small" />
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('payment.loading')}</Text>
                        </Space>
                    )}
                    {canPay && editing && isPaymentInfoError(paymentState, editing.id) && (
                        <Alert
                            type="error"
                            showIcon
                            message={t('payment.loadFail')}
                            action={(
                                <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadPaymentInfo(editing.id)}>
                                    {t('payment.retry')}
                                </Button>
                            )}
                        />
                    )}
                    {canPay && editing && canUsePaymentForm(paymentState, editing.id) && (
                        <PaymentDataEditor
                            providerId={editing.id}
                            payment={paymentInfoFor(paymentState, editing.id)}
                            onChange={next => setPaymentState(receivePaymentInfo(editing.id, next))}
                        />
                    )}
                </Space>
            </Modal>
        </Space>
    );
};

interface PaymentDataEditorProps {
    providerId: string;
    payment: CommissionPaymentData | null;
    onChange: (payment: CommissionPaymentData) => void;
}

const PaymentDataEditor: React.FC<PaymentDataEditorProps> = ({ providerId, payment, onChange }) => {
    const { t } = useLanguage();
    const current: CommissionPaymentData = payment ?? {
        provider_id: providerId,
        method: 'sinpe',
        phone: '',
        email: '',
        sinpe: '',
        sinpe_name: '',
        bank: '',
        iban: '',
        account_name: '',
        holder_id: '',
        notes: '',
    };

    const set = (patch: Partial<CommissionPaymentData>) =>
        onChange({ ...current, ...patch });

    const issues = paymentDataIssues(current);
    const missingLabels = issues.map(field =>
        field === 'sinpe' ? t('commissions.payment.missingSinpe') : t('commissions.payment.missingIban')
    );

    const field = (label: string, keyName: keyof CommissionPaymentData) => (
        <div>
            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{label}</Text>
            <Input
                size="large"
                value={String(current[keyName] ?? '')}
                onChange={event => set({ [keyName]: event.target.value } as Partial<CommissionPaymentData>)}
                maxLength={200}
                style={{ minHeight: 44 }}
            />
        </div>
    );

    return (
        <div>
            <Title level={5} style={{ marginTop: 8, marginBottom: 8 }}>
                {t('commissions.payment.title')}
            </Title>
            {!payment && (
                <Alert type="warning" showIcon message={t('commissions.providers.noPaymentData')} style={{ marginBottom: 8 }} />
            )}
            {missingLabels.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 8 }}
                    message={formatTranslation(t('commissions.providers.missingData'), {
                        fields: missingLabels.join(', '),
                    })}
                />
            )}
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <div>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.payment.method')}
                    </Text>
                    <Select
                        size="large"
                        value={current.method}
                        onChange={value => set({ method: value as CommissionPayMethod })}
                        style={{ width: '100%', minHeight: 44 }}
                        options={[
                            { value: 'sinpe', label: t('commissions.pay.method.sinpe') },
                            { value: 'transferencia', label: t('commissions.pay.method.transferencia') },
                            { value: 'efectivo', label: t('commissions.pay.method.efectivo') },
                        ]}
                    />
                </div>
                {current.method === 'sinpe' && (
                    <>
                        {field(t('commissions.payment.sinpe'), 'sinpe')}
                        {field(t('commissions.payment.sinpeName'), 'sinpe_name')}
                    </>
                )}
                {current.method === 'transferencia' && (
                    <>
                        {field(t('commissions.payment.iban'), 'iban')}
                        {field(t('commissions.payment.bank'), 'bank')}
                        {field(t('commissions.payment.accountName'), 'account_name')}
                    </>
                )}
                {field(t('commissions.payment.phone'), 'phone')}
                {field(t('commissions.payment.email'), 'email')}
                {field(t('commissions.payment.notes'), 'notes')}
            </Space>
        </div>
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
                                {commission.table_name} · {commission.waiter} · {commission.invoice || commission.num_cita}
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
