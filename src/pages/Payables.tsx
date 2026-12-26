import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Checkbox,
    Alert,
    Button,
    Card,
    Col,
    Dropdown,
    Empty,
    Grid,
    Input,
    Modal,
    Popconfirm,
    Row,
    Segmented,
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
    PaperClipOutlined,
    CopyOutlined,
    CheckOutlined,
    DownOutlined,
    EllipsisOutlined,
    LeftOutlined,
    PrinterOutlined,
    RightOutlined,
    WhatsAppOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { addDays } from '../domain/personal/week';
import { endOfMonth, todayInCostaRica } from '../domain/ventas/periods';
import { allocateToOldest } from '../domain/cxp/allocate';
import { recalculateDueDate } from '../domain/cxp/dueDate';
import { OPEN_BILL_STATES, buildPayablesSummary } from '../domain/cxp/summary';
import { dueKey, fullAmounts, openVendorGroups, shiftMonth, summarizeSelection } from '../domain/cxp/openList';
import { shortBillNumber } from '../domain/cxp/statement';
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
import { checkDuplicatePayment, unapprovedOpenBills } from '../domain/cxp/warnings';
import { formatPayablesStatement } from '../domain/cxp/statement';
import {
    applyVendorCredit,
    approveVendorBills,
    createFixedExpense,
    createVendor,
    createVendorBill,
    createVendorCredit,
    deleteFixedExpensePayment,
    getFixedExpensePayments,
    getFixedExpenses,
    getVendorCredits,
    getVendorPaymentAllocations,
    getVendorPaymentInfo,
    getVendorPayments,
    getVendors,
    listVendorBills,
    payableErrorKey,
    registerFixedExpensePayment,
    registerVendorPayment,
    saveVendorPaymentInfo,
    updateVendor,
    voidVendorBill,
    voidVendorPayment,
    type VendorPaymentInfoInput,
} from '../services/payables';
import PaymentNoticeModal from '../components/payables/PaymentNoticeModal';
import ReceiptPicker from '../components/payables/ReceiptPicker';
import ReceiptsModal from '../components/payables/ReceiptsModal';
import { getReceipts, uploadReceipt } from '../services/paymentReceipts';
import {
    buildPaymentNotice,
    canNotifyPayment,
    noticeBillsAfterPayment,
    noticeBillsFromHistory,
} from '../domain/cxp/paymentNotice';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import type {
    BillState,
    Currency,
    FixedExpense,
    FixedExpensePayment,
    PayMethod,
    Vendor,
    VendorBillRow,
    VendorCredit,
    VendorPayment,
    VendorPaymentInfo,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;

const STATE_TAG_COLORS: Record<BillState, string> = {
    pagada: 'green',
    vencida: 'red',
    vence_pronto: 'orange',
    por_vencer: 'blue',
    anulada: 'default',
};

const METHODS: readonly PayMethod[] = ['transferencia', 'sinpe', 'efectivo', 'tarjeta', 'otro'];

/** Números largos (20+ dígitos): últimos 10 y el completo al tocarlo. */
const LongNumber: React.FC<{ value: string }> = ({ value }) => {
    const [open, setOpen] = useState(false);
    const short = shortBillNumber(value);
    if (short === value) {
        return <Text style={{ fontSize: 13 }}>{value}</Text>;
    }
    return (
        <Text
            style={{ fontSize: 13, cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}
            title={value}
            onClick={() => setOpen(prev => !prev)}
        >
            {open ? value : short}
        </Text>
    );
};

/** Anular queda detrás de "⋯": no se toca sin querer. */
const VoidMenu: React.FC<{ label: string; onVoid: () => void }> = ({ label, onVoid }) => {
    const { t } = useLanguage();
    return (
        <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{ items: [{ key: 'void', danger: true, label, onClick: onVoid, style: { minHeight: 44 } }] }}
        >
            <Button type="text" icon={<EllipsisOutlined />} aria-label={t('payables.more')} style={{ minWidth: 44, minHeight: 44 }} />
        </Dropdown>
    );
};

/** Barra fija abajo; en tableta parada queda encima del menú. Va fuera de un Space. */
const StickyBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const mobileNav = Grid.useBreakpoint().lg === false;
    return (
        <div
            style={{
                position: 'sticky', bottom: mobileNav ? 64 : 0, zIndex: 5, marginTop: 12, padding: '10px 14px',
                display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between',
                background: '#fff', border: '1px solid #E3E7ED', borderRadius: '12px 12px 0 0',
            }}
        >
            {children}
        </div>
    );
};

const inputProps = { size: 'large' as const, style: { minHeight: 44 } };

interface StatementTarget {
    vendorName: string;
    rows: VendorBillRow[];
}

interface SharedData {
    vendors: Vendor[];
    bills: VendorBillRow[];
    recentPayments: VendorPayment[];
    credits: VendorCredit[];
    expenses: FixedExpense[];
    expensePayments: FixedExpensePayment[];
}

const Payables: React.FC = () => {
    const { can } = useCan();
    const { activeClient } = useClient();
    const { t, language } = useLanguage();

    const clientId = activeClient?.id ?? '';
    const canView = can('payables.view');
    const canManage = can('payables.manage');
    const canApprove = can('payables.approve');

    const today = useMemo(() => todayInCostaRica(), []);
    const [data, setData] = useState<SharedData>({
        vendors: [], bills: [], recentPayments: [], credits: [], expenses: [], expensePayments: [],
    });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [printTarget, setPrintTarget] = useState<StatementTarget | null>(null);
    const requestRef = useRef(0);
    const tRef = useRef(t);
    tRef.current = t;

    const load = useCallback(async (options?: { silent?: boolean }) => {
        if (!clientId) return;
        const requestId = ++requestRef.current;
        if (!options?.silent) setLoading(true);
        setLoadError(false);
        try {
            const monthStart = `${today.slice(0, 7)}-01`;
            const [vendors, bills, recentPayments, credits, expenses, expensePayments] = await Promise.all([
                getVendors(clientId),
                listVendorBills(clientId, 'all'),
                getVendorPayments(clientId, addDays(today, -35), today),
                getVendorCredits(clientId),
                getFixedExpenses(clientId),
                getFixedExpensePayments(clientId, monthStart, endOfMonth(monthStart)),
            ]);
            if (requestId !== requestRef.current) return;
            setData({ vendors, bills, recentPayments, credits, expenses, expensePayments });
        } catch (cause) {
            if (requestId !== requestRef.current) return;
            console.error(cause);
            setLoadError(true);
            message.error(tRef.current('payables.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, today]);

    useEffect(() => {
        void load();
    }, [load]);

    const refresh = () => load({ silent: true });

    const statementText = (vendorName: string, rows: VendorBillRow[]): string =>
        formatPayablesStatement({
            title: formatTranslation(t('payables.statement.title'), { vendor: vendorName }),
            rows,
            formatMoney: (value, currency) => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language),
            formatDate: iso => formatDateLabel(iso, language),
            stateLabel: state => t(`payables.state.${state}` as TranslationKey),
            creditsLabel: t('payables.credits.title'),
            totalLabel: t('payables.statement.total'),
        });

    const copyStatement = async (target: StatementTarget) => {
        try {
            await navigator.clipboard.writeText(statementText(target.vendorName, target.rows));
            message.success(t('payables.statement.copied'));
        } catch {
            message.error(t('payables.errors.generic'));
        }
    };

    const [activeTab, setActiveTab] = useState('open');
    const [payRequest, setPayRequest] = useState<{ vendorId: string; billIds: string[]; key: number }>({
        vendorId: '', billIds: [], key: 0,
    });

    // Abre Pagar con el proveedor elegido y, si se marcaron facturas, con su
    // monto completo. `key` cambia en cada toque: sin eso, volver a tocar el
    // mismo proveedor dejaba el que se había elegido a mano.
    const startPaymentFor = (vendorId: string, billIds: string[] = []) => {
        setPayRequest(prev => ({ vendorId, billIds, key: prev.key + 1 }));
        setActiveTab('pay');
        window.scrollTo(0, 0);
    };

    const tabItems = [
        ...(canView ? [{
            key: 'open',
            label: t('payables.tab.open'),
            children: (
                <OpenTab
                    data={data}
                    today={today}
                    canApprove={canApprove}
                    canManage={canManage}
                    onChanged={refresh}
                    onCopyStatement={target => void copyStatement(target)}
                    onPrintStatement={setPrintTarget}
                    onPayVendor={startPaymentFor}
                />
            ),
        }] : []),
        ...(canManage ? [{
            key: 'pay',
            label: t('payables.tab.pay'),
            children: (
                <PayTab
                    data={data}
                    today={today}
                    initialVendorId={payRequest.vendorId}
                    initialBillIds={payRequest.billIds}
                    requestKey={payRequest.key}
                    onChanged={refresh}
                />
            ),
        }] : []),
        ...(canManage ? [{
            key: 'newBill',
            label: t('payables.tab.newBill'),
            children: <NewBillTab vendors={data.vendors} today={today} onChanged={refresh} />,
        }] : []),
        ...(canManage ? [{
            key: 'credits',
            label: t('payables.tab.credits'),
            children: <CreditsTab data={data} today={today} onChanged={refresh} />,
        }] : []),
        ...(canView ? [{
            key: 'history',
            label: t('payables.tab.history'),
            children: <HistoryTab data={data} canManage={canManage} onChanged={refresh} />,
        }] : []),
        ...(canManage ? [{
            key: 'vendors',
            label: t('payables.tab.vendors'),
            children: <VendorsTab vendors={data.vendors} onChanged={refresh} />,
        }] : []),
        ...(canManage ? [{
            key: 'expenses',
            label: t('payables.tab.expenses'),
            children: <ExpensesTab data={data} today={today} onChanged={refresh} />,
        }] : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>{t('payables.title')}</Title>
            <Text type="secondary">{t('payables.subtitle')}</Text>

            {loadError ? (
                <Alert
                    type="error"
                    showIcon
                    style={{ marginTop: 16, borderRadius: 12 }}
                    message={t('payables.loadFail')}
                    action={(
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => void load()}>
                            {t('payment.retry')}
                        </Button>
                    )}
                />
            ) : loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                </div>
            ) : tabItems.length === 0 ? (
                <Card variant="borderless" style={{ borderRadius: 16, marginTop: 16 }}>
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.loadFail')} />
                </Card>
            ) : (
                <div style={{ marginTop: 8 }}>
                    <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
                </div>
            )}

            {createPortal(
                <div id="print-area">
                    {printTarget && (
                        <StatementPrintView
                            vendorName={printTarget.vendorName}
                            rows={printTarget.rows}
                        />
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

// ---------------- Por pagar ----------------

interface OpenTabProps {
    data: SharedData;
    today: string;
    canApprove: boolean;
    canManage: boolean;
    onChanged: () => Promise<void>;
    onCopyStatement: (target: StatementTarget) => void;
    onPrintStatement: (target: StatementTarget) => void;
    onPayVendor: (vendorId: string, billIds?: string[]) => void;
}

export const OpenTab: React.FC<OpenTabProps> = ({
    data, today, canApprove, canManage, onChanged, onCopyStatement, onPrintStatement, onPayVendor,
}) => {
    const { t, language } = useLanguage();
    const { session } = useAuth();
    const userId = session?.user.id ?? '';
    const [vendorFilter, setVendorFilter] = useState('');
    const [stateFilter, setStateFilter] = useState<BillState | ''>('');
    const [selected, setSelected] = useState<string[]>([]);
    const [acting, setActing] = useState(false);
    const [voidTarget, setVoidTarget] = useState<VendorBillRow | null>(null);
    const [voidReason, setVoidReason] = useState('');

    const summary = useMemo(() => buildPayablesSummary(data.bills, today), [data.bills, today]);

    const openBills = useMemo(
        () => data.bills.filter(row =>
            OPEN_BILL_STATES.includes(row.state) && row.balance > 0.004
            && (!vendorFilter || row.vendor_id === vendorFilter)
            && (!stateFilter || row.state === stateFilter)
        ),
        [data.bills, vendorFilter, stateFilter]
    );

    const runVoid = async () => {
        if (!voidTarget || !voidReason.trim() || acting) return;
        setActing(true);
        try {
            await voidVendorBill(voidTarget.id, voidReason.trim());
            message.success(t('payables.voided'));
            setVoidTarget(null);
            setVoidReason('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    const groups = useMemo(() => openVendorGroups(openBills), [openBills]);
    const narrow = Grid.useBreakpoint().md === false;
    // Proveedores abiertos o cerrados a mano; si solo queda uno, va abierto.
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const money = (value: number, currency: Currency) =>
        formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);

    const vendorOptions = useMemo(() => {
        const withBalance = new Set(
            data.bills.filter(row => OPEN_BILL_STATES.includes(row.state) && row.balance > 0.004).map(row => row.vendor_id)
        );
        return data.vendors
            .filter(vendor => withBalance.has(vendor.id))
            .map(vendor => ({ value: vendor.id, label: vendor.name }));
    }, [data.bills, data.vendors]);

    // Solo cuenta lo que se ve: una factura escondida por el filtro nunca se
    // aprueba ni se paga.
    const selectedBills = openBills.filter(row => selected.includes(row.id));
    const selection = summarizeSelection(selectedBills, userId);

    const run = async (approve: boolean) => {
        const ids = approve ? selection.toApprove : selection.toUnapprove;
        if (ids.length === 0 || acting) return;
        setActing(true);
        try {
            await approveVendorBills(ids, approve);
            message.success(t('payables.approveDone'));
            setSelected([]);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    const canSelect = canApprove || canManage;
    const toggleRows = (ids: string[], checked: boolean) =>
        setSelected(prev => (checked ? [...new Set([...prev, ...ids])] : prev.filter(id => !ids.includes(id))));

    const totalsLabel = (totals: Record<Currency, number>) => [
        totals.CRC > 0 ? money(totals.CRC, 'CRC') : '',
        totals.USD > 0 ? money(totals.USD, 'USD') : '',
    ].filter(Boolean).join(' + ');
    const selectedTotalLabel = totalsLabel(selection.totals);
    // Puede ser menos que lo marcado: sin las propias ni las ya aprobadas.
    const approveTotalLabel = totalsLabel(
        summarizeSelection(selectedBills.filter(row => selection.toApprove.includes(row.id)), userId).totals
    );

    const dueText = (daysLeft: number) =>
        formatTranslation(t(`payables.due.${dueKey(daysLeft)}` as TranslationKey), { days: Math.abs(daysLeft) });

    const card = (label: string, crc: number, usd: number) => (
        <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{label}</Text>
            <Text strong style={{ display: 'block', fontSize: 18, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {formatMoney(crc, 'crc', language)}
            </Text>
            {usd > 0 && (
                <Text strong style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(usd, 'usd', language)}
                </Text>
            )}
        </Card>
    );

    return (
        <>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
                <Row gutter={[12, 12]}>
                    <Col xs={12} md={6}>{card(t('payables.card.balance'), summary.CRC.balance, summary.USD.balance)}</Col>
                    <Col xs={12} md={6}>{card(t('payables.card.overdue'), summary.CRC.overdue, summary.USD.overdue)}</Col>
                    <Col xs={12} md={6}>{card(t('payables.card.dueSoon'), summary.CRC.dueSoon, summary.USD.dueSoon)}</Col>
                    <Col xs={12} md={6}>{card(t('payables.card.approved'), summary.CRC.approved, summary.USD.approved)}</Col>
                </Row>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
                        <Segmented
                            size="large"
                            value={stateFilter}
                            onChange={value => setStateFilter(value as BillState | '')}
                            options={[
                                { value: '', label: t('payables.filter.all') },
                                ...(['vencida', 'vence_pronto', 'por_vencer'] as BillState[]).map(state => ({
                                    value: state,
                                    label: t(`payables.filter.${state}` as TranslationKey),
                                })),
                            ]}
                        />
                    </div>
                    <Select
                        value={vendorFilter || undefined}
                        onChange={value => setVendorFilter(value ?? '')}
                        allowClear
                        placeholder={t('payables.filter.allVendors')}
                        style={{ minWidth: 220, minHeight: 44, flex: '1 1 220px', maxWidth: 340 }}
                        options={vendorOptions}
                    />
                </div>

                {groups.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.openEmpty')} />
                ) : groups.map(group => {
                    const groupKey = `${group.currency}|${group.vendorId}`;
                    const open = toggled[groupKey] ?? groups.length === 1;
                    const ids = group.rows.map(row => row.id);
                    const checkedCount = ids.filter(id => selected.includes(id)).length;
                    const groupBalance = (
                        <Text strong style={{ display: 'block', fontSize: 16, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {money(group.balance, group.currency)}
                        </Text>
                    );
                    return (
                        <Card key={groupKey} size="small" style={{ borderRadius: 12 }} styles={{ body: { padding: '6px 12px' } }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                {canSelect && (
                                    <Checkbox
                                        aria-label={formatTranslation(t('payables.selectVendor'), { vendor: group.vendorName })}
                                        checked={checkedCount === ids.length}
                                        indeterminate={checkedCount > 0 && checkedCount < ids.length}
                                        onChange={event => toggleRows(ids, event.target.checked)}
                                        style={{ padding: 11, marginLeft: -11 }}
                                    />
                                )}
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    onClick={() => setToggled(prev => ({ ...prev, [groupKey]: !open }))}
                                    style={{
                                        flex: 1, minWidth: 0, minHeight: 56, padding: 0, border: 0, background: 'none', cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', font: 'inherit', color: 'inherit',
                                    }}
                                >
                                    {open ? <DownOutlined /> : <RightOutlined />}
                                    <span style={{ flex: 1, minWidth: 0 }}>
                                        <Text strong style={{ display: 'block', fontSize: 16 }}>{group.vendorName}</Text>
                                        <Text type={group.overdueCount > 0 ? 'danger' : 'secondary'} style={{ fontSize: 13 }}>
                                            {formatTranslation(t(group.count === 1 ? 'payables.group.one' : 'payables.group.many'), { count: group.count })}
                                            {group.overdueCount > 0 && group.count > 1 && (
                                                <> · {formatTranslation(t(group.overdueCount === 1 ? 'payables.group.overdueOne' : 'payables.group.overdue'), { count: group.overdueCount })}</>
                                            )}
                                            {' · '}{group.count === 1
                                                ? dueText(group.daysLeft)
                                                : formatTranslation(t('payables.group.first'), { due: dueText(group.daysLeft) })}
                                        </Text>
                                        {narrow && groupBalance}
                                    </span>
                                    {!narrow && groupBalance}
                                </button>
                                {canManage && !narrow && (
                                    <Button onClick={() => onPayVendor(group.vendorId)}>{t('payables.tab.pay')}</Button>
                                )}
                            </div>

                            {open && (
                                <div>
                                    {group.rows.map(row => (
                                        <div
                                            key={row.id}
                                            style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 56, borderTop: '1px solid #EEF1F5', padding: '4px 0' }}
                                        >
                                            {canSelect && (
                                                <Checkbox
                                                    aria-label={row.invoice_number}
                                                    checked={selected.includes(row.id)}
                                                    onChange={event => toggleRows([row.id], event.target.checked)}
                                                    style={{ padding: 11, marginLeft: -11 }}
                                                />
                                            )}
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <div>
                                                    <Text strong type={row.state === 'vencida' ? 'danger' : row.state === 'vence_pronto' ? 'warning' : undefined} style={{ fontSize: 14 }}>
                                                        {dueText(row.days_left)}
                                                    </Text>
                                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                                        {' · '}{formatDateLabel(row.issue_date, language)}
                                                        {!narrow && row.due_date !== row.issue_date && <> → {formatDateLabel(row.due_date, language)}</>}
                                                    </Text>
                                                </div>
                                                <LongNumber value={row.invoice_number} />
                                                {row.approved_at && (
                                                    <Text type="success" style={{ fontSize: 13 }}>
                                                        {' · '}{formatTranslation(t('payables.approved'), { name: row.approved_by_name || '—' })}
                                                    </Text>
                                                )}
                                                {row.notes && <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{row.notes}</Text>}
                                            </div>
                                            <div style={{ textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                                                <Text strong style={{ fontSize: 15 }}>{money(row.balance, row.currency)}</Text>
                                                {(row.paid !== 0 || row.credits !== 0) && (
                                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                                        {formatTranslation(t('payables.ofTotal'), { total: money(row.total, row.currency) })}
                                                    </Text>
                                                )}
                                            </div>
                                            {canManage && (row.paid === 0 && row.credits === 0
                                                ? <VoidMenu label={t('payables.void')} onVoid={() => { setVoidTarget(row); setVoidReason(''); }} />
                                                : <span style={{ width: 44 }} />)}
                                        </div>
                                    ))}
                                    <Space wrap style={{ borderTop: '1px solid #EEF1F5', width: '100%', padding: '8px 0' }}>
                                        {canManage && narrow && (
                                            <Button onClick={() => onPayVendor(group.vendorId)}>{t('payables.tab.pay')}</Button>
                                        )}
                                        <Button icon={<WhatsAppOutlined />} onClick={() => onCopyStatement({ vendorName: group.vendorName, rows: group.rows })}>
                                            {t('payables.statement.whatsapp')}
                                        </Button>
                                        <Button icon={<PrinterOutlined />} onClick={() => onPrintStatement({ vendorName: group.vendorName, rows: group.rows })}>
                                            {t('payables.statement.print')}
                                        </Button>
                                    </Space>
                                </div>
                            )}
                        </Card>
                    );
                })}
            </Space>

            {selectedBills.length > 0 && (
                <StickyBar>
                    <div>
                        <Text strong style={{ fontSize: 16 }}>
                            {formatTranslation(t(selectedBills.length === 1 ? 'payables.group.one' : 'payables.group.many'), { count: selectedBills.length })}
                            {' · '}{selectedTotalLabel}
                        </Text>
                        {canApprove && selection.ownCount > 0 && (
                            <Text type="warning" style={{ display: 'block', fontSize: 13 }}>
                                {formatTranslation(t('payables.ownSelected'), { count: selection.ownCount })}
                            </Text>
                        )}
                    </div>
                    <Space wrap>
                        <Button type="text" onClick={() => setSelected([])}>{t('payables.clearSelection')}</Button>
                        {canApprove && selection.toUnapprove.length > 0 && (
                            <Button disabled={acting} onClick={() => void run(false)}>
                                {t('payables.unapprove')} ({selection.toUnapprove.length})
                            </Button>
                        )}
                        {canApprove && selection.toApprove.length > 0 && (
                            <Button icon={<CheckOutlined />} loading={acting} onClick={() => void run(true)}>
                                {t('payables.approve')} ({selection.toApprove.length}) · {approveTotalLabel}
                            </Button>
                        )}
                        {canManage && selection.payVendorId && (
                            <Button type="primary" onClick={() => onPayVendor(selection.payVendorId ?? '', selectedBills.map(row => row.id))}>
                                {t('payables.paySelected')}
                            </Button>
                        )}
                    </Space>
                </StickyBar>
            )}

            <Modal
                maskClosable={false}
                open={voidTarget !== null}
                title={voidTarget
                    ? `${t('payables.void')} · ${voidTarget.vendor_name} · …${voidTarget.invoice_number.slice(-6)} · ${money(voidTarget.total, voidTarget.currency)}`
                    : t('payables.void')}
                onOk={() => void runVoid()}
                onCancel={() => setVoidTarget(null)}
                okText={t('payables.void')}
                okButtonProps={{ danger: true, loading: acting, disabled: !voidReason.trim() }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>{t('payables.voidReason')} *</Text>
                <Input.TextArea rows={3} value={voidReason} onChange={e => setVoidReason(e.target.value)} maxLength={400} autoFocus />
            </Modal>
        </>
    );
};

// ---------------- Pagar ----------------

interface PayTabProps {
    data: SharedData;
    today: string;
    initialVendorId: string;
    /** Facturas marcadas en Por pagar: llegan con su monto completo. */
    initialBillIds?: string[];
    /** Cambia en cada pedido, aunque sea el mismo proveedor. */
    requestKey?: number;
    onChanged: () => Promise<void>;
}

export const PayTab: React.FC<PayTabProps> = ({
    data, today, initialVendorId, initialBillIds, requestKey = 0, onChanged,
}) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [vendorId, setVendorId] = useState(initialVendorId);

    // Al llegar desde "Pagar" en Por pagar, el proveedor ya viene elegido.
    const [amounts, setAmounts] = useState<Record<string, number | null>>({});
    const prefillRef = useRef<Record<string, number>>({});
    const requestRef = useRef({ billIds: initialBillIds ?? [], bills: data.bills });
    requestRef.current = { billIds: initialBillIds ?? [], bills: data.bills };
    const [bulk, setBulk] = useState<number | null>(null);
    const [date, setDate] = useState(today);
    const [method, setMethod] = useState<PayMethod>('transferencia');
    const [reference, setReference] = useState('');
    const [notes, setNotes] = useState('');
    const [paymentState, setPaymentState] = useState<PaymentInfoState<VendorPaymentInfo>>(() => idlePaymentInfo());
    const [saving, setSaving] = useState(false);
    const [receipt, setReceipt] = useState<File | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [notice, setNotice] = useState<{ title: string; message: string; phone: string } | null>(null);

    const money = (value: number, currency: Currency = 'CRC') =>
        formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);

    const vendor = useMemo(() => data.vendors.find(v => v.id === vendorId) ?? null, [data.vendors, vendorId]);

    const openBills = useMemo(
        () => data.bills
            .filter(b => b.vendor_id === vendorId && OPEN_BILL_STATES.includes(b.state) && b.balance > 0.004)
            .sort((a, b) => a.issue_date.localeCompare(b.issue_date) || a.due_date.localeCompare(b.due_date)),
        [data.bills, vendorId]
    );

    // La moneda del total sale de las facturas que tienen monto > 0.
    const paidBills = useMemo(
        () => openBills.filter(b => round2(amounts[b.id] ?? 0) > 0.004),
        [openBills, amounts]
    );
    const mixedCurrency = useMemo(
        () => new Set(paidBills.map(b => b.currency)).size > 1,
        [paidBills]
    );
    const currency: Currency = useMemo(() => {
        const unique = Array.from(new Set(paidBills.map(b => b.currency)));
        if (unique.length > 0) return unique[0];
        return openBills[0]?.currency ?? 'CRC';
    }, [paidBills, openBills]);

    // Al cambiar de proveedor se borra todo de inmediato (montos, referencia,
    // notas y datos de pago) y se pide lo nuevo.
    useEffect(() => {
        setAmounts(prefillRef.current);
        prefillRef.current = {};
        setBulk(null);
        setReference('');
        setNotes('');
        setReceipt(null);
        setPaymentState(idlePaymentInfo());
    }, [vendorId]);

    // Va después del borrado: el pedido de Por pagar manda sobre lo que había.
    useEffect(() => {
        if (!initialVendorId) return;
        setVendorId(initialVendorId);
        const { billIds, bills } = requestRef.current;
        prefillRef.current = fullAmounts(bills.filter(b => b.vendor_id === initialVendorId), billIds);
        setAmounts(prefillRef.current);
    }, [initialVendorId, requestKey]);

    const requestedVendorRef = useRef('');

    const loadPaymentInfo = useCallback(async (targetVendorId: string) => {
        requestedVendorRef.current = targetVendorId;
        if (!targetVendorId) {
            setPaymentState(idlePaymentInfo());
            return;
        }
        setPaymentState(startPaymentInfo(targetVendorId));
        try {
            const info = await getVendorPaymentInfo(targetVendorId);
            // Respuesta tardía de otro proveedor: se ignora por completo (ni
            // estado ni forma de pago).
            if (!shouldApplyPaymentInfo(targetVendorId, requestedVendorRef.current)) return;
            setPaymentState(receivePaymentInfo(targetVendorId, info));
            if (info) setMethod(info.method);
        } catch (cause) {
            if (!shouldApplyPaymentInfo(targetVendorId, requestedVendorRef.current)) return;
            console.error(cause);
            setPaymentState(failPaymentInfo(targetVendorId));
        }
    }, []);

    useEffect(() => {
        void loadPaymentInfo(vendorId);
    }, [vendorId, loadPaymentInfo]);

    const unapproved = unapprovedOpenBills(openBills);
    const totalToPay = round2(openBills.reduce((sum, bill) => sum + (amounts[bill.id] ?? 0), 0));
    const duplicate = vendorId ? checkDuplicatePayment(data.recentPayments, vendorId, totalToPay, date).duplicate : false;

    const distribute = () => {
        const plan = allocateToOldest(bulk ?? 0, openBills.map(b => ({
            id: b.id,
            invoice_number: b.invoice_number,
            issue_date: b.issue_date,
            due_date: b.due_date,
            balance: b.balance,
        })));
        const next: Record<string, number | null> = {};
        for (const bill of openBills) {
            const allocation = plan.allocations.find(a => a.bill_id === bill.id);
            next[bill.id] = allocation ? allocation.amount : null;
        }
        setAmounts(next);
        if (plan.leftover > 0.004) {
            message.warning(formatTranslation(t('payables.pay.leftover'), { amount: money(plan.leftover, currency) }), 6);
        }
    };

    const sameCurrency = openBills.filter(bill => bill.currency === currency);
    const overdueBills = sameCurrency.filter(bill => bill.state === 'vencida');
    const fillWith = (bills: VendorBillRow[]) => setAmounts(fullAmounts(bills, bills.map(bill => bill.id)));
    const balanceOf = (bills: VendorBillRow[]) => money(round2(bills.reduce((sum, bill) => sum + bill.balance, 0)), currency);

    const payVendorOptions = useMemo(() => {
        const owing = new Map<string, string>();
        for (const group of openVendorGroups(data.bills)) {
            const label = formatMoney(group.balance, group.currency === 'USD' ? 'usd' : 'crc', language);
            owing.set(group.vendorId, owing.has(group.vendorId) ? `${owing.get(group.vendorId)} + ${label}` : label);
        }
        const active = data.vendors.filter(v => v.active || owing.has(v.id));
        return [
            { label: t('payables.pay.withBalance'), options: active.filter(v => owing.has(v.id)).map(v => ({ value: v.id, label: `${v.name} · ${owing.get(v.id)}` })) },
            { label: t('payables.pay.withoutBalance'), options: active.filter(v => !owing.has(v.id)).map(v => ({ value: v.id, label: v.name })) },
        ].filter(group => group.options.length > 0);
    }, [data.bills, data.vendors, language, t]);

    const copyValue = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t('payables.pay.copied'));
        } catch {
            message.error(t('payables.errors.generic'));
        }
    };

    const handlePay = async () => {
        if (!vendorId || saving) return;
        const allocations = openBills
            .map(bill => ({ bill_id: bill.id, amount: round2(amounts[bill.id] ?? 0) }))
            .filter(item => item.amount > 0);
        if (allocations.length === 0) {
            message.warning(t('payables.errors.nothingSelected'));
            return;
        }
        if (mixedCurrency) {
            message.error(t('payables.errors.currency'));
            return;
        }

        // ANTES de registrar: copia de facturas, montos, fecha, forma,
        // referencia y teléfono. Si el registro falla, no se abre el aviso.
        const phone = paymentInfoFor(paymentState, vendorId)?.phone ?? '';
        let noticeMessage = '';
        try {
            const covered = noticeBillsAfterPayment(openBills, allocations);
            noticeMessage = buildPaymentNotice({
                restaurantName: activeClient?.name || 'SiwaFood',
                vendorName: vendor?.name ?? '',
                paidDate: date,
                method,
                reference: reference.trim(),
                bills: covered.bills,
                currency: covered.currency,
                formatMoney: (value, currency) => money(value, currency),
                formatDate: iso => formatDateLabel(iso, language),
            });
        } catch (cause) {
            // Nunca un mensaje incompleto: si no se pudo armar, no se ofrece.
            console.error(cause);
        }

        setSaving(true);
        try {
            const paymentId = await registerVendorPayment({
                client_id: clientId,
                vendor_id: vendorId,
                date,
                method,
                reference: reference.trim(),
                notes: notes.trim(),
                allocations,
            });
            // El pago YA quedó registrado: si el comprobante falla no se repite el
            // pago, se adjunta después desde el Historial.
            let receiptSaved = true;
            if (receipt) {
                try {
                    await uploadReceipt(clientId, paymentId, receipt);
                } catch (cause) {
                    console.error(cause);
                    receiptSaved = false;
                }
            }
            if (receiptSaved) message.success(t(receipt ? 'payables.pay.doneWithReceipt' : 'payables.pay.done'));
            else message.warning(t('payables.receipt.uploadFail'), 10);
            if (noticeMessage) {
                setNotice({ title: t('payables.notify.title'), message: noticeMessage, phone });
            }
            setAmounts({});
            setBulk(null);
            setReference('');
            setNotes('');
            setReceipt(null);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const paymentInfo = paymentInfoFor(paymentState, vendorId);
    const paymentRows: { label: string; value: string }[] = paymentInfo
        ? [
            ...(paymentInfo.method === 'sinpe' && paymentInfo.sinpe ? [{ label: t('payables.payment.sinpe'), value: paymentInfo.sinpe }] : []),
            ...(paymentInfo.method === 'sinpe' && paymentInfo.sinpe_name ? [{ label: t('payables.payment.sinpeName'), value: paymentInfo.sinpe_name }] : []),
            ...(paymentInfo.method === 'transferencia' && paymentInfo.iban_crc ? [{ label: t('payables.payment.ibanCrc'), value: paymentInfo.iban_crc }] : []),
            ...(paymentInfo.method === 'transferencia' && paymentInfo.iban_usd ? [{ label: t('payables.payment.ibanUsd'), value: paymentInfo.iban_usd }] : []),
            ...(paymentInfo.bank ? [{ label: t('payables.payment.bank'), value: paymentInfo.bank }] : []),
            ...(paymentInfo.account_name ? [{ label: t('payables.payment.accountName'), value: paymentInfo.account_name }] : []),
            ...(paymentInfo.holder_id ? [{ label: t('payables.payment.holderId'), value: paymentInfo.holder_id }] : []),
            ...(paymentInfo.phone ? [{ label: t('payables.payment.phone'), value: paymentInfo.phone }] : []),
        ]
        : [];

    return (
        <>
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <Alert type="info" showIcon message={t('payables.pay.noteOnly')} />

            <Select
                value={vendorId || undefined}
                onChange={value => { prefillRef.current = {}; setVendorId(value ?? ''); }}
                placeholder={t('payables.filter.vendor')}
                style={{ width: '100%', maxWidth: 480, minHeight: 44 }}
                options={payVendorOptions}
            />

            {vendor && (
                <>
                    {isPaymentInfoLoading(paymentState, vendorId) ? (
                        <Space>
                            <Spin size="small" />
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('payment.loading')}</Text>
                        </Space>
                    ) : isPaymentInfoError(paymentState, vendorId) ? (
                        <Alert
                            type="error"
                            showIcon
                            message={t('payment.loadFail')}
                            action={(
                                <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadPaymentInfo(vendorId)}>
                                    {t('payment.retry')}
                                </Button>
                            )}
                        />
                    ) : paymentInfo ? (
                        <Card size="small" title={t('payables.vendors.paymentData')}>
                            <Space direction="vertical" size={6} style={{ width: '100%' }}>
                                {paymentRows.map(row => (
                                    <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                                        <Text style={{ fontSize: 13 }}>{row.label}: <Text strong>{row.value}</Text></Text>
                                        <Button size="small" icon={<CopyOutlined />} style={{ minHeight: 36 }} onClick={() => void copyValue(row.value)}>
                                            {t('payables.pay.copy')}
                                        </Button>
                                    </div>
                                ))}
                            </Space>
                        </Card>
                    ) : (
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.vendors.noPaymentData')}</Text>
                    )}

                    {openBills.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.pay.noOpen')} />
                    ) : (
                        <>
                            <Space wrap>
                                {overdueBills.length > 0 && overdueBills.length < sameCurrency.length && (
                                    <Button onClick={() => fillWith(overdueBills)}>
                                        {formatTranslation(t('payables.pay.fillOverdue'), { count: overdueBills.length })} · {balanceOf(overdueBills)}
                                    </Button>
                                )}
                                {sameCurrency.length > 1 && (
                                    <Button onClick={() => fillWith(sameCurrency)}>
                                        {formatTranslation(t('payables.pay.fillAll'), { count: sameCurrency.length })} · {balanceOf(sameCurrency)}
                                    </Button>
                                )}
                                {totalToPay > 0 && (
                                    <Button type="text" onClick={() => { setAmounts({}); setBulk(null); }}>{t('payables.pay.clear')}</Button>
                                )}
                            </Space>
                            <Space wrap>
                                <InputNumber
                                    min={0}
                                    precision={2}
                                    controls={false}
                                    value={bulk}
                                    onChange={value => setBulk(value)}
                                    placeholder={t('payables.pay.amount')}
                                    style={{ minHeight: 44, width: 200 }}
                                />
                                <Button style={{ minHeight: 44 }} onClick={distribute}>
                                    {t('payables.pay.distribute')}
                                </Button>
                                <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.pay.perBill')}</Text>
                            </Space>

                            <Space direction="vertical" size={8} style={{ width: '100%' }}>
                                {openBills.map(bill => (
                                    <Row key={bill.id} gutter={[8, 8]} align="middle">
                                        <Col xs={24} md={14}>
                                            <Text strong style={{ fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{money(bill.balance, bill.currency)}</Text>
                                            <Text type={bill.state === 'vencida' ? 'danger' : 'secondary'} style={{ fontSize: 13 }}>
                                                {' · '}{formatTranslation(t(`payables.due.${dueKey(bill.days_left)}` as TranslationKey), { days: Math.abs(bill.days_left) })}
                                            </Text>
                                            <div>
                                                <LongNumber value={bill.invoice_number} />
                                                <Text type="secondary" style={{ fontSize: 13 }}>{' · '}{formatDateLabel(bill.issue_date, language)}</Text>
                                            </div>
                                        </Col>
                                        <Col xs={24} md={10}>
                                            <div style={{ display: 'flex', gap: 8 }}>
                                                <InputNumber
                                                    min={0}
                                                    max={bill.balance}
                                                    precision={2}
                                                    controls={false}
                                                    value={amounts[bill.id] ?? null}
                                                    onChange={value => setAmounts(prev => ({ ...prev, [bill.id]: value }))}
                                                    style={{ minHeight: 44, flex: 1 }}
                                                    placeholder="—"
                                                    aria-label={bill.invoice_number}
                                                />
                                                <Button onClick={() => setAmounts(prev => ({ ...prev, [bill.id]: bill.balance }))}>
                                                    {t('payables.pay.full')}
                                                </Button>
                                            </div>
                                        </Col>
                                    </Row>
                                ))}
                            </Space>

                            <Row gutter={[12, 12]}>
                                <Col xs={24} md={8}>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.pay.date')}</Text>
                                    <Input type="date" value={date} max={today} onChange={e => setDate(e.target.value || today)} {...inputProps} />
                                </Col>
                                <Col xs={24} md={8}>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.pay.method')}</Text>
                                    <Select
                                        value={method}
                                        onChange={value => setMethod(value)}
                                        style={{ width: '100%', minHeight: 44 }}
                                        options={METHODS.map(m => ({ value: m, label: t(`payables.method.${m}` as TranslationKey) }))}
                                    />
                                </Col>
                                <Col xs={24} md={8}>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.pay.reference')}</Text>
                                    <Input value={reference} onChange={e => setReference(e.target.value)} maxLength={120} {...inputProps} />
                                </Col>
                            </Row>

                            <Input.TextArea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('payables.pay.notes')} maxLength={1000} />

                            <Space wrap>
                                <ReceiptPicker
                                    label={t(receipt ? 'payables.receipt.change' : 'payables.receipt.attach')}
                                    disabled={saving}
                                    onPick={setReceipt}
                                />
                                {receipt ? (
                                    <Tag color="green" closable onClose={() => setReceipt(null)} style={{ fontSize: 14, padding: '6px 10px' }}>
                                        {receipt.name}
                                    </Tag>
                                ) : (
                                    <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.receipt.hint')}</Text>
                                )}
                            </Space>

                            {unapproved.length > 0 && (
                                <Alert type="warning" showIcon message={formatTranslation(t('payables.warn.unapproved'), { count: unapproved.length })} />
                            )}
                            {duplicate && <Alert type="warning" showIcon message={t('payables.warn.duplicate')} />}

                            {mixedCurrency && (
                                <Alert type="error" showIcon message={t('payables.errors.currency')} />
                            )}
                        </>
                    )}
                </>
            )}

        </Space>

        {vendor && openBills.length > 0 && (
            <StickyBar>
                <Text strong style={{ fontSize: 18 }}>{t('payables.pay.total')}: {money(totalToPay, currency)}</Text>
                <Button
                    type="primary"
                    icon={<CheckOutlined />}
                    loading={saving}
                    disabled={totalToPay <= 0 || saving || mixedCurrency}
                    style={{ minHeight: 48 }}
                    onClick={() => setConfirming(true)}
                >
                    {t('payables.pay.confirm')}
                </Button>
            </StickyBar>
        )}

            {/* Repaso antes de guardar: el monto grande y qué factura cubre. */}
            <Modal
                maskClosable={false}
                open={confirming}
                title={t('payables.pay.confirmTitle')}
                okText={t('payables.pay.confirm')}
                cancelText={t('payables.pay.confirmBack')}
                okButtonProps={{ loading: saving }}
                onCancel={() => setConfirming(false)}
                onOk={() => { setConfirming(false); void handlePay(); }}
            >
                <Text style={{ fontSize: 15 }}>{vendor?.name} · {t(`payables.method.${method}` as TranslationKey)} · {formatDateLabel(date, language)}</Text>
                <div style={{ fontSize: 30, fontWeight: 700, margin: '4px 0 10px' }}>{money(totalToPay, currency)}</div>
                {paidBills.map(bill => {
                    const left = round2(bill.balance - (amounts[bill.id] ?? 0));
                    return (
                        <div key={bill.id} style={{ fontSize: 14, padding: '4px 0' }}>
                            …{bill.invoice_number.slice(-6)}: <Text strong>{money(amounts[bill.id] ?? 0, bill.currency)}</Text>
                            {' · '}
                            {left > 0.004
                                ? <Text type="warning">{formatTranslation(t('payables.pay.leaves'), { amount: money(left, bill.currency) })}</Text>
                                : <Text type="success">{t('payables.pay.settled')}</Text>}
                        </div>
                    );
                })}
                {!receipt && <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.receipt.none')}</Text>}
            </Modal>

            <PaymentNoticeModal
                open={notice !== null}
                title={notice?.title ?? ''}
                messageText={notice?.message ?? ''}
                phone={notice?.phone ?? ''}
                onChange={value => setNotice(prev => (prev ? { ...prev, message: value } : prev))}
                onClose={() => setNotice(null)}
            />
        </>
    );
};

// ---------------- Nueva factura ----------------

interface NewBillTabProps {
    vendors: Vendor[];
    today: string;
    onChanged: () => Promise<void>;
}

export const NewBillTab: React.FC<NewBillTabProps> = ({ vendors, today, onChanged }) => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [vendorId, setVendorId] = useState('');
    const [invoiceNumber, setInvoiceNumber] = useState('');
    const [issueDate, setIssueDate] = useState(today);
    const [term, setTerm] = useState<number | null>(null);
    const [dueDate, setDueDate] = useState(today);
    // Si la persona escribe el vencimiento a mano, no se recalcula solo.
    const [dueManual, setDueManual] = useState(false);
    const [currency, setCurrency] = useState<Currency>('CRC');
    const [total, setTotal] = useState<number | null>(null);
    const [haciendaKey, setHaciendaKey] = useState('');
    const [invuPo, setInvuPo] = useState('');
    const [inFolder, setInFolder] = useState(false);
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);

    const vendor = vendors.find(v => v.id === vendorId) ?? null;

    const applyVendorTerm = (nextVendorId: string) => {
        setVendorId(nextVendorId);
        const found = vendors.find(v => v.id === nextVendorId);
        if (found) {
            setTerm(found.credit_days);
            setDueDate(addDays(issueDate, found.credit_days));
            setDueManual(false);
        }
    };

    const handleSave = async () => {
        if (!vendorId || !invoiceNumber.trim() || total === null || total <= 0 || saving) return;
        if (haciendaKey.trim() !== '' && !/^\d{50}$/.test(haciendaKey.trim())) {
            message.warning(t('payables.newBill.haciendaInvalid'));
            return;
        }
        setSaving(true);
        try {
            await createVendorBill({
                client_id: clientId,
                vendor_id: vendorId,
                invoice_number: invoiceNumber,
                issue_date: issueDate,
                due_date: dueDate,
                currency,
                total,
                hacienda_key: haciendaKey.trim() || null,
                invu_po: invuPo,
                in_folder: inFolder,
                notes,
            });
            message.success(t('payables.newBill.saved'));
            setInvoiceNumber('');
            setTotal(null);
            setHaciendaKey('');
            setInvuPo('');
            setInFolder(false);
            setNotes('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <Row gutter={[12, 12]}>
                <Col xs={24} md={12}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.vendor')}</Text>
                    <Select
                        value={vendorId || undefined}
                        onChange={applyVendorTerm}
                        style={{ width: '100%', minHeight: 44 }}
                        options={vendors.map(v => ({ value: v.id, label: `${v.name} · ${v.credit_days}d` }))}
                    />
                </Col>
                <Col xs={24} md={12}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.number')}</Text>
                    <Input value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} maxLength={60} {...inputProps} />
                </Col>
                <Col xs={12} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.issue')}</Text>
                    <Input type="date" value={issueDate} max={today} onChange={e => {
                        const next = e.target.value || today;
                        setIssueDate(next);
                        const recalculated = recalculateDueDate({ issueDate: next, term, dueManual });
                        if (recalculated) setDueDate(recalculated);
                    }} {...inputProps} />
                </Col>
                <Col xs={12} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.term')}</Text>
                    <InputNumber
                        min={0}
                        max={365}
                        controls={false}
                        value={term}
                        onChange={value => {
                            setTerm(value);
                            if (value !== null) {
                                setDueDate(addDays(issueDate, value));
                                setDueManual(false);
                            }
                        }}
                        style={{ width: '100%', minHeight: 44 }}
                        placeholder={vendor ? String(vendor.credit_days) : '—'}
                    />
                </Col>
                <Col xs={12} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.due')}</Text>
                    <Input type="date" value={dueDate} min={issueDate} onChange={e => { setDueDate(e.target.value || issueDate); setDueManual(true); }} {...inputProps} />
                </Col>
                <Col xs={12} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.currency')}</Text>
                    <Select
                        value={currency}
                        onChange={value => setCurrency(value)}
                        style={{ width: '100%', minHeight: 44 }}
                        options={[{ value: 'CRC', label: 'CRC (₡)' }, { value: 'USD', label: 'USD ($)' }]}
                    />
                </Col>
                <Col xs={12} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.total')}</Text>
                    <InputNumber min={0} precision={2} controls={false} value={total} onChange={value => setTotal(value)} style={{ width: '100%', minHeight: 44 }} />
                </Col>
                <Col xs={24} md={10}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.haciendaKey')}</Text>
                    <Input value={haciendaKey} onChange={e => setHaciendaKey(e.target.value)} maxLength={50} {...inputProps} />
                </Col>
                <Col xs={24} md={8}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.invuPo')}</Text>
                    <Input value={invuPo} onChange={e => setInvuPo(e.target.value)} maxLength={60} {...inputProps} />
                </Col>
                <Col xs={24} md={6}>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.newBill.inFolder')}</Text>
                    <Switch checked={inFolder} onChange={setInFolder} />
                </Col>
            </Row>
            <Input.TextArea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('payables.newBill.notes')} maxLength={1000} />
            <div>
                <Button
                    type="primary"
                    icon={<CheckOutlined />}
                    loading={saving}
                    disabled={!vendorId || !invoiceNumber.trim() || total === null || total <= 0 || saving}
                    style={{ minHeight: 48 }}
                    onClick={() => void handleSave()}
                >
                    {t('payables.newBill.save')}
                </Button>
            </div>
        </Space>
    );
};

// ---------------- Notas de crédito ----------------

interface CreditsTabProps {
    data: SharedData;
    today: string;
    onChanged: () => Promise<void>;
}

const CreditsTab: React.FC<CreditsTabProps> = ({ data, today, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [vendorId, setVendorId] = useState('');
    const [creditNumber, setCreditNumber] = useState('');
    const [issueDate, setIssueDate] = useState(today);
    const [amount, setAmount] = useState<number | null>(null);
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);
    const [applyTarget, setApplyTarget] = useState<VendorCredit | null>(null);

    const unapplied = data.credits.filter(c => c.bill_id === null);
    const money = (value: number, currency: Currency) => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);
    const vendorName = (id: string) => data.vendors.find(v => v.id === id)?.name ?? id;

    const handleSave = async () => {
        if (!vendorId || !creditNumber.trim() || amount === null || amount <= 0 || saving) return;
        setSaving(true);
        try {
            await createVendorCredit({
                client_id: clientId,
                vendor_id: vendorId,
                credit_number: creditNumber,
                issue_date: issueDate,
                amount,
                hacienda_key: null,
                notes,
            });
            message.success(t('payables.credits.saved'));
            setCreditNumber('');
            setAmount(null);
            setNotes('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const applyTo = async (billId: string | null) => {
        if (!applyTarget) return;
        try {
            await applyVendorCredit(applyTarget.id, billId);
            message.success(t('payables.credits.applyDone'));
            setApplyTarget(null);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        }
    };

    const applyOptions = applyTarget
        ? data.bills.filter(b => b.vendor_id === applyTarget.vendor_id && b.state !== 'anulada' && b.balance > 0).map(b => ({
            value: b.id,
            label: `${b.invoice_number} · ${money(b.balance, b.currency)}`,
        }))
        : [];

    return (
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            {unapplied.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    message={formatTranslation(t('payables.credits.unappliedWarning'), { count: unapplied.length })}
                />
            )}

            <Card size="small" title={t('payables.credits.new')}>
                <Row gutter={[12, 12]}>
                    <Col xs={24} md={8}>
                        <Select
                            value={vendorId || undefined}
                            onChange={value => setVendorId(value ?? '')}
                            placeholder={t('payables.filter.vendor')}
                            style={{ width: '100%', minHeight: 44 }}
                            options={data.vendors.map(v => ({ value: v.id, label: v.name }))}
                        />
                    </Col>
                    <Col xs={24} md={8}>
                        <Input value={creditNumber} onChange={e => setCreditNumber(e.target.value)} placeholder={t('payables.credits.number')} maxLength={60} {...inputProps} />
                    </Col>
                    <Col xs={12} md={4}>
                        <Input type="date" value={issueDate} max={today} onChange={e => setIssueDate(e.target.value || today)} {...inputProps} />
                    </Col>
                    <Col xs={12} md={4}>
                        <InputNumber min={0} precision={2} controls={false} value={amount} onChange={value => setAmount(value)} placeholder={t('payables.credits.amount')} style={{ width: '100%', minHeight: 44 }} />
                    </Col>
                </Row>
                <Input.TextArea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('payables.col.notes')} maxLength={1000} style={{ marginTop: 12 }} />
                <div style={{ marginTop: 12 }}>
                    <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        loading={saving}
                        disabled={!vendorId || !creditNumber.trim() || amount === null || amount <= 0 || saving}
                        style={{ minHeight: 48 }}
                        onClick={() => void handleSave()}
                    >
                        {t('payables.credits.save')}
                    </Button>
                </div>
            </Card>

            <Table<VendorCredit>
                rowKey="id"
                size="small"
                dataSource={data.credits}
                pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                columns={[
                    { title: t('payables.col.vendor'), key: 'vendor', render: (_, c) => <Text style={{ fontSize: 13 }}>{vendorName(c.vendor_id)}</Text> },
                    { title: t('payables.credits.number'), dataIndex: 'credit_number', key: 'number', render: (v: string) => <LongNumber value={v} /> },
                    { title: t('payables.credits.date'), dataIndex: 'issue_date', key: 'date', render: (v: string) => <Text style={{ fontSize: 13 }}>{formatDateLabel(v, language)}</Text> },
                    { title: t('payables.credits.amount'), key: 'amount', align: 'right', render: (_, c) => <Text strong style={{ fontSize: 13 }}>{money(c.amount, 'CRC')}</Text> },
                    {
                        title: t('payables.credits.apply'),
                        key: 'apply',
                        render: (_, c) => c.bill_id ? (
                            <Space>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {formatTranslation(t('payables.credits.applied'), {
                                        invoice: data.bills.find(b => b.id === c.bill_id)?.invoice_number ?? '—',
                                    })}
                                </Text>
                                <Button size="small" style={{ minHeight: 32 }} onClick={() => void applyVendorCredit(c.id, null).then(onChanged).catch(cause => message.error(t(payableErrorKey(cause))))}>
                                    {t('payables.credits.remove')}
                                </Button>
                            </Space>
                        ) : (
                            <Button size="small" style={{ minHeight: 32 }} onClick={() => setApplyTarget(c)}>
                                {t('payables.credits.apply')}
                            </Button>
                        ),
                    },
                ]}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
            />

            <Modal
                maskClosable={false}
                open={applyTarget !== null}
                title={t('payables.credits.pickBill')}
                onCancel={() => setApplyTarget(null)}
                footer={null}
                destroyOnHidden
            >
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    {applyOptions.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />
                    ) : applyOptions.map(option => (
                        <Button key={option.value} block style={{ minHeight: 44, textAlign: 'left' }} onClick={() => void applyTo(option.value as string)}>
                            {option.label}
                        </Button>
                    ))}
                </Space>
            </Modal>
        </Space>
    );
};

// ---------------- Historial ----------------

interface HistoryTabProps {
    data: SharedData;
    canManage: boolean;
    onChanged: () => Promise<void>;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({ data, canManage, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [month, setMonth] = useState(() => todayInCostaRica().slice(0, 7));
    const [vendorFilter, setVendorFilter] = useState('');
    const currentMonth = todayInCostaRica().slice(0, 7);
    const monthLabel = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(`${month}-15T12:00:00Z`));
    const [payments, setPayments] = useState<VendorPayment[]>([]);
    const [loading, setLoading] = useState(false);
    const [action, setAction] = useState<string | null>(null);
    const [reason, setReason] = useState('');
    const [acting, setActing] = useState(false);
    const [receiptCounts, setReceiptCounts] = useState<Record<string, number>>({});
    const [receiptsFor, setReceiptsFor] = useState<VendorPayment | null>(null);
    const [notifying, setNotifying] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ title: string; message: string; phone: string } | null>(null);

    const money = (value: number, currency: Currency) => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);
    const vendorName = (id: string) => data.vendors.find(v => v.id === id)?.name ?? id;

    const fromDay = `${month}-01`;
    const toDay = endOfMonth(fromDay);

    const closedBills = useMemo(
        () => data.bills.filter(b =>
            (b.state === 'pagada' || b.state === 'anulada')
            && b.issue_date >= fromDay && b.issue_date <= toDay
            && (!vendorFilter || b.vendor_id === vendorFilter)
        ),
        [data.bills, fromDay, toDay, vendorFilter]
    );

    const loadPayments = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            setPayments(await getVendorPayments(clientId, fromDay, toDay));
        } catch (cause) {
            console.error(cause);
            message.error(t('payables.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, fromDay, toDay, t]);

    useEffect(() => {
        void loadPayments();
    }, [loadPayments]);

    // Cuántos comprobantes tiene cada pago. Si falla, la tabla sigue sirviendo.
    const loadReceiptCounts = useCallback(async () => {
        if (!clientId || payments.length === 0) {
            setReceiptCounts({});
            return;
        }
        try {
            const receipts = await getReceipts(clientId, payments.map(payment => payment.id));
            const counts: Record<string, number> = {};
            for (const receipt of receipts) counts[receipt.payment_id] = (counts[receipt.payment_id] ?? 0) + 1;
            setReceiptCounts(counts);
        } catch (cause) {
            console.error(cause);
        }
    }, [clientId, payments]);

    useEffect(() => {
        void loadReceiptCounts();
    }, [loadReceiptCounts]);

    const runAction = async () => {
        if (!action || !reason.trim() || acting) return;
        setActing(true);
        try {
            await voidVendorPayment(action, reason.trim());
            message.success(t('payables.voidPaymentDone'));
            setAction(null);
            setReason('');
            await onChanged();
            await loadPayments();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    // Se dice QUÉ se anula: en la lista los botones quedan muy cerca.
    const actionPayment = payments.find(item => item.id === action);
    const actionTitle = actionPayment
        ? `${t('payables.voidPayment')} · ${vendorName(actionPayment.vendor_id)} · ${money(actionPayment.amount, 'CRC')}`
        : t('payables.voidPayment');

    const openNotice = async (payment: VendorPayment) => {
        if (!canNotifyPayment(payment) || notifying) return;
        setNotifying(payment.id);
        try {
            // Facturas del pago + saldo ACTUAL de cada una. Si algo falla, no
            // se muestra un mensaje incompleto.
            const [allocations, info] = await Promise.all([
                getVendorPaymentAllocations(payment.id),
                getVendorPaymentInfo(payment.vendor_id),
            ]);
            const billsById = Object.fromEntries(data.bills.map(bill => [bill.id, {
                id: bill.id,
                invoice_number: bill.invoice_number,
                issue_date: bill.issue_date,
                currency: bill.currency,
                balance: bill.balance,
            }]));
            const covered = noticeBillsFromHistory(allocations, billsById);
            const phone = info?.phone ?? '';
            setNotice({
                title: t('payables.notify.titleHistory'),
                phone,
                message: buildPaymentNotice({
                    restaurantName: activeClient?.name || 'SiwaFood',
                    vendorName: vendorName(payment.vendor_id),
                    paidDate: payment.paid_date,
                    method: payment.method,
                    reference: payment.reference,
                    bills: covered.bills,
                    currency: covered.currency,
                    formatMoney: (value, currency) => money(value, currency),
                    formatDate: iso => formatDateLabel(iso, language),
                }),
            });
        } catch (cause) {
            console.error(cause);
            message.error(t('payables.notify.loadFail'));
        } finally {
            setNotifying(null);
        }
    };

    const billColumns: ColumnsType<VendorBillRow> = [
        { title: t('payables.col.invoice'), key: 'invoice', render: (_, b) => <Text style={{ fontSize: 13 }}>{vendorName(b.vendor_id)} · <LongNumber value={b.invoice_number} /></Text> },
        { title: t('payables.col.issue'), dataIndex: 'issue_date', key: 'issue', render: (v: string) => <Text style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{formatDateLabel(v, language)}</Text> },
        { title: t('payables.col.total'), key: 'total', align: 'right', render: (_, b) => <Text style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{money(b.total, b.currency)}</Text> },
        { title: t('payables.col.state'), key: 'state', render: (_, b) => <Tag color={STATE_TAG_COLORS[b.state]}>{t(`payables.state.${b.state}` as TranslationKey)}</Tag> },
    ];

    const paymentColumns: ColumnsType<VendorPayment> = [
        { title: t('payables.col.vendor'), key: 'vendor', render: (_, p) => (
            <>
                <Text strong style={{ display: 'block', fontSize: 14 }}>{vendorName(p.vendor_id)}</Text>
                <Text type="secondary" style={{ fontSize: 13 }}>
                    {t(`payables.method.${p.method}` as TranslationKey)}{p.reference ? ` · ${p.reference}` : ''}
                </Text>
            </>
        ) },
        { title: t('payables.pay.date'), key: 'date', render: (_, p) => <Text style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{p.paid_date ? formatDateLabel(p.paid_date, language) : '—'}</Text> },
        { title: t('payables.col.total'), key: 'amount', align: 'right', render: (_, p) => <Text strong style={{ fontSize: 14, whiteSpace: 'nowrap' }}>{money(p.amount, 'CRC')}</Text> },
        {
            title: t('payables.receipt.title'), key: 'receipt', render: (_, p) => {
                const count = receiptCounts[p.id] ?? 0;
                if (count === 0 && (!canManage || p.voided_at)) return <Text type="secondary" style={{ fontSize: 13 }}>—</Text>;
                return (
                    <Button size="small" icon={<PaperClipOutlined />} onClick={() => setReceiptsFor(p)}>
                        {count > 0 ? formatTranslation(t('payables.receipt.view'), { count }) : t('payables.receipt.attachShort')}
                    </Button>
                );
            },
        },
        ...(canManage ? [{
            title: '', key: 'actions', render: (_: unknown, p: VendorPayment) => p.voided_at ? (
                <Tag color="default">{t('payables.state.anulada')}</Tag>
            ) : (
                <Space size={4}>
                    <Button
                        size="small"
                        icon={<WhatsAppOutlined />}
                        loading={notifying === p.id}
                        disabled={notifying !== null && notifying !== p.id}
                        style={{ minHeight: 32 }}
                        onClick={() => void openNotice(p)}
                    >
                        {t('payables.notify.action')}
                    </Button>
                    <VoidMenu label={t('payables.voidPayment')} onVoid={() => { setAction(p.id); setReason(''); }} />
                </Space>
            ),
        } as ColumnsType<VendorPayment>[number]] : []),
    ];

    return (
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <Button icon={<LeftOutlined />} aria-label={t('payables.history.prev')} onClick={() => setMonth(prev => shiftMonth(prev, -1))} />
                <Text strong style={{ minWidth: 150, textAlign: 'center', fontSize: 16 }}>{monthLabel}</Text>
                <Button
                    icon={<RightOutlined />}
                    aria-label={t('payables.history.next')}
                    disabled={month >= currentMonth}
                    onClick={() => setMonth(prev => shiftMonth(prev, 1))}
                />
                <Select
                    value={vendorFilter || undefined}
                    onChange={value => setVendorFilter(value ?? '')}
                    allowClear
                    placeholder={t('payables.filter.allVendors')}
                    style={{ minWidth: 220, minHeight: 44, flex: '1 1 220px', maxWidth: 340 }}
                    options={data.vendors.map(vendor => ({ value: vendor.id, label: vendor.name }))}
                />
            </div>

            <Card size="small" title={t('payables.history.payments')}>
                <Table<VendorPayment>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    columns={paymentColumns}
                    scroll={{ x: 'max-content' }}
                    dataSource={payments.filter(p => !vendorFilter || p.vendor_id === vendorFilter)}
                    pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
                />
            </Card>

            <Card size="small" title={t('payables.history.bills')}>
                <Table<VendorBillRow>
                    rowKey="id"
                    size="small"
                    columns={billColumns}
                    scroll={{ x: 'max-content' }}
                    dataSource={closedBills}
                    pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
                />
            </Card>

            <Modal
                maskClosable={false}
                open={action !== null}
                title={actionTitle}
                onOk={() => void runAction()}
                onCancel={() => setAction(null)}
                okText={t('payables.voidPayment')}
                okButtonProps={{ danger: true, loading: acting, disabled: !reason.trim() }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>{t('payables.voidReason')} *</Text>
                <Input.TextArea rows={3} value={reason} onChange={e => setReason(e.target.value)} maxLength={400} autoFocus />
            </Modal>

            {receiptsFor && (
                <ReceiptsModal
                    clientId={clientId}
                    paymentId={receiptsFor.id}
                    title={`${t('payables.receipt.title')} · ${vendorName(receiptsFor.vendor_id)} · ${money(receiptsFor.amount, 'CRC')}`}
                    canEdit={canManage && !receiptsFor.voided_at}
                    onClose={() => setReceiptsFor(null)}
                    onChanged={() => void loadReceiptCounts()}
                />
            )}

            <PaymentNoticeModal
                open={notice !== null}
                title={notice?.title ?? ''}
                messageText={notice?.message ?? ''}
                phone={notice?.phone ?? ''}
                onChange={value => setNotice(prev => (prev ? { ...prev, message: value } : prev))}
                onClose={() => setNotice(null)}
            />
        </Space>
    );
};

// ---------------- Proveedores ----------------

interface VendorsTabProps {
    vendors: Vendor[];
    onChanged: () => Promise<void>;
}

const VendorsTab: React.FC<VendorsTabProps> = ({ vendors, onChanged }) => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [editing, setEditing] = useState<Vendor | null>(null);
    const [draft, setDraft] = useState<Partial<Vendor>>({});
    const [paymentState, setPaymentState] = useState<PaymentInfoState<VendorPaymentInfoInput>>(() => idlePaymentInfo());
    const [saving, setSaving] = useState(false);
    const [creating, setCreating] = useState(false);
    const [newVendor, setNewVendor] = useState({ name: '', credit_days: 0 });

    const emptyPayment = (vendorId: string): VendorPaymentInfoInput => ({
        vendor_id: vendorId, method: 'transferencia', phone: '', email: '', sinpe: '', sinpe_name: '',
        bank: '', iban_crc: '', iban_usd: '', account_name: '', holder_id: '', notes: '',
    });

    const requestedVendorRef = useRef('');

    const loadPaymentInfo = useCallback(async (vendorId: string) => {
        requestedVendorRef.current = vendorId;
        setPaymentState(startPaymentInfo(vendorId));
        try {
            const info = await getVendorPaymentInfo(vendorId);
            // Respuesta tardía de otro proveedor: se ignora.
            if (!shouldApplyPaymentInfo(vendorId, requestedVendorRef.current)) return;
            setPaymentState(receivePaymentInfo(vendorId, info ? { ...info } : null));
        } catch (cause) {
            if (!shouldApplyPaymentInfo(vendorId, requestedVendorRef.current)) return;
            console.error(cause);
            setPaymentState(failPaymentInfo(vendorId));
        }
    }, []);

    const openEdit = (vendor: Vendor) => {
        setEditing(vendor);
        setDraft({ ...vendor });
        // Al abrir otro proveedor se limpia el estado anterior.
        setPaymentState(idlePaymentInfo());
        void loadPaymentInfo(vendor.id);
    };

    const handleCreate = async () => {
        if (!newVendor.name.trim() || creating) return;
        setCreating(true);
        try {
            await createVendor(clientId, { name: newVendor.name, credit_days: newVendor.credit_days });
            message.success(t('payables.vendors.saved'));
            setNewVendor({ name: '', credit_days: 0 });
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setCreating(false);
        }
    };

    const handleSave = async () => {
        if (!editing || saving) return;
        setSaving(true);
        try {
            await updateVendor(editing.id, {
                name: draft.name ?? editing.name,
                legal_name: draft.legal_name ?? '',
                tax_id: draft.tax_id ?? '',
                credit_days: draft.credit_days ?? 0,
                supplies: draft.supplies ?? '',
                contact: draft.contact ?? '',
                active: draft.active ?? true,
                notes: draft.notes ?? '',
            });
            // Si la carga de datos de pago falló, NO se guardan (pueden ser de otro).
            if (editing && canUsePaymentForm(paymentState, editing.id) && payment) {
                await saveVendorPaymentInfo(payment);
            }
            message.success(t('payables.vendors.saved'));
            setEditing(null);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const editingId = editing?.id ?? '';
    const paymentData = paymentInfoFor(paymentState, editingId);
    const payment = paymentData ?? (canUsePaymentForm(paymentState, editingId) && editing ? emptyPayment(editingId) : null);

    const missing = (() => {
        if (!payment) return [];
        const list: string[] = [];
        if (payment.method === 'transferencia' && !payment.iban_crc.trim() && !payment.iban_usd.trim()) list.push(t('payables.vendors.missingIban'));
        if (payment.method === 'sinpe' && !payment.sinpe.trim()) list.push(t('payables.vendors.missingSinpe'));
        return list;
    })();

    const field = (label: string, key: keyof Vendor) => (
        <Col xs={24} md={12}>
            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{label}</Text>
            <Input
                value={String(draft[key] ?? '')}
                onChange={e => setDraft(prev => ({ ...prev, [key]: e.target.value }))}
                maxLength={160}
                {...inputProps}
            />
        </Col>
    );

    const setPaymentField = (patch: Partial<VendorPaymentInfoInput>) => {
        if (!editing) return;
        setPaymentState(prev => {
            const base = paymentInfoFor(prev, editing.id) ?? emptyPayment(editing.id);
            return receivePaymentInfo(editing.id, { ...base, ...patch });
        });
    };

    const paymentField = (label: string, key: keyof VendorPaymentInfoInput) => (
        <Col xs={24} md={12}>
            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{label}</Text>
            <Input
                value={String(payment?.[key] ?? '')}
                onChange={e => setPaymentField({ [key]: e.target.value } as Partial<VendorPaymentInfoInput>)}
                maxLength={200}
                {...inputProps}
            />
        </Col>
    );

    return (
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <Card size="small" title={t('payables.vendors.add')}>
                <Space wrap>
                    <Input
                        value={newVendor.name}
                        onChange={e => setNewVendor(prev => ({ ...prev, name: e.target.value }))}
                        placeholder={t('payables.vendors.name')}
                        style={{ minWidth: 220, minHeight: 44 }}
                        maxLength={160}
                    />
                    <InputNumber
                        min={0}
                        max={365}
                        controls={false}
                        value={newVendor.credit_days}
                        onChange={value => setNewVendor(prev => ({ ...prev, credit_days: value ?? 0 }))}
                        style={{ minHeight: 44, width: 90 }}
                        aria-label={t('payables.vendors.creditDays')}
                    />
                    <Text type="secondary">{t('payables.vendors.creditDays')}</Text>
                    <Button type="primary" loading={creating} disabled={!newVendor.name.trim() || creating} style={{ minHeight: 44 }} onClick={() => void handleCreate()}>
                        {t('payables.vendors.add')}
                    </Button>
                </Space>
            </Card>

            <Table<Vendor>
                rowKey="id"
                size="small"
                dataSource={vendors}
                pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                columns={[
                    { title: t('payables.vendors.name'), key: 'name', render: (_, v) => <Text style={{ fontSize: 13 }}>{v.name}</Text> },
                    { title: t('payables.vendors.creditDays'), dataIndex: 'credit_days', key: 'credit', width: 110, render: (v: number) => <Text style={{ fontSize: 13 }}>{v}</Text> },
                    { title: t('payables.vendors.contact'), dataIndex: 'contact', key: 'contact', render: (v: string) => <Text style={{ fontSize: 13 }}>{v || '—'}</Text> },
                    {
                        title: t('payables.vendors.active'), key: 'active', width: 90,
                        render: (_, v) => <Tag color={v.active ? 'green' : 'default'}>{v.active ? t('payables.vendors.active') : t('payables.vendors.inactive')}</Tag>,
                    },
                    {
                        title: '', key: 'actions', width: 90,
                        render: (_, v) => <Button size="small" style={{ minHeight: 32 }} onClick={() => void openEdit(v)}>{t('waste.edit')}</Button>,
                    },
                ]}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
            />

            <Modal
                maskClosable={false}
                open={editing !== null}
                title={editing?.name}
                onOk={() => void handleSave()}
                onCancel={() => setEditing(null)}
                okText={t('payables.vendors.save')}
                okButtonProps={{ loading: saving }}
                cancelText={t('sales.history.close')}
                width={720}
            >
                <Row gutter={[12, 12]}>
                    {field(t('payables.vendors.name'), 'name')}
                    {field(t('payables.vendors.legalName'), 'legal_name')}
                    {field(t('payables.vendors.taxId'), 'tax_id')}
                    {field(t('payables.vendors.supplies'), 'supplies')}
                    {field(t('payables.vendors.contact'), 'contact')}
                    <Col xs={24} md={12}>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.vendors.creditDays')}</Text>
                        <InputNumber
                            min={0}
                            max={365}
                            controls={false}
                            value={draft.credit_days ?? 0}
                            onChange={value => setDraft(prev => ({ ...prev, credit_days: value ?? 0 }))}
                            style={{ width: '100%', minHeight: 44 }}
                        />
                    </Col>
                </Row>
                <Space style={{ marginTop: 8 }}>
                    <Switch checked={draft.active ?? true} onChange={value => setDraft(prev => ({ ...prev, active: value }))} />
                    <Text style={{ fontSize: 13 }}>{t('payables.vendors.active')}</Text>
                </Space>

                <Title level={5} style={{ marginTop: 16, marginBottom: 8 }}>{t('payables.vendors.paymentData')}</Title>
                {missing.length > 0 && (
                    <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 8 }}
                        message={formatTranslation(t('payables.vendors.missingData'), { fields: missing.join(', ') })}
                    />
                )}
                {isPaymentInfoLoading(paymentState, editingId) ? (
                    <Space>
                        <Spin size="small" />
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('payment.loading')}</Text>
                    </Space>
                ) : isPaymentInfoError(paymentState, editingId) ? (
                    <Alert
                        type="error"
                        showIcon
                        message={t('payment.loadFail')}
                        action={(
                            <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadPaymentInfo(editingId)}>
                                {t('payment.retry')}
                            </Button>
                        )}
                    />
                ) : payment && (
                    <Row gutter={[12, 12]}>
                        <Col xs={24} md={12}>
                            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.payment.method')}</Text>
                            <Select
                                value={payment.method}
                                onChange={value => setPaymentField({ method: value })}
                                style={{ width: '100%', minHeight: 44 }}
                                options={METHODS.map(m => ({ value: m, label: t(`payables.method.${m}` as TranslationKey) }))}
                            />
                        </Col>
                        {paymentField(t('payables.payment.phone'), 'phone')}
                        {paymentField(t('payables.payment.email'), 'email')}
                        {paymentField(t('payables.payment.sinpe'), 'sinpe')}
                        {paymentField(t('payables.payment.sinpeName'), 'sinpe_name')}
                        {paymentField(t('payables.payment.bank'), 'bank')}
                        {paymentField(t('payables.payment.ibanCrc'), 'iban_crc')}
                        {paymentField(t('payables.payment.ibanUsd'), 'iban_usd')}
                        {paymentField(t('payables.payment.accountName'), 'account_name')}
                        {paymentField(t('payables.payment.holderId'), 'holder_id')}
                    </Row>
                )}
            </Modal>
        </Space>
    );
};

// ---------------- Gastos fijos ----------------

interface ExpensesTabProps {
    data: SharedData;
    today: string;
    onChanged: () => Promise<void>;
}

export const ExpensesTab: React.FC<ExpensesTabProps> = ({ data, today, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [payTarget, setPayTarget] = useState<FixedExpense | null>(null);
    const [payAmount, setPayAmount] = useState<number | null>(null);
    const [payDate, setPayDate] = useState(today);
    const [payMethod, setPayMethod] = useState<PayMethod>('transferencia');
    const [reference, setReference] = useState('');
    const [saving, setSaving] = useState(false);
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState<{ concept: string; payee: string; currency: Currency; amount: number | null; frequency: FixedExpense['frequency'] }>({
        concept: '', payee: '', currency: 'CRC', amount: null, frequency: 'mensual',
    });

    const period = `${today.slice(0, 7)}-01`;
    const paidByExpense = useMemo(() => {
        const map = new Map<string, FixedExpensePayment>();
        data.expensePayments.forEach(payment => map.set(payment.expense_id, payment));
        return map;
    }, [data.expensePayments]);

    const handleAdd = async () => {
        if (!draft.concept.trim() || adding) return;
        setAdding(true);
        try {
            await createFixedExpense(clientId, {
                concept: draft.concept,
                payee: draft.payee,
                currency: draft.currency,
                amount: draft.amount,
                frequency: draft.frequency,
                pay_day: '',
                active: true,
                notes: '',
            });
            message.success(t('payables.expenses.saved'));
            setDraft({ concept: '', payee: '', currency: 'CRC', amount: null, frequency: 'mensual' });
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setAdding(false);
        }
    };

    const handlePay = async () => {
        if (!payTarget || saving) return;
        const amount = payAmount ?? payTarget.amount ?? 0;
        if (amount <= 0) return;
        setSaving(true);
        try {
            await registerFixedExpensePayment({
                client_id: clientId,
                expense_id: payTarget.id,
                period,
                paid_date: payDate,
                amount,
                method: payMethod,
                reference: reference.trim(),
                notes: '',
            });
            message.success(t('payables.expenses.paidDone'));
            setPayTarget(null);
            setPayAmount(null);
            setReference('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleDeletePayment = async (id: string) => {
        try {
            await deleteFixedExpensePayment(id);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        }
    };

    const money = (value: number, currency: Currency) => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);

    return (
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <Card size="small" title={t('payables.expenses.add')}>
                <Row gutter={[12, 12]}>
                    <Col xs={24} md={8}>
                        <Input value={draft.concept} onChange={e => setDraft(p => ({ ...p, concept: e.target.value }))} placeholder={t('payables.expenses.concept')} maxLength={160} {...inputProps} />
                    </Col>
                    <Col xs={24} md={6}>
                        <Input value={draft.payee} onChange={e => setDraft(p => ({ ...p, payee: e.target.value }))} placeholder={t('payables.expenses.payee')} maxLength={160} {...inputProps} />
                    </Col>
                    <Col xs={12} md={4}>
                        <Select
                            value={draft.currency}
                            onChange={value => setDraft(p => ({ ...p, currency: value }))}
                            style={{ width: '100%', minHeight: 44 }}
                            options={[{ value: 'CRC', label: 'CRC' }, { value: 'USD', label: 'USD' }]}
                        />
                    </Col>
                    <Col xs={12} md={4}>
                        <InputNumber min={0} precision={2} controls={false} value={draft.amount} onChange={value => setDraft(p => ({ ...p, amount: value }))} placeholder={t('payables.expenses.variable')} style={{ width: '100%', minHeight: 44 }} />
                    </Col>
                    <Col xs={24} md={2}>
                        <Button type="primary" loading={adding} disabled={!draft.concept.trim() || adding} style={{ minHeight: 44, width: '100%' }} onClick={() => void handleAdd()}>
                            +
                        </Button>
                    </Col>
                </Row>
            </Card>

            <Space direction="vertical" size={8} style={{ width: '100%' }}>
                {data.expenses.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />
                ) : data.expenses.map(expense => {
                    const paid = paidByExpense.get(expense.id);
                    return (
                        <Card key={expense.id} size="small" style={{ borderRadius: 10 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                                <div>
                                    <Text strong style={{ fontSize: 14 }}>{expense.concept}</Text>
                                    {expense.payee && <Text type="secondary" style={{ fontSize: 13, marginLeft: 8 }}>{expense.payee}</Text>}
                                    <div>
                                        <Text type="secondary" style={{ fontSize: 13 }}>
                                            {expense.amount === null ? t('payables.expenses.variable') : money(expense.amount, expense.currency)}
                                            {' · '}{t(`payables.expenses.freq.${expense.frequency}` as TranslationKey)}
                                        </Text>
                                    </div>
                                </div>
                                <Space wrap size={[6, 6]}>
                                    {paid ? (
                                        <>
                                            <Tag color="green">{t('payables.expenses.paid')} · {formatDateLabel(paid.paid_date, language)}</Tag>
                                            <Popconfirm
                                                title={formatTranslation(t('payables.expenses.deleteConfirm'), {
                                                    concept: expense.concept,
                                                    amount: money(paid.amount, expense.currency),
                                                    date: formatDateLabel(paid.paid_date, language),
                                                })}
                                                okText={t('payables.expenses.deletePayment')}
                                                cancelText={t('sales.history.close')}
                                                onConfirm={() => void handleDeletePayment(paid.id)}
                                            >
                                                <Button size="small" danger style={{ minHeight: 44 }}>
                                                    {t('payables.expenses.deletePayment')}
                                                </Button>
                                            </Popconfirm>
                                        </>
                                    ) : (
                                        <>
                                            <Tag>{t('payables.expenses.pending')}</Tag>
                                            <Button
                                                size="small"
                                                type="primary"
                                                style={{ minHeight: 36 }}
                                                onClick={() => {
                                                    setPayTarget(expense);
                                                    setPayAmount(expense.amount);
                                                    setPayDate(today);
                                                }}
                                            >
                                                {t('payables.expenses.registerPayment')}
                                            </Button>
                                        </>
                                    )}
                                </Space>
                            </div>
                        </Card>
                    );
                })}
            </Space>

            <Modal
                maskClosable={false}
                open={payTarget !== null}
                title={payTarget?.concept}
                onOk={() => void handlePay()}
                onCancel={() => setPayTarget(null)}
                okText={t('payables.expenses.registerPayment')}
                okButtonProps={{ loading: saving }}
                cancelText={t('sales.history.close')}
            >
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                    <div>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{t('payables.expenses.payAmount')}</Text>
                        <InputNumber min={0} precision={2} controls={false} value={payAmount} onChange={value => setPayAmount(value)} style={{ width: '100%', minHeight: 44 }} />
                    </div>
                    <Row gutter={[12, 12]}>
                        <Col xs={24} md={8}>
                            <Input type="date" value={payDate} max={today} onChange={e => setPayDate(e.target.value || today)} aria-label={t('payables.pay.date')} {...inputProps} />
                        </Col>
                        <Col xs={24} md={8}>
                            <Select
                                value={payMethod}
                                onChange={value => setPayMethod(value)}
                                style={{ width: '100%', minHeight: 44 }}
                                options={METHODS.map(m => ({ value: m, label: t(`payables.method.${m}` as TranslationKey) }))}
                            />
                        </Col>
                        <Col xs={24} md={8}>
                            <Input value={reference} onChange={e => setReference(e.target.value)} placeholder={t('payables.pay.reference')} maxLength={120} {...inputProps} />
                        </Col>
                    </Row>
                </Space>
            </Modal>
        </Space>
    );
};

// ---------------- Impresión del estado de cuenta ----------------

interface StatementPrintViewProps {
    vendorName: string;
    rows: VendorBillRow[];
}

const StatementPrintView: React.FC<StatementPrintViewProps> = ({ vendorName, rows }) => {
    const { t, language } = useLanguage();
    const money = (value: number, currency: Currency) => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);

    return (
        <div className="print-only" style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: 20 }}>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>
                {formatTranslation(t('payables.statement.title'), { vendor: vendorName })}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                    <tr>
                        {[t('payables.col.invoice'), t('payables.col.issue'), t('payables.col.due'), t('payables.col.total'), t('payables.col.paid'), t('payables.col.balance'), t('payables.col.state')].map(header => (
                            <th key={header} style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'left' }}>{header}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map(row => (
                        <tr key={row.id}>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{row.invoice_number}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{row.issue_date}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{row.due_date}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{money(row.total, row.currency)}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{money(row.paid, row.currency)}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{money(row.balance, row.currency)}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>
                                {t(`payables.state.${row.state}` as TranslationKey)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

export default Payables;
