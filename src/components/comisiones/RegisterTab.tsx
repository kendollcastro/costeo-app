import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, Grid, Input, Space, Spin, Typography, message } from 'antd';
import { CheckOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { findSimilarProviders } from '../../domain/comisiones/statement';
import { nextTuesday } from '../../domain/comisiones/grouping';
import { matchesOrder, orderNumber } from '../../domain/comisiones/orderSearch';
import { recentProviders } from '../../domain/comisiones/recent';
import { normalizeForSearch } from '../../domain/mermas/catalog';
import { addDays, parseISODate } from '../../domain/personal/week';
import { commissionErrorKey, createProvider, findCommissionOrder, getCommissionOrders, getCommissions, registerCommission } from '../../services/commissions';
import { syncInvuSalesHistoryWindow } from '../../services/invuSales';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';
import { TONE } from './tones';
import type { CommissionOrderCandidate, CommissionProvider } from '../../types';

const { Text } = Typography;
const FIRST_PROVIDERS = 8;
const DAY_BUTTONS = 5;
const LOOKUP_MS = 400;

export interface RegisterTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    today: string;
    providers: CommissionProvider[];
    onProvidersChanged: () => Promise<void>;
}

const StepTitle: React.FC<{ number: number; children: React.ReactNode; hint?: string }> = ({ number, children, hint }) => (
    <div style={{ marginBottom: 10 }}>
        <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{number}. {children}</h3>
        {hint && <Text type="secondary" style={{ fontSize: 14 }}>{hint}</Text>}
    </div>
);

const RegisterTab: React.FC<RegisterTabProps> = ({ clientId, currency, today, providers, onProvidersChanged }) => {
    const { t, language } = useLanguage();
    const screens = Grid.useBreakpoint();
    const mobileNav = screens.lg === false;
    const narrow = screens.md === false;

    const [provider, setProvider] = useState<CommissionProvider | null>(null);
    const [providerQuery, setProviderQuery] = useState('');
    const [showAll, setShowAll] = useState(false);
    const [recentIds, setRecentIds] = useState<string[]>([]);
    const [newOpen, setNewOpen] = useState(false);
    const [newName, setNewName] = useState('');
    const [newCompany, setNewCompany] = useState('');
    const [creating, setCreating] = useState(false);

    const [date, setDate] = useState(today);
    const [orders, setOrders] = useState<CommissionOrderCandidate[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncError, setSyncError] = useState(false);
    const [query, setQuery] = useState('');
    const [lookup, setLookup] = useState<{ number: string; order: Awaited<ReturnType<typeof findCommissionOrder>>; failed: boolean } | null>(null);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());
    const [showBlocked, setShowBlocked] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);
    const requestRef = useRef(0);
    // Un día vacío se busca en Invu una sola vez sin que lo pidan.
    const triedRef = useRef(new Set<string>());

    const load = useCallback(async (day: string, sync = false) => {
        if (!clientId) return;
        const request = ++requestRef.current;
        const current = () => request === requestRef.current;
        setLoading(true);
        setLoadError(false);
        setSyncError(false);
        try {
            let rows = sync ? [] : await getCommissionOrders(clientId, day);
            if (!current()) return;
            if (sync || (rows.length === 0 && !triedRef.current.has(day))) {
                triedRef.current.add(day);
                setSyncing(true);
                try {
                    await syncInvuSalesHistoryWindow(clientId, day, 1);
                } catch (cause) {
                    console.error(cause);
                    if (current()) setSyncError(true);
                }
                if (!current()) return;
                rows = await getCommissionOrders(clientId, day);
            }
            if (!current()) return;
            setOrders(rows);
        } catch (cause) {
            if (!current()) return;
            console.error(cause);
            setOrders([]);
            setLoadError(true);
        } finally {
            if (current()) {
                setLoading(false);
                setSyncing(false);
            }
        }
    }, [clientId]);

    useEffect(() => { void load(date); }, [load, date]);

    useEffect(() => {
        if (!clientId) return;
        let active = true;
        getCommissions(clientId, { fromDay: addDays(today, -90) })
            .then(rows => { if (active) setRecentIds(recentProviders(rows)); })
            .catch(cause => console.error(cause));
        return () => { active = false; };
    }, [clientId, today]);

    // El número completo que no está en el día elegido se busca en todos los días.
    const typed = orderNumber(query);
    const outside = typed !== '' && !loading && !orders.some(order => order.order_id === typed) ? typed : '';
    useEffect(() => {
        if (!clientId || !outside) return;
        let active = true;
        const timer = window.setTimeout(() => {
            findCommissionOrder(clientId, outside)
                .then(order => { if (active) setLookup({ number: outside, order, failed: false }); })
                .catch(cause => { console.error(cause); if (active) setLookup({ number: outside, order: null, failed: true }); });
        }, LOOKUP_MS);
        return () => { active = false; window.clearTimeout(timer); };
    }, [clientId, outside]);

    const money = (value: number) => formatMoney(value, currency, language);
    const dayLabel = (day: string) => (day === today ? t('commissions.day.today') : day === addDays(today, -1) ? t('commissions.day.yesterday')
        : new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { weekday: 'short', day: 'numeric' }).format(parseISODate(day)));
    const dayButtons = Array.from({ length: DAY_BUTTONS }, (_, index) => addDays(today, -index));

    const pickDay = (day: string) => {
        if (day === date) return;
        setDate(day);
        setOrders([]);
        setPicked(new Set());
        setFailed(new Map());
        setQuery('');
    };

    // ---- Proveedores
    const active = useMemo(() => {
        const rank = new Map(recentIds.map((id, index) => [id, index]));
        return providers.filter(item => item.active)
            .sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.name.localeCompare(b.name));
    }, [providers, recentIds]);
    const providerNeedle = normalizeForSearch(providerQuery);
    const matches = providerNeedle ? active.filter(item => normalizeForSearch(`${item.name} ${item.company} ${item.referral_code ?? ''}`).includes(providerNeedle)) : active;
    const shownProviders = providerNeedle || showAll ? matches : matches.slice(0, FIRST_PROVIDERS);
    const similar = findSimilarProviders(providers, newName, newCompany).filter(item => item.active);

    const chooseProvider = (item: CommissionProvider | null) => {
        setProvider(item);
        setProviderQuery('');
        setShowAll(false);
        setNewOpen(false);
        setNewName('');
        setNewCompany('');
    };

    const create = async () => {
        if (creating || !newName.trim()) return;
        setCreating(true);
        try {
            const created = await createProvider(clientId, { name: newName.trim(), company: newCompany.trim() });
            chooseProvider(created);
            message.success(t('commissions.providers.saved'));
            await onProvidersChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setCreating(false);
        }
    };

    // ---- Cuentas
    const found = orders.filter(order => matchesOrder(order, query));
    const elsewhere = outside !== '' && lookup?.number === outside ? lookup : null;
    const isFree = (order: CommissionOrderCandidate) => !order.registered_provider && order.base > 0;
    const free = found.filter(isFree);
    const blocked = found.filter(order => !isFree(order));
    const chosen = orders.filter(order => picked.has(order.order_id) && isFree(order));
    const amountOf = (order: CommissionOrderCandidate) => round2((order.base * (provider?.pct ?? 0)) / 100);
    const total = round2(chosen.reduce((sum, order) => sum + amountOf(order), 0));

    const orderTitle = (order: CommissionOrderCandidate) => [formatTranslation(t('commissions.order'), { number: order.order_id }), order.table_name].filter(Boolean).join(' · ');
    const blockedReason = (order: CommissionOrderCandidate) => (order.registered_provider ? formatTranslation(t('commissions.alreadyRegistered'), { name: order.registered_provider }) : t('commissions.noBase'));

    /** Pasa al día de la orden y la deja marcada. */
    const takeOrder = (order: CommissionOrderCandidate & { day: string }) => {
        pickDay(order.day);
        setPicked(new Set([order.order_id]));
        setQuery(order.order_id);
    };

    const toggle = (id: string) => setPicked(prev => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
    });

    const save = async () => {
        if (!provider || chosen.length === 0 || saving) return;
        setSaving(true);
        const errors = new Map<string, string>();
        let saved = 0;
        // Una por una: si una falla, las demás quedan guardadas y esa sigue marcada con su motivo.
        for (const order of chosen) {
            try {
                await registerCommission({ providerId: provider.id, orderId: order.order_id, groupName: groupName.trim(), guests: null, notes: notes.trim() });
                saved += 1;
            } catch (cause) {
                console.error(cause);
                errors.set(order.order_id, t(commissionErrorKey(cause)));
            }
        }
        setFailed(errors);
        setPicked(new Set(errors.keys()));
        if (errors.size === 0) {
            message.success(formatTranslation(t(saved === 1 ? 'commissions.savedOne' : 'commissions.savedMany'), { count: saved, amount: money(total), name: provider.name }));
            chooseProvider(null);
            setRecentIds(prev => [provider.id, ...prev.filter(id => id !== provider.id)]);
            setGroupName('');
            setQuery('');
            setNotes('');
            setDetailsOpen(false);
        } else {
            message.warning({ content: formatTranslation(t('commissions.savedPartial'), { saved, count: chosen.length }), duration: 8 });
        }
        await load(date);
        setSaving(false);
    };

    const orderRow = (order: CommissionOrderCandidate) => {
        const selected = picked.has(order.order_id);
        const error = failed.get(order.order_id);
        return (
            <label
                key={order.order_id}
                style={{
                    display: 'flex', alignItems: 'center', gap: 12, minHeight: 72, padding: '10px 14px', borderRadius: 12, cursor: 'pointer',
                    background: selected ? TONE.money.background : '#fff', border: `${selected ? 2 : 1}px solid ${selected ? '#2563EB' : '#E3E7ED'}`,
                }}
            >
                <Checkbox checked={selected} disabled={saving} onChange={() => toggle(order.order_id)} />
                <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{orderTitle(order)}</span>
                    <span style={{ display: 'block', fontSize: 14, color: TONE.muted.color }}>
                        {[order.closed_time, order.waiter, formatTranslation(t('commissions.people'), { count: order.guests })].filter(Boolean).join(' · ')}
                    </span>
                    {error && <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: TONE.late.color }}>{error}</span>}
                </span>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {provider ? (
                        <>
                            <span style={{ display: 'block', fontSize: narrow ? 18 : 22, fontWeight: 800, color: TONE.money.color }}>{money(amountOf(order))}</span>
                            <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color }}>{formatTranslation(t('commissions.pctOf'), { pct: provider.pct, base: money(order.base) })}</span>
                        </>
                    ) : (
                        <>
                            <span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{money(order.total)}</span>
                            <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color }}>{t('commissions.billTotal')}</span>
                        </>
                    )}
                </span>
            </label>
        );
    };

    return (
        <div style={{ maxWidth: 1000 }}>
            <Space direction="vertical" size={24} style={{ width: '100%' }}>
                <section>
                    <StepTitle number={1}>{t('commissions.step.who')}</StepTitle>
                    {provider ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: TONE.money.background, border: '2px solid #2563EB' }}>
                            <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{provider.name}</span>
                                {provider.company && <span style={{ fontSize: 14, color: TONE.muted.color }}>{provider.company}</span>}
                            </span>
                            <span style={{ fontSize: 20, fontWeight: 800, color: TONE.money.color }}>{provider.pct}%</span>
                            <Button disabled={saving} style={{ minHeight: 44 }} onClick={() => chooseProvider(null)}>{t('commissions.change')}</Button>
                        </div>
                    ) : (
                        <>
                            <Input
                                size="large"
                                value={providerQuery}
                                onChange={event => setProviderQuery(event.target.value)}
                                placeholder={t('commissions.providerSearch')}
                                aria-label={t('commissions.providerSearch')}
                                allowClear
                                style={{ minHeight: 48, marginBottom: 10 }}
                            />
                            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(230px, 1fr))' }}>
                                {shownProviders.map(item => (
                                    <Button
                                        key={item.id}
                                        style={{ height: 'auto', minHeight: 56, padding: '8px 14px', textAlign: 'left', justifyContent: 'flex-start', whiteSpace: 'normal' }}
                                        onClick={() => chooseProvider(item)}
                                    >
                                        <span>
                                            <span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>{item.name}</span>
                                            {item.company && <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color }}>{item.company}</span>}
                                        </span>
                                    </Button>
                                ))}
                            </div>
                            {providerNeedle !== '' && matches.length === 0 && <Text type="secondary" style={{ fontSize: 14 }}>{t('commissions.noProviderMatch')}</Text>}
                            <Space wrap style={{ marginTop: 10 }}>
                                {!providerNeedle && !showAll && active.length > FIRST_PROVIDERS && (
                                    <Button style={{ minHeight: 44 }} onClick={() => setShowAll(true)}>{formatTranslation(t('commissions.showAll'), { count: active.length })}</Button>
                                )}
                                {!newOpen && (
                                    <Button icon={<PlusOutlined />} style={{ minHeight: 44 }} onClick={() => { setNewOpen(true); setNewName(providerQuery.trim()); }}>{t('commissions.newProvider')}</Button>
                                )}
                            </Space>
                            {newOpen && (
                                <Card size="small" title={t('commissions.newProvider')} style={{ marginTop: 12, borderRadius: 12 }}>
                                    <div style={{ display: 'grid', gap: 10, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '1fr 1fr' }}>
                                        <Input size="large" value={newName} onChange={event => setNewName(event.target.value)} placeholder={t('commissions.providerName')} aria-label={t('commissions.providerName')} maxLength={120} style={{ minHeight: 48 }} />
                                        <Input size="large" value={newCompany} onChange={event => setNewCompany(event.target.value)} placeholder={t('commissions.providerCompany')} aria-label={t('commissions.providerCompany')} maxLength={120} style={{ minHeight: 48 }} />
                                    </div>
                                    {newName.trim() !== '' && similar.length > 0 && (
                                        <div style={{ marginTop: 10 }}>
                                            <Text strong style={{ display: 'block', marginBottom: 6, fontSize: 14, color: TONE.warn.color }}>{t('commissions.similarPick')}</Text>
                                            <Space wrap>
                                                {similar.slice(0, 5).map(item => (
                                                    <Button key={item.id} style={{ minHeight: 44 }} onClick={() => chooseProvider(item)}>{[item.name, item.company].filter(Boolean).join(' · ')}</Button>
                                                ))}
                                            </Space>
                                        </div>
                                    )}
                                    <Space wrap style={{ marginTop: 12 }}>
                                        <Button type="primary" icon={<CheckOutlined />} loading={creating} disabled={!newName.trim()} style={{ minHeight: 44 }} onClick={() => void create()}>
                                            {t(newName.trim() !== '' && similar.length > 0 ? 'commissions.createAnyway' : 'commissions.providers.add')}
                                        </Button>
                                        <Button type="text" style={{ minHeight: 44 }} onClick={() => setNewOpen(false)}>{t('sales.history.close')}</Button>
                                    </Space>
                                </Card>
                            )}
                        </>
                    )}
                </section>

                <section>
                    <StepTitle number={2} hint={t('commissions.step.whichHint')}>{t('commissions.step.which')}</StepTitle>
                    <Input size="large" inputMode="search" value={query} disabled={saving} onChange={event => setQuery(event.target.value)} placeholder={t('commissions.searchOrders')} aria-label={t('commissions.searchOrders')} allowClear style={{ minHeight: 52, fontSize: 17, marginBottom: 10 }} />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                        {dayButtons.map(day => (
                            <Button key={day} type={day === date ? 'primary' : 'default'} aria-pressed={day === date} disabled={saving} style={{ minHeight: 48, fontSize: 15 }} onClick={() => pickDay(day)}>{dayLabel(day)}</Button>
                        ))}
                        <Input type="date" value={date} max={today} disabled={saving} aria-label={t('commissions.day.other')} onChange={event => { if (event.target.value) pickDay(event.target.value); }} style={{ minHeight: 48, width: 165 }} />
                        <Button icon={<ReloadOutlined />} loading={syncing} disabled={loading || saving} style={{ minHeight: 48 }} onClick={() => void load(date, true)}>{t('commissions.refresh')}</Button>
                    </div>
                    {syncError && <Alert type="warning" showIcon style={{ marginBottom: 10 }} message={t('commissions.syncFail')} />}
                    {outside && !elsewhere && <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, marginBottom: 10 }}><Spin size="small" /><Text style={{ fontSize: 15 }}>{formatTranslation(t('commissions.lookup.searching'), { number: outside })}</Text></div>}
                    {elsewhere?.order && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, marginBottom: 10, borderRadius: 12, ...TONE.money }}>
                            <span style={{ minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{orderTitle(elsewhere.order)}</span>
                                <span style={{ display: 'block', fontSize: 15 }}>{[formatDateLabel(elsewhere.order.day, language), elsewhere.order.closed_time, elsewhere.order.waiter, money(elsewhere.order.total)].filter(Boolean).join(' · ')}</span>
                            </span>
                            {isFree(elsewhere.order)
                                ? <Button type="primary" disabled={saving} style={{ minHeight: 48, flex: narrow ? '1 1 100%' : undefined }} onClick={() => { if (elsewhere.order) takeOrder(elsewhere.order); }}>{t('commissions.lookup.use')}</Button>
                                : <strong style={{ fontSize: 15 }}>{blockedReason(elsewhere.order)}</strong>}
                        </div>
                    )}
                    {elsewhere && !elsewhere.order && <Alert type={elsewhere.failed ? 'error' : 'info'} showIcon style={{ marginBottom: 10 }} message={formatTranslation(t(elsewhere.failed ? 'commissions.lookup.fail' : 'commissions.lookup.none'), { number: elsewhere.number })} />}
                    {loadError ? (
                        <Alert type="error" showIcon message={t('commissions.ordersFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load(date)}>{t('payment.retry')}</Button>} />
                    ) : loading && orders.length === 0 ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 24 }}><Spin /><Text style={{ fontSize: 15 }}>{t(syncing ? 'commissions.syncing' : 'commissions.loading')}</Text></div>
                    ) : orders.length === 0 ? (
                        <Alert type="info" showIcon message={formatTranslation(t('commissions.noOrders'), { date: formatDateLabel(date, language) })} />
                    ) : (
                        <>
                            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: screens.xl ? '1fr 1fr' : 'minmax(0, 1fr)' }}>{free.map(orderRow)}</div>
                            {found.length === 0 && !outside && <Text type="secondary" style={{ fontSize: 14 }}>{t('commissions.noOrderMatch')}</Text>}
                            {blocked.length > 0 && (
                                <div style={{ marginTop: 10 }}>
                                    <Button type="link" aria-expanded={showBlocked} style={{ minHeight: 44, paddingInline: 0 }} onClick={() => setShowBlocked(open => !open)}>
                                        {formatTranslation(t(showBlocked ? 'commissions.hideBlocked' : 'commissions.showBlocked'), { count: blocked.length })}
                                    </Button>
                                    {showBlocked && blocked.map(order => (
                                        <div key={order.order_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid #E3E7ED', fontSize: 14, color: TONE.muted.color }}>
                                            <span>{[orderTitle(order), order.closed_time, money(order.total)].filter(Boolean).join(' · ')}</span>
                                            <span style={{ textAlign: 'right' }}>{blockedReason(order)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </>
                    )}
                </section>

                {detailsOpen ? (
                    <section style={{ display: 'grid', gap: 10, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '1fr 1fr' }}>
                        <Input size="large" value={groupName} onChange={event => setGroupName(event.target.value)} placeholder={t('commissions.group')} aria-label={t('commissions.group')} maxLength={160} style={{ minHeight: 48 }} />
                        <Input size="large" value={notes} onChange={event => setNotes(event.target.value)} placeholder={t('commissions.notes')} aria-label={t('commissions.notes')} maxLength={500} style={{ minHeight: 48 }} />
                    </section>
                ) : (
                    <Button icon={<PlusOutlined />} style={{ minHeight: 44 }} onClick={() => setDetailsOpen(true)}>{t('commissions.addDetails')}</Button>
                )}
            </Space>

            {/* Fuera del Space: adentro, sticky no funciona. */}
            <div
                style={{
                    position: 'sticky', bottom: mobileNav ? 64 : 0, zIndex: 5, marginTop: 16, padding: '12px 16px', background: '#fff', border: '1px solid #E3E7ED',
                    borderRadius: '12px 12px 0 0', display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center',
                }}
            >
                {provider && chosen.length > 0 ? (
                    <span>
                        <span style={{ display: 'block', fontSize: 24, fontWeight: 800, color: TONE.money.color, fontVariantNumeric: 'tabular-nums' }}>{money(total)}</span>
                        <span style={{ fontSize: 14, color: TONE.muted.color }}>
                            {formatTranslation(t(chosen.length === 1 ? 'commissions.barOne' : 'commissions.barMany'), { count: chosen.length, date: formatDateLabel(nextTuesday(today), language) })}
                        </span>
                    </span>
                ) : <Text style={{ fontSize: 15 }}>{t(provider ? 'commissions.needOrder' : 'commissions.needProvider')}</Text>}
                <Button type="primary" size="large" icon={<CheckOutlined />} loading={saving} disabled={!provider || chosen.length === 0 || loading} style={{ minHeight: 52, fontSize: 16, flex: narrow ? '1 1 100%' : undefined }} onClick={() => void save()}>
                    {chosen.length > 1 ? formatTranslation(t('commissions.saveMany'), { count: chosen.length }) : t('commissions.save')}
                </Button>
            </div>
        </div>
    );
};

export default RegisterTab;
