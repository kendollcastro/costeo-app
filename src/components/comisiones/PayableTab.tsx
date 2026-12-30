import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Empty, Grid, Space, Spin, message } from 'antd';
import { CopyOutlined, PrinterOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { groupPayable, type PayableGroup } from '../../domain/comisiones/grouping';
import { formatPayList, formatStatementText, paymentDataIssues } from '../../domain/comisiones/statement';
import { getChangedCommissions, commissionErrorKey, getCommissionCredits, getCommissions, getProviderPayments, refreshCommission, type CommissionCredits } from '../../services/commissions';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';
import { useClient } from '../../contexts/ClientContext';
import PaymentNoticeModal from '../payables/PaymentNoticeModal';
import BulkPayModal from './BulkPayModal';
import CommissionFile from './CommissionFile';
import CreditSection from './CreditSection';
import PayModal from './PayModal';
import ProviderEditor from './ProviderEditor';
import { TONE, cardStyle } from './tones';
import type { Commission, CommissionPaymentData, CommissionProvider } from '../../types';

export interface PayableTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    today: string;
    canPay: boolean;
    providers: CommissionProvider[];
    providerNameOf: (providerId: string) => string;
    onProvidersChanged: () => Promise<void>;
    onPrintStatement: (providerName: string, commissions: Commission[]) => void;
}

const NO_CREDITS: CommissionCredits = { providers: [], unassigned: [] };

const PayableTab: React.FC<PayableTabProps> = ({ clientId, currency, today, canPay, providers, providerNameOf, onProvidersChanged, onPrintStatement }) => {
    const { t, language } = useLanguage();
    const narrow = Grid.useBreakpoint().md === false;
    const [commissions, setCommissions] = useState<Commission[]>([]);
    const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
    const [changedFailed, setChangedFailed] = useState(false);
    const [payments, setPayments] = useState<ReadonlyMap<string, CommissionPaymentData> | null>(null);
    /** null: no se pudo cargar. */
    const [credits, setCredits] = useState<CommissionCredits | null>(NO_CREDITS);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [openId, setOpenId] = useState('');
    const [paying, setPaying] = useState<PayableGroup | null>(null);
    const [editing, setEditing] = useState<CommissionProvider | null>(null);
    const [fixing, setFixing] = useState('');
    const { activeClient } = useClient();
    /** Cuentas marcadas para pagar juntas o pasar en la lista. */
    const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
    const [list, setList] = useState<string | null>(null);
    const [bulk, setBulk] = useState(false);
    const requestRef = useRef(0);

    const load = useCallback(async () => {
        if (!clientId) return;
        const request = ++requestRef.current;
        try {
            const rows = await getCommissions(clientId, { status: 'pendiente' });
            const [changes, creditRows] = await Promise.all([
                getChangedCommissions(clientId).then(map => new Set(map.keys())).catch(cause => { console.error(cause); return null; }),
                canPay ? getCommissionCredits(clientId).catch(cause => { console.error(cause); return null; }) : NO_CREDITS,
            ]);
            // Quien ya consumió todo no tiene cuentas pendientes, pero igual se le puede avisar.
            const paymentRows = canPay ? await getProviderPayments([...new Set([...rows.map(row => row.provider_id), ...(creditRows?.providers ?? []).map(item => item.id)])]).catch(cause => { console.error(cause); return null; }) : null;
            if (request !== requestRef.current) return;
            setCommissions(rows);
            setChanged(changes ?? new Set());
            setChangedFailed(changes === null);
            setPayments(paymentRows);
            setCredits(creditRows);
            setLoadError(false);
        } catch (cause) {
            if (request !== requestRef.current) return;
            console.error(cause);
            setLoadError(true);
        } finally {
            if (request === requestRef.current) setLoading(false);
        }
    }, [clientId, canPay]);

    useEffect(() => { void load(); }, [load]);

    const allGroups = useMemo(() => groupPayable(commissions, providerNameOf, today, changed), [commissions, providerNameOf, today, changed]);
    // Quien acumula para comer no se paga: va aparte, con su saldo.
    const saving = new Set([...providers.filter(item => item.accumulates).map(item => item.id), ...(credits?.providers ?? []).map(item => item.id)]);
    const groups = allGroups.filter(group => !saving.has(group.providerId));
    const money = (value: number) => formatMoney(value, currency, language);
    const day = (value: string) => formatDateLabel(value, language);

    const fix = async (item: Commission) => {
        if (fixing) return;
        setFixing(item.id);
        try {
            await refreshCommission(item.id);
            message.success(t('commissions.fixed'));
            await load();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setFixing('');
        }
    };

    const copyStatement = async (group: PayableGroup) => {
        try {
            await navigator.clipboard.writeText(formatStatementText({
                title: formatTranslation(t('commissions.statement.title'), { provider: group.providerName }),
                commissions: group.items.filter(item => !changed.has(item.id)), formatMoney: money, totalLabel: t('commissions.statement.total'),
            }));
            message.success(t('commissions.statement.copied'));
        } catch {
            message.error(t('commissions.errors.copy'));
        }
    };

    if (loading) return <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}><Spin size="large" /></div>;
    if (loadError) return <Alert type="error" showIcon message={t('commissions.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />;
    if (groups.length === 0 && saving.size === 0 && credits !== null && credits.unassigned.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.payable.empty')} />;

    const sum = (rows: PayableGroup[]) => round2(rows.reduce((total, group) => total + group.total, 0));
    const late = groups.filter(group => group.isPastDue);
    const payable = (group: PayableGroup) => group.items.filter(item => !changed.has(item.id));
    const allIds = groups.flatMap(group => payable(group).map(item => item.id));
    // Solo cuenta lo que sigue por pagar: una marca vieja no vuelve.
    const chosen = groups.map((group): PayableGroup => {
        const items = payable(group).filter(item => marked.has(item.id));
        return { ...group, items, total: round2(items.reduce((total, item) => total + item.amount, 0)), payableCount: items.length, changedCount: 0 };
    }).filter(group => group.items.length > 0);
    const chosenIds = chosen.flatMap(group => group.items.map(item => item.id));
    const mark = (ids: readonly string[], on: boolean) => setMarked(prev => {
        const next = new Set(prev);
        for (const id of ids) { if (on) next.add(id); else next.delete(id); }
        return next;
    });
    const openList = () => setList(formatPayList({
        restaurant: activeClient?.name ?? '', date: formatDateLabel(today, 'es'), formatMoney: money, formatDate: value => formatDateLabel(value, 'es'),
        entries: chosen.map(group => ({ name: group.providerName, company: providers.find(item => item.id === group.providerId)?.company ?? '', payment: payments?.get(group.providerId) ?? null, amount: group.total, items: group.items })),
    }));

    /** `credit`: cuentas de quien acumula, que no se marcan para pagar. */
    const billRows = (group: PayableGroup, credit = false) => group.items.map(item => (
                <div key={item.id} style={{ display: 'flex', gap: 12, justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid #EEF1F5' }}>
                    {canPay && !credit && <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, minHeight: 44, cursor: 'pointer' }}><Checkbox aria-label={`${day(item.day)} ${item.table_name} ${money(item.amount)}`} checked={marked.has(item.id) && !changed.has(item.id)} disabled={changed.has(item.id)} onChange={event => mark([item.id], event.target.checked)} /></label>}
                    <span style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{[day(item.day), item.table_name, item.group_name].filter(Boolean).join(' · ')}</span>
                        <span style={{ fontSize: 13, color: TONE.muted.color }}>{formatTranslation(t('commissions.order'), { number: item.order_id })} · {formatTranslation(t('commissions.pctOf'), { pct: item.pct, base: money(item.base) })}{item.invoice && ` · ${formatTranslation(t('commissions.invoiceEnd'), { number: item.invoice.slice(-5) })}`}</span>
                        {changed.has(item.id) && <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: TONE.warn.color }}>{t('commissions.payable.changed')}</span>}
                        {changed.has(item.id) && canPay && <Button loading={fixing === item.id} disabled={fixing !== ''} style={{ minHeight: 44, marginTop: 6 }} onClick={() => void fix(item)}>{t('commissions.fix')}</Button>}
                    </span>
                    <span style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', textDecoration: changed.has(item.id) ? 'line-through' : undefined }}>{money(item.amount)}</span>
                </div>
            ));

    const creditSection = credits === null
        ? <Alert type="error" showIcon style={{ marginTop: 14 }} message={t('commissions.credit.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />
        : canPay && <CreditSection credits={credits} providers={providers} groups={allGroups} payments={payments} money={money} day={day} renderBills={group => billRows(group, true)} onChanged={load} />;

    const paymentLine = (group: PayableGroup) => {
        if (!canPay || !payments) return null;
        const payment = payments.get(group.providerId);
        const missing = paymentDataIssues(payment);
        if (!payment || missing.length > 0) {
            const provider = providers.find(item => item.id === group.providerId);
            return (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 10, padding: '6px 12px', borderRadius: 10, background: TONE.warn.background, color: TONE.warn.color, fontSize: 14, fontWeight: 600 }}>
                    <span style={{ flex: 1 }}>{t(payment ? (missing[0] === 'sinpe' ? 'commissions.missing.sinpe' : 'commissions.missing.iban') : 'commissions.providers.noPaymentData')}</span>
                    {provider && <Button style={{ minHeight: 44 }} onClick={() => setEditing(provider)}>{t('commissions.complete')}</Button>}
                </div>
            );
        }
        const number = payment.method === 'sinpe' ? payment.sinpe : payment.method === 'transferencia' ? payment.iban : '';
        return <div style={{ marginTop: 8, fontSize: 15, overflowWrap: 'anywhere' }}>{t(`commissions.pay.method.${payment.method}`)}{number && <> · <b>{number}</b></>}</div>;
    };

    return (
        <div style={{ maxWidth: 1000 }}>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
                {changedFailed && <Alert type="warning" showIcon message={t('commissions.changedFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />}
                <div style={{ display: groups.length > 0 ? 'flex' : 'none', flexWrap: 'wrap', gap: 10 }}>
                    {[
                        { key: 'all', tone: TONE.money, value: sum(groups), text: formatTranslation(t(groups.length === 1 ? 'commissions.sumOne' : 'commissions.sumMany'), { count: groups.length }) },
                        ...(late.length > 0 ? [{ key: 'late', tone: TONE.late, value: sum(late), text: t('commissions.sumLate') }] : []),
                    ].map(chip => (
                        <div key={chip.key} style={{ padding: '10px 16px', borderRadius: 12, background: chip.tone.background, color: chip.tone.color }}>
                            <div style={{ fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(chip.value)}</div>
                            <div style={{ fontSize: 14, fontWeight: 600 }}>{chip.text}</div>
                        </div>
                    ))}
                </div>

                {groups.length === 0 && <div style={{ fontSize: 16, color: TONE.muted.color }}>{t('commissions.payable.empty')}</div>}
                {canPay && groups.length > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
                        <Checkbox checked={allIds.length > 0 && chosenIds.length === allIds.length} indeterminate={chosenIds.length > 0 && chosenIds.length < allIds.length} disabled={allIds.length === 0} onChange={event => mark(allIds, event.target.checked)} />
                        {t('commissions.bulk.all')}
                    </label>
                )}

                {groups.map(group => {
                    const own = payable(group).map(item => item.id);
                    const ownMarked = own.filter(id => marked.has(id)).length;
                    const open = openId === group.providerId;
                    const company = providers.find(item => item.id === group.providerId)?.company;
                    return (
                        <article key={group.providerId} style={cardStyle(group.isPastDue ? TONE.late.color : '#2563EB')}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                {canPay && (
                                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, margin: '-8px -8px -8px -10px', cursor: 'pointer' }}>
                                        <Checkbox aria-label={formatTranslation(t('commissions.bulk.one'), { name: group.providerName })} checked={own.length > 0 && ownMarked === own.length} indeterminate={ownMarked > 0 && ownMarked < own.length} disabled={own.length === 0} onChange={event => mark(own, event.target.checked)} />
                                    </label>
                                )}
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: 18, fontWeight: 700 }}>{group.providerName}</div>
                                    <div style={{ fontSize: 14, color: TONE.muted.color }}>
                                        {[company, formatTranslation(t(group.items.length === 1 ? 'commissions.billOne' : 'commissions.billMany'), { count: group.items.length })].filter(Boolean).join(' · ')}
                                    </div>
                                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 4, color: group.isPastDue ? TONE.late.color : TONE.muted.color }}>
                                        {formatTranslation(t(group.isPastDue ? 'commissions.lateSince' : 'commissions.paidOn'), { date: day(group.dueDate) })}
                                    </div>
                                </div>
                                <div style={{ fontSize: 26, fontWeight: 800, color: TONE.money.color, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(group.total)}</div>
                            </div>
                            {group.changedCount > 0 && (
                                <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: TONE.warn.background, color: TONE.warn.color, fontSize: 14, fontWeight: 600 }}>
                                    {formatTranslation(t(group.changedCount === 1 ? 'commissions.changedOne' : 'commissions.changedMany'), { count: group.changedCount })}
                                </div>
                            )}
                            {paymentLine(group)}
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                                {canPay && (
                                    <Button type="primary" disabled={group.payableCount === 0} style={{ minHeight: 48, fontSize: 16, minWidth: 140, flex: narrow ? '1 1 100%' : undefined }} onClick={() => setPaying(group)}>{t('commissions.payNow')}</Button>
                                )}
                                <Button aria-expanded={open} style={{ minHeight: 48 }} onClick={() => setOpenId(open ? '' : group.providerId)}>{t(open ? 'commissions.hideBills' : 'commissions.seeBills')}</Button>
                            </div>
                            {open && (
                                <div style={{ marginTop: 12 }}>
                                    {billRows(group)}
                                    <Space wrap style={{ marginTop: 6 }}>
                                        <Button icon={<CopyOutlined />} style={{ minHeight: 44 }} onClick={() => void copyStatement(group)}>{t('commissions.statement.whatsapp')}</Button>
                                        <Button icon={<PrinterOutlined />} style={{ minHeight: 44 }} onClick={() => onPrintStatement(group.providerName, group.items.filter(item => !changed.has(item.id)))}>{t('commissions.statement.print')}</Button>
                                    </Space>
                                </div>
                            )}
                        </article>
                    );
                })}
            </Space>
            {creditSection}

            {canPay && chosen.length > 0 && (
                <div role="region" aria-label={t('commissions.bulk.bar')} style={{ position: 'sticky', bottom: narrow ? 72 : 12, zIndex: 5, marginTop: 14, background: '#fff', border: `2px solid ${TONE.money.color}`, borderRadius: 14, padding: narrow ? 12 : '12px 18px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 6px 20px rgba(15,23,42,.14)' }}>
                    <span>
                        <span style={{ display: 'block', fontSize: 24, fontWeight: 800, color: TONE.money.color, fontVariantNumeric: 'tabular-nums' }}>{money(sum(chosen))}</span>
                        <span style={{ fontSize: 14, fontWeight: 600, color: TONE.muted.color }}>{formatTranslation(t(chosen.length === 1 ? 'commissions.bulk.countOne' : 'commissions.bulk.count'), { count: chosen.length, bills: chosenIds.length })}</span>
                    </span>
                    <span style={{ display: 'flex', gap: 8, flex: narrow ? '1 1 100%' : undefined }}>
                        <Button disabled={payments === null} style={{ minHeight: 48, flex: 1 }} onClick={openList}>{t('commissions.bulk.list')}</Button>
                        <Button type="primary" style={{ minHeight: 48, flex: 1 }} onClick={() => setBulk(true)}>{t('commissions.bulk.paid')}</Button>
                    </span>
                </div>
            )}
            {list !== null && (
                <PaymentNoticeModal
                    open
                    title={formatTranslation(t('commissions.bulk.listTitle'), { amount: money(sum(chosen)) })}
                    messageText={list}
                    phone=""
                    pickChat
                    onChange={setList}
                    onClose={() => setList(null)}
                    extra={<CommissionFile auto pending clientId={clientId} commissionIds={chosenIds} prefix={today} name="Comisiones por pagar" label={t('commissions.file.build')} />}
                />
            )}
            {bulk && <BulkPayModal clientId={clientId} groups={chosen} payments={payments} today={today} money={money} onClose={paid => { setBulk(false); if (paid) { setMarked(new Set()); void load(); } }} />}

            {paying && !editing && (
                <PayModal
                    group={paying}
                    changed={changed}
                    payment={payments?.get(paying.providerId) ?? null}
                    paymentFailed={payments === null}
                    today={today}
                    money={money}
                    onComplete={() => setEditing(providers.find(item => item.id === paying.providerId) ?? null)}
                    onClose={paid => { setPaying(null); if (paid) void load(); }}
                />
            )}
            {editing && (
                <ProviderEditor key={editing.id} provider={editing} canPay={canPay} onClose={() => setEditing(null)} onSaved={async () => { await Promise.all([onProvidersChanged(), load()]); setEditing(null); }} />
            )}
        </div>
    );
};

export default PayableTab;
