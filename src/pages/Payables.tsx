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
    theme,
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
import { addDays, parseISODate } from '../domain/personal/week';
import { endOfMonth, todayInCostaRica } from '../domain/ventas/periods';
import { allocateToOldest } from '../domain/cxp/allocate';
import { billPayState, buildPayPlan } from '../domain/cxp/payPlan';
import { recalculateDueDate } from '../domain/cxp/dueDate';
import { OPEN_BILL_STATES, buildPayablesSummary } from '../domain/cxp/summary';
import { dueKey, fullAmounts, openVendorGroups, readableBillNumber, shiftMonth, summarizeSelection } from '../domain/cxp/openList';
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
import InboxPanel from '../components/payables/InboxPanel';
import PaymentNoticeModal from '../components/payables/PaymentNoticeModal';
import PaySummary from '../components/payables/PaySummary';
import { TONE } from '../components/comisiones/tones';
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

/** Lo que casi no se usa va detrás de "⋯": no se toca sin querer. */
const MoreMenu: React.FC<{ fullNumber?: string; voidLabel?: string; onVoid?: () => void }> = ({ fullNumber, voidLabel, onVoid }) => {
    const { t } = useLanguage();
    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t('payables.pay.copied'));
        } catch {
            message.error(t('payables.errors.generic'));
        }
    };
    const items = [
        ...(fullNumber ? [{
            key: 'number',
            label: <>{t('payables.copyNumber')}<br /><Text type="secondary" style={{ fontSize: 13 }}>{fullNumber}</Text></>,
            onClick: () => void copy(fullNumber),
        }] : []),
        ...(onVoid ? [{ key: 'void', danger: true, label: voidLabel, onClick: onVoid, style: { minHeight: 44 } }] : []),
    ];
    if (items.length === 0) return <span />;
    return (
        <Dropdown trigger={['click']} placement="bottomRight" menu={{ items }}>
            <Button type="text" icon={<EllipsisOutlined />} aria-label={t('payables.more')} style={{ minWidth: 44, minHeight: 44 }} />
        </Dropdown>
    );
};

/** "4 dic"; el año solo si no es el actual. */
const shortDate = (iso: string, language: 'en' | 'es'): string => {
    const date = parseISODate(iso);
    return new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', {
        day: 'numeric', month: 'short', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    }).format(date);
};

/** Vencimiento con punto de color: el texto queda negro para que se lea la lista. */
const DueCell: React.FC<{ bill: VendorBillRow; inline?: boolean }> = ({ bill, inline }) => {
    const { t, language } = useLanguage();
    const { token } = theme.useToken();
    const color = bill.state === 'vencida' ? token.colorErrorActive : bill.state === 'vence_pronto' ? token.colorWarning : '#CBD5E1';
    const label = formatTranslation(t(`payables.due.${dueKey(bill.days_left)}` as TranslationKey), { days: Math.abs(bill.days_left) });
    return (
        <span style={{ display: 'inline-flex', gap: 10, minWidth: 0 }}>
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: color, flex: 'none', marginTop: 7 }} />
            <span>
                <Text style={{ fontSize: 14 }}>{label}</Text>
                {!inline && <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{shortDate(bill.due_date, language)}</Text>}
            </span>
        </span>
    );
};

const headCell: React.CSSProperties = { fontSize: 13 };
const amountCell: React.CSSProperties = { textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
/** En pantallas anchas el monto no se aleja de su factura. */
const contentWidth: React.CSSProperties = { width: '100%', maxWidth: 1120 };

/** Barra fija abajo; en tableta parada queda encima del menú. Va fuera de un Space. */
const StickyBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const mobileNav = Grid.useBreakpoint().lg === false;
    return (
        <div
            style={{
                position: 'sticky', bottom: mobileNav ? 64 : 0, zIndex: 5, marginTop: 16, padding: '12px 20px',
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

    // Al volver de Pagar, la lista queda donde estaba.
    const openScrollRef = useRef(0);
    const changeTab = (key: string) => {
        setActiveTab(key);
        if (key === 'open' && openScrollRef.current > 0) {
            const top = openScrollRef.current;
            openScrollRef.current = 0;
            requestAnimationFrame(() => window.scrollTo(0, top));
        }
    };

    // Abre Pagar con el proveedor elegido y, si se marcaron facturas, con su
    // monto completo. `key` cambia en cada toque: sin eso, volver a tocar el
    // mismo proveedor dejaba el que se había elegido a mano.
    const startPaymentFor = (vendorId: string, billIds: string[] = []) => {
        openScrollRef.current = window.scrollY;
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
                    <Tabs activeKey={activeTab} onChange={changeTab} items={tabItems} />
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
    const { activeClient } = useClient();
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
    const screens = Grid.useBreakpoint();
    const narrow = screens.md === false;
    const wide = screens.lg === true;
    const { token } = theme.useToken();
    // Saldo real de cada proveedor, sin filtros: para decirlo cuando se filtra
    // y para que el estado de cuenta salga siempre completo.
    const allGroups = useMemo(
        () => new Map(openVendorGroups(data.bills).map(group => [`${group.currency}|${group.vendorId}`, group])),
        [data.bills]
    );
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

    const card = (label: string, crc: number, usd: number, tone: { color: string; background: string }) => (
        <Card size="small" style={{ borderRadius: 12, height: '100%', background: tone.background, borderColor: tone.background }} styles={{ body: { padding: narrow ? '12px 10px' : '16px 18px' } }}>
            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 4, color: tone.color }}>{label}</Text>
            <Text strong style={{ display: 'block', fontSize: wide ? 25 : 17, fontWeight: 800, lineHeight: 1.3, color: tone.color, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {formatMoney(crc, 'crc', language)}
            </Text>
            {usd > 0 && (
                <Text strong style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(usd, 'usd', language)}
                </Text>
            )}
        </Card>
    );

    const columns = `${canSelect ? '44px ' : ''}minmax(0, 1fr) 100px 190px 150px 44px`;
    const vendorNames = new Set(selectedBills.map(row => row.vendor_name));
    const approveButton = (
        <Button icon={<CheckOutlined />} loading={acting} onClick={selection.toApprove.length > 1 ? undefined : () => void run(true)}>
            {t('payables.approve')} ({selection.toApprove.length})
            {(approveTotalLabel !== selectedTotalLabel) && ` · ${approveTotalLabel}`}
        </Button>
    );

    return (
        <div style={contentWidth}>
            {canManage && activeClient && <InboxPanel clientId={activeClient.id} onAdded={onChanged} />}
            <Row gutter={[16, 12]}>
                <Col xs={12} md={6}>{card(t('payables.card.balance'), summary.CRC.balance, summary.USD.balance, TONE.money)}</Col>
                <Col xs={12} md={6}>{card(t('payables.card.overdue'), summary.CRC.overdue, summary.USD.overdue, summary.CRC.overdue + summary.USD.overdue > 0 ? TONE.late : TONE.muted)}</Col>
                <Col xs={12} md={6}>{card(t('payables.card.dueSoon'), summary.CRC.dueSoon, summary.USD.dueSoon, summary.CRC.dueSoon + summary.USD.dueSoon > 0 ? TONE.warn : TONE.muted)}</Col>
                <Col xs={12} md={6}>{card(t('payables.card.approved'), summary.CRC.approved, summary.USD.approved, summary.CRC.approved + summary.USD.approved > 0 ? TONE.paid : TONE.muted)}</Col>
            </Row>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, margin: '24px 0 16px' }}>
                <Segmented
                    block={narrow}
                    size="large"
                    style={{ background: '#E3E7ED', ...(narrow ? { width: '100%' } : {}) }}
                    value={stateFilter}
                    onChange={value => { setStateFilter(value as BillState | ''); setSelected([]); }}
                    options={[
                        { value: '', label: <span style={{ fontSize: narrow ? 14 : 15 }}>{t('payables.filter.all')}</span> },
                        ...(['vencida', 'vence_pronto', 'por_vencer'] as BillState[]).map(state => ({
                            value: state,
                            label: (
                                <span style={{ fontSize: narrow ? 14 : 15 }}>
                                    {t(`payables.filter.${state}${narrow && state !== 'vencida' ? '.short' : ''}` as TranslationKey)}
                                </span>
                            ),
                        })),
                    ]}
                />
                <Select
                    value={vendorFilter || undefined}
                    onChange={value => { setVendorFilter(value ?? ''); setSelected([]); }}
                    allowClear
                    placeholder={t('payables.filter.allVendors')}
                    style={{ minHeight: 44, width: narrow ? '100%' : 280 }}
                    options={vendorOptions}
                />
            </div>

            {groups.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.openEmpty')} />
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: narrow ? 12 : 16 }}>
                    {groups.map(group => {
                        const groupKey = `${group.currency}|${group.vendorId}`;
                        const open = toggled[groupKey] ?? groups.length === 1;
                        const ids = group.rows.map(row => row.id);
                        const checkedCount = ids.filter(id => selected.includes(id)).length;
                        const all = allGroups.get(groupKey) ?? group;
                        const statement = { vendorName: group.vendorName, rows: all.rows };
                        const groupBalance = (
                            <span style={{ ...amountCell, textAlign: narrow ? 'left' : 'right' }}>
                                <Text strong style={{ display: 'block', fontSize: 17 }}>{money(group.balance, group.currency)}</Text>
                                {all.count !== group.count && (
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {formatTranslation(t('payables.ofBalance'), { total: money(all.balance, group.currency) })}
                                    </Text>
                                )}
                            </span>
                        );
                        return (
                            <Card key={groupKey} size="small" style={{ borderRadius: 12 }} styles={{ body: { padding: 0 } }}>
                                {/* Abierto queda fijo arriba: siempre se ve de quién son las facturas. */}
                                <div
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: narrow ? 4 : 16, minHeight: 80,
                                        padding: narrow ? '10px 12px 10px 4px' : '10px 20px 10px 12px', background: '#fff', borderRadius: 12,
                                        ...(open ? { position: 'sticky', top: 0, zIndex: 4 } : {}),
                                    }}
                                >
                                    {canSelect && (
                                        <Checkbox
                                            aria-label={formatTranslation(t('payables.selectVendor'), { vendor: group.vendorName })}
                                            checked={checkedCount === ids.length}
                                            indeterminate={checkedCount > 0 && checkedCount < ids.length}
                                            onChange={event => {
                                                toggleRows(ids, event.target.checked);
                                                // Nunca se marcan facturas sin que se vean.
                                                if (event.target.checked) setToggled(prev => ({ ...prev, [groupKey]: true }));
                                            }}
                                            style={{ padding: 11 }}
                                        />
                                    )}
                                    <button
                                        type="button"
                                        aria-expanded={open}
                                        onClick={event => {
                                            const box = event.currentTarget.closest('.ant-card');
                                            setToggled(prev => ({ ...prev, [groupKey]: !open }));
                                            if (open && box && box.getBoundingClientRect().top < 0) {
                                                requestAnimationFrame(() => box.scrollIntoView({ block: 'start' }));
                                            }
                                        }}
                                        style={{
                                            flex: 1, minWidth: 0, minHeight: 60, padding: 0, border: 0, background: 'none', cursor: 'pointer',
                                            display: 'flex', alignItems: 'center', gap: 16, textAlign: 'left', font: 'inherit', color: 'inherit',
                                        }}
                                    >
                                        <span style={{ flex: 1, minWidth: 0 }}>
                                            <Text strong style={{ display: 'block', fontSize: 17, lineHeight: 1.4 }}>{group.vendorName}</Text>
                                            <Text type="secondary" style={{ display: 'block', fontSize: 14 }}>
                                                {formatTranslation(t(group.count === 1 ? 'payables.group.one' : 'payables.group.many'), { count: group.count })}
                                                {group.count === 1 ? (
                                                    <> · <span style={{ color: group.overdueCount > 0 ? token.colorErrorActive : undefined }}>{dueText(group.daysLeft)}</span></>
                                                ) : (
                                                    <>
                                                        {group.overdueCount > 0 && (
                                                            <> · <span style={{ color: token.colorErrorActive }}>
                                                                {group.overdueCount === group.count
                                                                    ? t('payables.group.overdueAll')
                                                                    : formatTranslation(t(group.overdueCount === 1 ? 'payables.group.overdueOne' : 'payables.group.overdue'), { count: group.overdueCount })}
                                                            </span></>
                                                        )}
                                                        {!narrow && <> · {formatTranslation(t('payables.group.first'), { due: dueText(group.daysLeft) })}</>}
                                                    </>
                                                )}
                                            </Text>
                                            {narrow && groupBalance}
                                        </span>
                                        {!narrow && groupBalance}
                                        {open ? <DownOutlined /> : <RightOutlined />}
                                    </button>
                                    {canManage && !narrow && (
                                        <Button style={{ minWidth: 88, minHeight: 44 }} onClick={() => onPayVendor(group.vendorId)}>{t('payables.tab.pay')}</Button>
                                    )}
                                </div>

                                {open && (
                                    <div style={{ padding: narrow ? '0 12px 12px 4px' : '0 20px 16px 12px' }}>
                                        <Space wrap size={[8, 8]} style={{ padding: narrow ? '0 0 12px 8px' : `0 0 12px ${canSelect ? 60 : 0}px` }}>
                                            {canManage && narrow && (
                                                <Button onClick={() => onPayVendor(group.vendorId)}>{t('payables.tab.pay')}</Button>
                                            )}
                                            <Button icon={<WhatsAppOutlined />} onClick={() => onCopyStatement(statement)}>{t('payables.statement.whatsapp')}</Button>
                                            <Button icon={<PrinterOutlined />} onClick={() => onPrintStatement(statement)}>{t('payables.statement.print')}</Button>
                                        </Space>
                                        {!narrow && (
                                            <div style={{ display: 'grid', gridTemplateColumns: columns, columnGap: 16, alignItems: 'center', minHeight: 40 }}>
                                                {canSelect && <span />}
                                                <Text type="secondary" style={headCell}>{t('payables.col.invoice')}</Text>
                                                <Text type="secondary" style={headCell}>{t('payables.col.issue')}</Text>
                                                <Text type="secondary" style={{ ...headCell, paddingLeft: 18 }}>{t('payables.col.due')}</Text>
                                                <Text type="secondary" style={{ ...headCell, textAlign: 'right' }}>{t('payables.col.balance')}</Text>
                                                <span />
                                            </div>
                                        )}
                                        {group.rows.map(row => {
                                            const checked = selected.includes(row.id);
                                            const number = readableBillNumber(row.invoice_number);
                                            const canVoid = canManage && row.paid === 0 && row.credits === 0;
                                            const amount = (
                                                <span style={amountCell}>
                                                    <Text strong style={{ fontSize: 16 }}>{money(row.balance, row.currency)}</Text>
                                                    {(row.paid !== 0 || row.credits !== 0) && (
                                                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                                            {formatTranslation(t('payables.ofTotal'), { total: money(row.total, row.currency) })}
                                                        </Text>
                                                    )}
                                                </span>
                                            );
                                            const extra = (
                                                <>
                                                    {row.approved_at && (
                                                        <Text type="success" style={{ display: 'block', fontSize: 13 }}>
                                                            {formatTranslation(t('payables.approved'), { name: row.approved_by_name || '—' })}
                                                        </Text>
                                                    )}
                                                    {row.notes && <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{row.notes}</Text>}
                                                </>
                                            );
                                            return (
                                                <div
                                                    key={row.id}
                                                    // Todo el renglón marca, menos la casilla (ya lo hace) y el menú.
                                                    onClick={event => {
                                                        const target = event.target as HTMLElement;
                                                        if (!canSelect || !event.currentTarget.contains(target) || target.closest('button, label')) return;
                                                        toggleRows([row.id], !checked);
                                                    }}
                                                    style={{
                                                        display: 'grid', alignItems: 'center', columnGap: narrow ? 4 : 16,
                                                        gridTemplateColumns: narrow ? `${canSelect ? '44px ' : ''}minmax(0, 1fr) 44px` : columns,
                                                        minHeight: narrow ? 76 : 68, padding: '10px 0', borderTop: '1px solid #EEF1F5',
                                                        background: checked ? token.colorPrimaryBg : undefined, cursor: canSelect ? 'pointer' : undefined,
                                                    }}
                                                >
                                                    {canSelect && (
                                                        <Checkbox
                                                            aria-label={row.invoice_number}
                                                            checked={checked}
                                                            onChange={event => toggleRows([row.id], event.target.checked)}
                                                            style={{ padding: 11 }}
                                                        />
                                                    )}
                                                    {narrow ? (
                                                        <div style={{ minWidth: 0 }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                                                                <Text strong style={{ fontSize: 15 }}>{number}</Text>
                                                                {amount}
                                                            </div>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
                                                                <DueCell bill={row} inline />
                                                                <Text type="secondary" style={{ fontSize: 13 }}>{shortDate(row.issue_date, language)}</Text>
                                                            </div>
                                                            {extra}
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <Text strong style={{ fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>{number}</Text>
                                                            <Text style={{ fontSize: 14 }}>{shortDate(row.issue_date, language)}</Text>
                                                            <DueCell bill={row} />
                                                            {amount}
                                                        </>
                                                    )}
                                                    <MoreMenu
                                                        fullNumber={number === row.invoice_number ? undefined : row.invoice_number}
                                                        voidLabel={t('payables.void')}
                                                        onVoid={canVoid ? () => { setVoidTarget(row); setVoidReason(''); } : undefined}
                                                    />
                                                    {/* La nota va debajo, a lo ancho: en la columna de Factura quedaba apretada. */}
                                                    {!narrow && (row.approved_at || row.notes) && (
                                                        <div style={{ gridColumn: canSelect ? '2 / -2' : '1 / -2' }}>{extra}</div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </Card>
                        );
                    })}
                </div>
            )}

            {selectedBills.length > 0 && (
                <StickyBar>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, ...(narrow ? { width: '100%' } : {}) }}>
                        <span>
                            {vendorNames.size === 1 && <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{selectedBills[0].vendor_name}</Text>}
                            <Text strong style={{ fontSize: 17 }}>
                                {formatTranslation(t(selectedBills.length === 1 ? 'payables.group.one' : 'payables.group.many'), { count: selectedBills.length })}
                                {' · '}{selectedTotalLabel}
                            </Text>
                        </span>
                        <Button type="link" onClick={() => setSelected([])}>{t('payables.clearSelection')}</Button>
                    </div>
                    <Space wrap>
                        {canApprove && selection.toUnapprove.length === selectedBills.length && (
                            <Button disabled={acting} onClick={() => void run(false)}>
                                {t('payables.unapprove')} ({selection.toUnapprove.length})
                            </Button>
                        )}
                        {canApprove && selection.toApprove.length > 1 && (
                            <Popconfirm
                                title={formatTranslation(t('payables.approveConfirm'), { count: selection.toApprove.length, amount: approveTotalLabel })}
                                okText={t('payables.approve')}
                                cancelText={t('payables.pay.confirmBack')}
                                onConfirm={() => void run(true)}
                            >
                                {approveButton}
                            </Popconfirm>
                        )}
                        {canApprove && selection.toApprove.length === 1 && approveButton}
                        {canManage && (
                            <Button
                                type="primary"
                                disabled={!selection.payVendorId}
                                onClick={() => onPayVendor(selection.payVendorId ?? '', selectedBills.map(row => row.id))}
                            >
                                {t('payables.paySelected')}
                            </Button>
                        )}
                    </Space>
                    {(canManage && !selection.payVendorId) || (canApprove && selection.ownCount > 0) ? (
                        <div style={{ width: '100%' }}>
                            {canManage && !selection.payVendorId && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{t('payables.payOneVendor')}</Text>
                            )}
                            {canApprove && selection.ownCount > 0 && (
                                <Text type="warning" style={{ display: 'block', fontSize: 13 }}>
                                    {formatTranslation(t('payables.ownSelected'), { count: selection.ownCount })}
                                </Text>
                            )}
                        </div>
                    ) : null}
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
        </div>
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
    const narrow = Grid.useBreakpoint().md === false;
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
            // Las que vienen marcadas de Por pagar, arriba; el resto por emisión.
            .sort((a, b) => Number(initialBillIds?.includes(b.id) ?? false) - Number(initialBillIds?.includes(a.id) ?? false)
                || a.issue_date.localeCompare(b.issue_date) || a.due_date.localeCompare(b.due_date)),
        [data.bills, vendorId, initialBillIds]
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

    const sameCurrency = openBills.filter(bill => bill.currency === currency);
    const overdueBills = sameCurrency.filter(bill => bill.state === 'vencida');
    const sumOf = (bills: VendorBillRow[]) => round2(bills.reduce((sum, bill) => sum + bill.balance, 0));
    const plan = buildPayPlan(sameCurrency, amounts);
    /** Lo escrito en el campo grande que no cabe en las facturas. */
    const leftover = bulk === null ? 0 : Math.max(0, round2(bulk - plan.owed));

    // El monto se reparte mientras se escribe, de la más vieja a la más nueva.
    const spread = (value: number | null) => {
        setBulk(value);
        const { allocations } = allocateToOldest(value ?? 0, sameCurrency);
        setAmounts(Object.fromEntries(allocations.map(item => [item.bill_id, item.amount])));
    };
    // Al tocar una factura manda la factura: el campo grande muestra la suma.
    const setBillAmount = (billId: string, value: number | null) => {
        setBulk(null);
        setAmounts(prev => ({ ...prev, [billId]: value }));
    };
    const fillWith = (bills: VendorBillRow[]) => {
        setBulk(null);
        setAmounts(fullAmounts(bills, bills.map(bill => bill.id)));
    };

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
        <div style={contentWidth}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Select
                value={vendorId || undefined}
                onChange={value => { prefillRef.current = {}; setVendorId(value ?? ''); }}
                placeholder={t('payables.filter.vendor')}
                size="large"
                style={{ width: '100%', maxWidth: 480, minHeight: 48 }}
                options={payVendorOptions}
            />
            <Text type="secondary" style={{ fontSize: 14 }}>{t('payables.pay.noteOnly')}</Text>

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
                        <Card size="small" title={t('payables.vendors.paymentData')} style={{ borderRadius: 12 }}>
                            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                                {paymentRows.map(row => (
                                    <div
                                        key={row.label}
                                        style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', background: '#F6F8FB', borderRadius: 10, padding: '6px 6px 6px 12px' }}
                                    >
                                        <span style={{ minWidth: 0 }}>
                                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{row.label}</Text>
                                            <Text strong style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{row.value}</Text>
                                        </span>
                                        <Button
                                            type="text"
                                            icon={<CopyOutlined />}
                                            aria-label={`${t('payables.pay.copy')} ${row.label}`}
                                            title={t('payables.pay.copy')}
                                            style={{ minWidth: 44, minHeight: 44, flex: 'none' }}
                                            onClick={() => void copyValue(row.value)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </Card>
                    ) : (
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.vendors.noPaymentData')}</Text>
                    )}

                    {openBills.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.pay.noOpen')} />
                    ) : (
                        <>
                            <PaySummary
                                plan={plan}
                                amount={bulk ?? (plan.paying > 0 ? plan.paying : null)}
                                leftover={leftover}
                                symbol={currency === 'USD' ? '$' : '₡'}
                                narrow={narrow}
                                money={value => money(value, currency)}
                                onAmount={spread}
                                overdue={overdueBills.length > 0 ? { count: overdueBills.length, total: sumOf(overdueBills) } : null}
                                all={{ count: sameCurrency.length, total: plan.owed }}
                                onOverdue={() => fillWith(overdueBills)}
                                onAll={() => fillWith(sameCurrency)}
                                onClear={() => { setBulk(null); setAmounts({}); }}
                            />

                            <div style={{ background: '#fff', border: '1px solid #E3E7ED', borderRadius: 12, overflow: 'hidden' }}>
                                {openBills.map((bill, index) => {
                                    const state = billPayState(bill.balance, amounts[bill.id]);
                                    const tone = state === 'full' ? TONE.paid : state === 'partial' ? TONE.warn : null;
                                    return (
                                        <div
                                            key={bill.id}
                                            style={{
                                                display: 'grid', alignItems: 'center', gap: narrow ? 8 : 16, minHeight: 72,
                                                padding: narrow ? '12px 14px 12px 10px' : '10px 20px 10px 16px',
                                                gridTemplateColumns: narrow ? 'minmax(0, 1fr) auto' : 'minmax(72px, 1fr) 165px minmax(150px, 220px) minmax(120px, 150px) 80px',
                                                borderTop: index === 0 ? undefined : '1px solid #E3E7ED',
                                                borderLeft: `5px solid ${tone?.color ?? 'transparent'}`,
                                                background: tone?.background,
                                            }}
                                        >
                                            <div style={{ minWidth: 0 }}>
                                                <Text strong style={{ fontSize: 17, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{readableBillNumber(bill.invoice_number)}</Text>
                                                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>{shortDate(bill.issue_date, language)}</Text>
                                                {narrow && <DueCell bill={bill} inline />}
                                            </div>
                                            {!narrow && <DueCell bill={bill} />}
                                            <div style={amountCell}>
                                                <Text strong style={{ display: 'block', fontSize: 20 }}>{money(bill.balance, bill.currency)}</Text>
                                                {tone && (
                                                    <span style={{ fontSize: 14, fontWeight: 600, color: tone.color }}>
                                                        {state === 'full'
                                                            ? <><CheckOutlined /> {t('payables.pay.settled')}</>
                                                            : formatTranslation(t('payables.pay.leaves'), { amount: money(round2(bill.balance - (amounts[bill.id] ?? 0)), bill.currency) })}
                                                    </span>
                                                )}
                                            </div>
                                            <InputNumber
                                                min={0}
                                                max={bill.balance}
                                                precision={2}
                                                controls={false}
                                                value={amounts[bill.id] ?? null}
                                                onChange={value => setBillAmount(bill.id, value)}
                                                style={{ width: '100%' }}
                                                styles={{ input: { height: 44, fontSize: 17, fontWeight: 600, textAlign: 'right' } }}
                                                placeholder="—"
                                                aria-label={bill.invoice_number}
                                            />
                                            <Button
                                                style={{ minHeight: 44 }}
                                                onClick={() => setBillAmount(bill.id, state === 'full' ? null : bill.balance)}
                                            >
                                                {t(state === 'full' ? 'payables.pay.remove' : 'payables.pay.full')}
                                            </Button>
                                        </div>
                                    );
                                })}
                            </div>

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
                <span>
                    <Text strong style={{ display: 'block', fontSize: narrow ? 20 : 26, lineHeight: 1.2, color: totalToPay > 0 ? TONE.money.color : undefined }}>
                        {t('payables.pay.total')}: {money(totalToPay, currency)}
                    </Text>
                    {totalToPay > 0 && !mixedCurrency && (
                        <Text style={{ fontSize: 15 }}>{t('payables.pay.left')}: {money(plan.left, currency)}</Text>
                    )}
                </span>
                <Button
                    size="large"
                    type="primary"
                    icon={<CheckOutlined />}
                    loading={saving}
                    disabled={totalToPay <= 0 || saving || mixedCurrency || leftover > 0}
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
        </div>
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
                    <MoreMenu voidLabel={t('payables.voidPayment')} onVoid={() => { setAction(p.id); setReason(''); }} />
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
