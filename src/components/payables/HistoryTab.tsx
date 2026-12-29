import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Empty, Grid, Input, Segmented, Select, Spin, message } from 'antd';
import { LeftOutlined, PrinterOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
    closedBills, depositTotals, filterDeposits, groupByDay, groupDeposits, methodBars, monthBars, paymentFileName,
    searchClosedBills, searchDeposits, vendorBars,
    type ClosedBill, type Deposit, type PaymentAllocation, type Totals,
} from '../../domain/cxp/history';
import { shiftMonth } from '../../domain/cxp/openList';
import { buildPaymentNotice, noticeBillsFromHistory } from '../../domain/cxp/paymentNotice';
import { endOfMonth, todayInCostaRica } from '../../domain/ventas/periods';
import { getVendorAllocations, getVendorPaymentInfo, getVendorPayments } from '../../services/payables';
import { getReceiptFiles, getReceipts } from '../../services/paymentReceipts';
import type { TranslationKey } from '../../i18n/translations';
import type { Currency, PayMethod, Vendor, VendorBillRow, VendorPayment } from '../../types';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { TONE } from '../comisiones/tones';
import DepositCard from './DepositCard';
import HistorySummary from './HistorySummary';
import { METHOD_TONE } from './historyTones';
import LongNumber from './LongNumber';
import PaymentFileModal, { type PaymentFileTarget } from './PaymentFileModal';
import PaymentNoticeModal from './PaymentNoticeModal';
import ReceiptsModal from './ReceiptsModal';
import VoidDepositModal from './VoidDepositModal';

const FIRST_DAY = '2000-01-01';
const PAGE = 40;

export interface HistoryTabProps {
    data: { vendors: Vendor[]; bills: VendorBillRow[] };
    canManage: boolean;
    onChanged: () => Promise<void>;
}

interface Loaded {
    payments: VendorPayment[];
    allocations: PaymentAllocation[];
}

const HistoryTab: React.FC<HistoryTabProps> = ({ data, canManage, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const screens = Grid.useBreakpoint();
    const narrow = screens.md === false;
    const wide = screens.xl === true;
    const currentMonth = todayInCostaRica().slice(0, 7);

    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [failed, setFailed] = useState(false);
    const [receiptCounts, setReceiptCounts] = useState<Record<string, number> | null>(null);
    const requestRef = useRef(0);

    const [view, setView] = useState<'payments' | 'bills'>('payments');
    const [month, setMonth] = useState(currentMonth);
    const [vendorId, setVendorId] = useState('');
    const [method, setMethod] = useState<PayMethod | ''>('');
    const [missingOn, setMissingOn] = useState(false);
    const [query, setQuery] = useState('');
    const [currency, setCurrency] = useState<Currency>('CRC');
    const [limit, setLimit] = useState(PAGE);
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
    const [jumpTo, setJumpTo] = useState('');

    const [voiding, setVoiding] = useState<Deposit | null>(null);
    const [receiptsFor, setReceiptsFor] = useState<Deposit | null>(null);
    const [fileTarget, setFileTarget] = useState<PaymentFileTarget | null>(null);
    const [notifying, setNotifying] = useState('');
    const [notice, setNotice] = useState<{ message: string; phone: string; files: File[]; note: string } | null>(null);

    const money = (value: number, unit: Currency) => formatMoney(value, unit === 'USD' ? 'usd' : 'crc', language);
    const moneyBoth = (totals: Totals) => [
        ...(totals.CRC > 0 || totals.USD === 0 ? [money(totals.CRC, 'CRC')] : []),
        ...(totals.USD > 0 ? [money(totals.USD, 'USD')] : []),
    ].join(' + ');
    const vendorName = useCallback((id: string) => data.vendors.find(vendor => vendor.id === id)?.name ?? id, [data.vendors]);

    // Si falla, el resto del historial sirve igual, pero NO se dice que faltan.
    const loadReceipts = useCallback(async (payments: readonly VendorPayment[], isCurrent: () => boolean) => {
        try {
            const receipts = payments.length > 0 ? await getReceipts(clientId, payments.map(payment => payment.id)) : [];
            const counts: Record<string, number> = {};
            for (const receipt of receipts) counts[receipt.payment_id] = (counts[receipt.payment_id] ?? 0) + 1;
            if (isCurrent()) setReceiptCounts(counts);
        } catch (cause) {
            console.error(cause);
            if (isCurrent()) setReceiptCounts(null);
        }
    }, [clientId]);

    const load = useCallback(async () => {
        if (!clientId) return;
        const requestId = ++requestRef.current;
        const isCurrent = () => requestId === requestRef.current;
        setFailed(false);
        try {
            const [payments, allocations] = await Promise.all([
                getVendorPayments(clientId, FIRST_DAY, endOfMonth(todayInCostaRica())),
                getVendorAllocations(clientId),
            ]);
            // Los comprobantes entran junto con los pagos: así no aparece "sin comprobante" por un instante.
            await loadReceipts(payments, isCurrent);
            if (isCurrent()) setLoaded({ payments, allocations });
        } catch (cause) {
            console.error(cause);
            if (isCurrent()) setFailed(true);
        }
    }, [clientId, loadReceipts]);

    // Las facturas cambian al registrar o anular un pago en otra pestaña.
    useEffect(() => {
        void load();
    }, [load, data.bills]);

    const deposits = useMemo(
        () => (loaded ? groupDeposits(loaded.payments, loaded.allocations, data.bills) : []),
        [loaded, data.bills]
    );
    const closed = useMemo(() => closedBills(data.bills, deposits), [data.bills, deposits]);

    useEffect(() => {
        if (!jumpTo) return;
        const card = [...document.querySelectorAll<HTMLElement>('[data-deposit]')].find(node => node.dataset.deposit === jumpTo);
        card?.scrollIntoView?.({ block: 'center' });
        setJumpTo('');
    }, [jumpTo]);

    const receiptsOf = (deposit: Deposit): number | null =>
        receiptCounts && deposit.parts.reduce((total, part) => total + (receiptCounts[part.id] ?? 0), 0);
    const lacksReceipt = (deposit: Deposit) => !deposit.voided && receiptsOf(deposit) === 0;

    const searching = query.trim() !== '';
    const inMonth = filterDeposits(deposits, { month, vendorId, method });
    // Al buscar se mira todo el historial, no solo el mes.
    const listed = searchDeposits(searching ? filterDeposits(deposits, { vendorId, method }) : inMonth, query, vendorName)
        .filter(deposit => !missingOn || lacksReceipt(deposit));
    const listedBills = searchClosedBills(closed, query, vendorName).filter(({ bill, payments, closedOn }) =>
        (searching || closedOn.slice(0, 7) === month)
        && (!vendorId || bill.vendor_id === vendorId)
        && (!method || payments.some(item => item.deposit.method === method))
        && (!missingOn || payments.some(item => lacksReceipt(item.deposit))));

    const live = inMonth.filter(deposit => !deposit.voided);
    const hasUsd = deposits.some(deposit => deposit.currency === 'USD');
    const hasFilter = Boolean(vendorId || method || missingOn || searching);

    const longMonth = (key: string) => new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(`${key}-15T12:00:00Z`));
    const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
    const dayLabel = (day: string) => (day
        ? capital(new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { weekday: 'long', day: 'numeric', month: 'long', ...(searching ? { year: 'numeric' as const } : {}), timeZone: 'UTC' })
            .format(new Date(`${day}T12:00:00Z`)))
        : '—');

    const goMonth = (next: string) => { setMonth(next); setLimit(PAGE); };
    const clearFilters = () => { setVendorId(''); setMethod(''); setMissingOn(false); setQuery(''); };
    const toggle = (key: string) => setOpen(prev => {
        const next = new Set(prev);
        if (!next.delete(key)) next.add(key);
        return next;
    });
    const showDeposit = (deposit: Deposit) => {
        clearFilters();
        setView('payments');
        setMonth(deposit.paidDate.slice(0, 7));
        setLimit(Number.MAX_SAFE_INTEGER);
        setOpen(prev => new Set(prev).add(deposit.key));
        setJumpTo(deposit.key);
    };

    const openNotice = async (deposit: Deposit) => {
        if (deposit.voided || notifying) return;
        setNotifying(deposit.key);
        try {
            // Facturas del depósito + saldo ACTUAL de cada una. Si algo falta,
            // no se muestra un mensaje incompleto.
            const covered = noticeBillsFromHistory(
                deposit.bills.map(item => ({ bill_id: item.billId, amount: item.amount })),
                Object.fromEntries(data.bills.map(bill => [bill.id, bill]))
            );
            // Sin comprobante igual se puede avisar; solo se dice.
            const [info, files] = await Promise.all([
                getVendorPaymentInfo(deposit.vendorId),
                receiptsOf(deposit) === 0 ? [] : getReceiptFiles(clientId, deposit.parts.map(part => part.id)).catch(cause => { console.error(cause); return null; }),
            ]);
            setNotice({
                files: files ?? [],
                note: files === null ? t('payables.notify.filesFail') : files.length === 0 ? t('payables.notify.noReceipt') : '',
                phone: info?.phone ?? '',
                message: buildPaymentNotice({
                    restaurantName: activeClient?.name || 'SiwaFood',
                    vendorName: vendorName(deposit.vendorId),
                    paidDate: deposit.paidDate || null,
                    method: deposit.method,
                    reference: deposit.reference,
                    bills: covered.bills,
                    currency: covered.currency,
                    withReceipt: (files?.length ?? 0) > 0,
                    formatMoney: money,
                    formatDate: iso => formatDateLabel(iso, language),
                }),
            });
        } catch (cause) {
            console.error(cause);
            message.error(t('payables.notify.loadFail'));
        } finally {
            setNotifying('');
        }
    };

    const openFile = (own: readonly Deposit[], title: string, name: string) => {
        const day = own[0].paidDate;
        const bills = new Map(own.flatMap(deposit => deposit.bills.map(item => [item.billId, {
            id: item.billId, number: item.bill?.invoice_number ?? '—', vendor: vendorName(deposit.vendorId), electronic: Boolean(item.bill?.hacienda_key),
        }] as const)));
        setFileTarget({
            title: `${t('payables.file.title')} · ${title}`,
            fileName: paymentFileName(day, name),
            groups: own.map(deposit => deposit.parts.map(part => part.id)),
            bills: [...bills.values()],
            withoutReceipt: receiptCounts ? own.filter(lacksReceipt).length : null,
        });
    };

    const failure = (
        <Alert
            type="error"
            showIcon
            style={{ borderRadius: 12 }}
            message={t('payables.history.loadFail')}
            action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>}
        />
    );
    if (!loaded) {
        return failed ? failure : <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}><Spin size="large" /></div>;
    }

    const shownDeposits = listed.slice(0, limit);
    const total = view === 'payments' ? listed.length : listedBills.length;
    // El total del día sale de todos sus pagos, aunque la lista esté cortada.
    const dayTotals = new Map(groupByDay(listed).map(group => [group.day, group.totals]));

    /** Todo lo pagado ese día, aunque haya un filtro puesto. */
    const dayFile = (day: string) => deposits.filter(deposit => deposit.paidDate === day && !deposit.voided);

    const billRow = ({ bill, payments }: ClosedBill) => {
        const voided = bill.state === 'anulada';
        return (
            <article key={bill.id} style={{ background: '#fff', border: '1px solid #E3E7ED', borderLeft: `6px solid ${voided ? TONE.muted.color : TONE.paid.color}`, borderRadius: 12, padding: narrow ? 12 : '14px 16px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '2px 12px' }}>
                    <span style={{ fontSize: 16, fontWeight: 700 }}>{vendorName(bill.vendor_id)}</span>
                    <span style={{ fontSize: 19, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', textDecoration: voided ? 'line-through' : 'none' }}>{money(bill.total, bill.currency)}</span>
                </div>
                <div style={{ fontSize: 14, color: '#5B6472', marginTop: 2 }}>
                    <LongNumber value={bill.invoice_number} /> · {formatDateLabel(bill.issue_date, language)}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {voided && (
                        <span style={{ ...TONE.muted, borderRadius: 8, padding: '6px 12px', fontSize: 14 }}>
                            <strong>{t('payables.state.anulada')}</strong>{bill.void_reason ? ` · ${bill.void_reason}` : ''}
                        </span>
                    )}
                    {payments.map(({ deposit, amount }) => {
                        const tone = METHOD_TONE[deposit.method];
                        return (
                            <button
                                key={deposit.key}
                                type="button"
                                onClick={() => showDeposit(deposit)}
                                style={{ font: 'inherit', textAlign: 'left', cursor: 'pointer', border: 'none', borderRadius: 8, minHeight: 44, padding: '6px 12px', fontSize: 14, ...tone }}
                            >
                                <strong>{t(`payables.method.${deposit.method}` as TranslationKey)}</strong>
                                {' · '}{formatDateLabel(deposit.paidDate, language)}
                                {' · '}{deposit.reference ? formatTranslation(t('payables.history.ref'), { reference: deposit.reference }) : t('payables.history.noRef')}
                                {' · '}<strong style={{ whiteSpace: 'nowrap' }}>{money(amount, bill.currency)}</strong> <RightOutlined style={{ fontSize: 11 }} />
                            </button>
                        );
                    })}
                    {!voided && bill.credits > 0 && (
                        <span style={{ ...TONE.warn, borderRadius: 8, padding: '6px 12px', fontSize: 14, minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
                            {formatTranslation(t('payables.history.credit'), { amount: money(bill.credits, bill.currency) })}
                        </span>
                    )}
                    {!voided && payments.length === 0 && bill.credits <= 0 && <span style={{ fontSize: 14, color: '#5B6472' }}>{t('payables.history.noPayment')}</span>}
                </div>
            </article>
        );
    };

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
            {failed && failure}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: narrow ? 'space-between' : 'flex-start' }}>
                <Button icon={<LeftOutlined />} style={{ width: 48, height: 48 }} aria-label={t('payables.history.prev')} onClick={() => goMonth(shiftMonth(month, -1))} />
                <span style={{ minWidth: 190, textAlign: 'center', fontSize: 20, fontWeight: 800 }}>{capital(longMonth(month))}</span>
                <Button icon={<RightOutlined />} style={{ width: 48, height: 48 }} aria-label={t('payables.history.next')} disabled={month >= currentMonth} onClick={() => goMonth(shiftMonth(month, 1))} />
            </div>

            <HistorySummary
                narrow={narrow}
                monthLabel={longMonth(month)}
                totals={depositTotals(live)}
                count={live.length}
                missing={receiptCounts ? live.filter(lacksReceipt).length : null}
                missingOn={missingOn}
                onMissing={() => { setMissingOn(value => !value); setView('payments'); }}
                currency={currency}
                showCurrency={hasUsd}
                onCurrency={setCurrency}
                months={monthBars(filterDeposits(deposits, { vendorId, method }), currency, currentMonth, month)}
                month={month}
                onMonth={goMonth}
                vendors={vendorBars(filterDeposits(deposits, { month, method }), currency)}
                vendorId={vendorId}
                vendorName={vendorName}
                onVendor={id => setVendorId(prev => (prev === id ? '' : id))}
                methods={methodBars(filterDeposits(deposits, { month, vendorId }), currency)}
                method={method}
                onMethod={next => setMethod(prev => (prev === next ? '' : next))}
                money={money}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <Input
                    allowClear
                    prefix={<SearchOutlined />}
                    value={query}
                    onChange={event => { setQuery(event.target.value); setLimit(PAGE); }}
                    placeholder={t('payables.history.search')}
                    aria-label={t('payables.history.search')}
                    style={{ flex: '2 1 260px', minHeight: 48 }}
                />
                <Select
                    value={vendorId || undefined}
                    onChange={value => setVendorId(value ?? '')}
                    allowClear
                    showSearch={{ optionFilterProp: 'label' }}
                    placeholder={t('payables.filter.allVendors')}
                    aria-label={t('payables.filter.allVendors')}
                    style={{ flex: '1 1 220px', minHeight: 48 }}
                    options={data.vendors.map(vendor => ({ value: vendor.id, label: vendor.name }))}
                />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <Segmented
                    size="large"
                    block={narrow}
                    style={{ width: narrow ? '100%' : undefined }}
                    value={view}
                    onChange={value => { setView(value as 'payments' | 'bills'); setLimit(PAGE); }}
                    options={[
                        { value: 'payments', label: `${t('payables.history.payments')} (${listed.length})` },
                        { value: 'bills', label: `${t(narrow ? 'payables.history.billsShort' : 'payables.history.bills')} (${listedBills.length})` },
                    ]}
                />
                {searching && <span style={{ fontSize: 14, color: '#5B6472' }}>{t('payables.history.allMonths')}</span>}
                {hasFilter && <Button type="link" style={{ minHeight: 44 }} onClick={clearFilters}>{t('payables.history.clear')}</Button>}
            </div>

            {total === 0 && (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={hasFilter ? t('payables.history.noMatch') : t('payables.history.noneInMonth')}
                />
            )}

            {view === 'payments'
                ? groupByDay(shownDeposits).map(({ day, deposits: own }) => (
                    <section key={day} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 12px', padding: '8px 14px', borderRadius: 10, background: '#EAEEF4', color: '#1F2937', fontSize: 16, fontWeight: 700 }}>
                            <span>{dayLabel(day)}</span>
                            <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{moneyBoth(dayTotals.get(day) ?? { CRC: 0, USD: 0 })}</span>
                            {dayFile(day).length > 1 && (
                                <Button icon={<PrinterOutlined />} style={{ minHeight: 44, flexBasis: narrow ? '100%' : undefined }} onClick={() => openFile(dayFile(day), dayLabel(day), t('payables.file.dayName'))}>
                                    {formatTranslation(t('payables.file.day'), { count: dayFile(day).length })}
                                </Button>
                            )}
                        </div>
                        {own.map(deposit => (
                            <DepositCard
                                key={deposit.key}
                                deposit={deposit}
                                vendorName={vendorName(deposit.vendorId)}
                                open={open.has(deposit.key)}
                                narrow={narrow}
                                wide={wide}
                                canManage={canManage}
                                receipts={receiptsOf(deposit)}
                                notifying={notifying === deposit.key}
                                notifyDisabled={notifying !== '' && notifying !== deposit.key}
                                money={money}
                                onToggle={() => toggle(deposit.key)}
                                onReceipts={() => setReceiptsFor(deposit)}
                                onNotify={() => void openNotice(deposit)}
                                onVoid={() => setVoiding(deposit)}
                                onFile={() => openFile([deposit], `${vendorName(deposit.vendorId)} · ${money(deposit.amount, deposit.currency)}`, vendorName(deposit.vendorId))}
                            />
                        ))}
                    </section>
                ))
                : listedBills.slice(0, limit).map(billRow)}

            {total > limit && (
                <Button style={{ minHeight: 48 }} onClick={() => setLimit(value => value + PAGE)}>
                    {formatTranslation(t('payables.history.more'), { count: total - limit })}
                </Button>
            )}

            {voiding && (
                <VoidDepositModal
                    deposit={voiding}
                    vendorName={vendorName(voiding.vendorId)}
                    billsOf={paymentId => loaded.allocations
                        .filter(row => row.payment_id === paymentId)
                        .map(row => data.bills.find(bill => bill.id === row.bill_id)?.invoice_number ?? '—')}
                    money={money}
                    onClose={() => setVoiding(null)}
                    onChanged={async () => { await onChanged(); await load(); }}
                />
            )}

            {fileTarget && <PaymentFileModal clientId={clientId} target={fileTarget} canManage={canManage} onClose={() => setFileTarget(null)} />}

            {receiptsFor && (
                <ReceiptsModal
                    clientId={clientId}
                    paymentId={receiptsFor.parts[0].id}
                    alsoPaymentIds={receiptsFor.parts.slice(1).map(part => part.id)}
                    title={`${t('payables.receipt.title')} · ${vendorName(receiptsFor.vendorId)} · ${money(receiptsFor.amount, receiptsFor.currency)}`}
                    canEdit={canManage && !receiptsFor.voided}
                    onClose={() => setReceiptsFor(null)}
                    onChanged={() => void loadReceipts(loaded.payments, () => true)}
                />
            )}

            <PaymentNoticeModal
                open={notice !== null}
                title={t('payables.notify.titleHistory')}
                messageText={notice?.message ?? ''}
                phone={notice?.phone ?? ''}
                files={notice?.files}
                filesNote={notice?.note}
                onChange={value => setNotice(prev => (prev ? { ...prev, message: value } : prev))}
                onClose={() => setNotice(null)}
            />
        </div>
    );
};

export default HistoryTab;
