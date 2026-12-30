import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Grid, Spin, Typography, message } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import CostsPanel from '../components/resultados/CostsPanel';
import DailyCostPanel from '../components/resultados/DailyCostPanel';
import PurchaseModal from '../components/resultados/PurchaseModal';
import VendorDrawer from '../components/resultados/VendorDrawer';
import { GROUP_TONE, heading, panel } from '../components/resultados/resultTones';
import { TONE } from '../components/comisiones/tones';
import { useCan } from '../hooks/useCan';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { SPEND_GROUPS, buildMonth, isPartial, monthsWithData, perHundred, type PurchaseCategory, type ResultsData, type SpendGroup } from '../domain/resultados/results';
import { addDays } from '../domain/personal/week';
import { todayInCostaRica } from '../domain/ventas/periods';
import { getResults, setPurchaseCategory, voidManualPurchase } from '../services/results';
import type { TranslationKey } from '../i18n/translations';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';

const plain: React.CSSProperties = { font: 'inherit', textAlign: 'left', cursor: 'pointer', background: 'none', border: 'none', padding: 0 };
const figure: React.CSSProperties = { fontSize: 'clamp(20px, 11cqw, 34px)', lineHeight: 1.2, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };

/** Lo que entró contra lo que salió, por mes. */
const Results: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const { can } = useCan();
    const narrow = Grid.useBreakpoint().md === false;
    const clientId = activeClient?.id ?? '';
    const canEdit = can('payables.manage');
    const today = todayInCostaRica();
    const current = today.slice(0, 7);
    const [data, setData] = useState<ResultsData | null>(null);
    const [failed, setFailed] = useState(false);
    const [month, setMonth] = useState(current);
    const [group, setGroup] = useState<SpendGroup | null>(null);
    const [vendorKey, setVendorKey] = useState<string | null>(null);
    const [allVendors, setAllVendors] = useState(false);
    const [saving, setSaving] = useState(false);
    const [buying, setBuying] = useState(false);
    const request = useRef(0);

    const load = useCallback(async () => {
        if (!clientId) return;
        const id = ++request.current;
        setFailed(false);
        try {
            const next = await getResults(clientId, `${addDays(`${current}-15`, -335).slice(0, 7)}-01`, today);
            if (id === request.current) setData(next);
        } catch (cause) {
            console.error(cause);
            if (id === request.current) setFailed(true);
        }
    }, [clientId, current, today]);

    useEffect(() => { setData(null); void load(); }, [load]);

    const months = useMemo(() => (data ? monthsWithData(data, current) : []), [data, current]);
    const results = useMemo(() => (data ? months.map(key => buildMonth(data, key)) : []), [data, months]);
    const result = results.find(item => item.month === month) ?? results[results.length - 1];

    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const money = (value: number, currency: 'CRC' | 'USD' = 'CRC') => formatMoney(value, currency === 'USD' ? 'usd' : 'crc', language);
    const whole = (value: number) => `${value < 0 ? '−' : ''}₡${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.abs(value))}`;
    const short = (value: number) => (value === 0 ? '—' : `₡${new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`);
    const monthName = (key: string, style: 'short' | 'long' = 'long') => new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }).format(new Date(`${key}-15T12:00:00Z`));
    const day = (iso: string) => formatDateLabel(iso, language);

    const categorize = async (scope: 'vendor' | 'doc', key: string, category: PurchaseCategory | null) => {
        setSaving(true);
        try {
            await setPurchaseCategory(clientId, scope, key, category);
            await load();
        } catch (cause) {
            console.error(cause);
            message.error(t('results.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    const removePurchase = async (id: string) => {
        setSaving(true);
        try {
            await voidManualPurchase(clientId, id);
            message.success(t('results.buy.removed'));
            await load();
        } catch (cause) {
            console.error(cause);
            message.error(t('results.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    if (failed && !data) {
        return <Alert type="error" showIcon message={t('results.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />;
    }
    if (!data || !result) return <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}><Spin size="large" /></div>;

    const index = months.indexOf(result.month);
    const partial = isPartial(result);
    const { missing } = result;
    const spentOf100 = perHundred(result.spent, result.income);
    const foodOf100 = perHundred(result.groups.comida + result.groups.bebida, result.income);
    const over = result.left < 0;
    const groups = SPEND_GROUPS.filter(key => result.groups[key] > 0);
    const scale = Math.max(result.income, result.spent, 1);
    const topMonth = Math.max(1, ...results.map(item => Math.max(item.income, item.spent)));
    // Con un color elegido, cada proveedor muestra solo lo de ese color.
    const vendors = group
        ? result.vendors.filter(item => item.byGroup[group] !== undefined).map(item => ({ ...item, group, total: item.byGroup[group] ?? 0 })).sort((a, b) => b.total - a.total)
        : result.vendors;
    const topVendor = Math.max(1, ...vendors.map(vendor => vendor.total));
    const limit = narrow ? 5 : 8;
    const vendor = result.vendors.find(item => item.key === vendorKey);
    const groupName = (key: SpendGroup) => t(`results.group.${key}` as TranslationKey);
    const leftTone = over ? TONE.late : partial ? TONE.warn : TONE.paid;
    const box: React.CSSProperties = { borderRadius: 16, padding: narrow ? '14px 16px' : '18px 20px', minWidth: 0, containerType: 'inline-size' };
    const toCosts = () => document.getElementById('gastos-del-mes')?.scrollIntoView({ block: 'start' });
    const mail = data.mail_checked;
    const mailWhen = mail?.at ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Costa_Rica' }).format(new Date(mail.at)) : t('results.mail.never');
    const lines = [
        missing.payroll && t('results.missing.payroll'),
        missing.expenses.length > 0 && formatTranslation(t('results.missing.expenses'), { names: missing.expenses.join(', ') }),
        missing.rate && t('results.missing.rate'),
        missing.unsorted > 0 && formatTranslation(t(missing.unsorted === 1 ? 'results.missing.unsortedOne' : 'results.missing.unsorted'), { count: missing.unsorted }),
        missing.mailFrom && formatTranslation(t('results.missing.mail'), { date: day(missing.mailFrom) }),
    ].filter((line): line is string => Boolean(line));
    const arrow = (step: -1 | 1) => (
        <Button aria-label={t(step < 0 ? 'results.prev' : 'results.next')} icon={step < 0 ? <LeftOutlined /> : <RightOutlined />} disabled={!months[index + step]} onClick={() => { setMonth(months[index + step]); setGroup(null); }} style={{ width: 48, height: 48 }} />
    );

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: narrow ? 14 : 20, maxWidth: 1180 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <Typography.Title level={2} style={{ margin: 0 }}>{t('nav.results')}</Typography.Title>
                    <Typography.Text type="secondary" style={{ fontSize: 15 }}>{t('results.subtitle')}</Typography.Text>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: narrow ? '100%' : undefined, justifyContent: 'space-between' }}>
                    {arrow(-1)}
                    <span style={{ textAlign: 'center', minWidth: 150 }}>
                        <span style={{ display: 'block', fontSize: 20, fontWeight: 800, textTransform: 'capitalize' }}>{monthName(result.month)}</span>
                        {result.lastDay && <span style={{ display: 'block', fontSize: 14, color: '#5B6472' }}>{formatTranslation(t('results.until'), { date: day(result.lastDay) })}</span>}
                    </span>
                    {arrow(1)}
                </div>
            </div>
            {failed && <Alert type="error" showIcon message={t('results.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />}

            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))' }}>
                <div style={{ ...box, ...TONE.money }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{t('results.in')}</div>
                    <div style={figure} data-testid="results-in">{whole(result.income)}</div>
                    <div style={{ fontSize: 14 }}>{t('results.inHint')}</div>
                </div>
                <div style={{ ...box, background: '#fff', border: '1px solid #E3E7ED', color: '#1F2937' }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{t('results.out')}</div>
                    <div style={figure} data-testid="results-out">{whole(result.spent)}</div>
                    <div style={{ fontSize: 14 }}>{spentOf100 === null ? '—' : formatTranslation(t('results.of100'), { amount: spentOf100 })}</div>
                </div>
                <div style={{ ...box, ...leftTone }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{t(over ? 'results.short' : 'results.left')}</div>
                    <div style={figure} data-testid="results-left">{whole(Math.abs(result.left))}</div>
                    <div style={{ fontSize: 14 }}>{t(partial ? 'results.partial' : 'results.leftHint')}</div>
                </div>
                <div style={{ ...box, ...GROUP_TONE.comida }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{t('results.food')}</div>
                    <div style={figure} data-testid="results-food">{foodOf100 === null ? '—' : `${foodOf100} %`}</div>
                    <div style={{ fontSize: 14 }}>{t(missing.unsorted > 0 ? 'results.foodAtLeast' : 'results.foodHint')}</div>
                </div>
            </div>

            {lines.length > 0 && (
                <div role="note" style={{ ...TONE.warn, borderRadius: 12, padding: '12px 16px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ fontSize: 15, minWidth: 0 }}>
                        <strong>{t('results.missing.title')}</strong>
                        <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{lines.map(line => <li key={line}>{line}</li>)}</ul>
                    </div>
                    {canEdit && (missing.payroll || missing.expenses.length > 0 || missing.rate) && <Button onClick={toCosts} style={{ minHeight: 48 }}>{t('results.missing.fill')}</Button>}
                </div>
            )}

            <section style={{ ...panel, padding: narrow ? 14 : 20, display: 'grid', gap: 14 }}>
                <h2 style={heading}>{t('results.bar')}</h2>
                {groups.length === 0 ? <div style={{ fontSize: 15, color: '#5B6472' }}>{t('results.nothing')}</div> : (
                    <>
                        <div aria-hidden style={{ position: 'relative', display: 'flex', gap: 2, height: 40, borderRadius: 8, overflow: 'hidden', background: over ? TONE.late.background : TONE.paid.background }}>
                            {groups.map(key => <div key={key} style={{ width: `${(result.groups[key] / scale) * 100}%`, minWidth: 4, boxSizing: 'border-box', background: key === 'sin' ? '#fff' : GROUP_TONE[key].color, border: key === 'sin' ? `2px dashed ${GROUP_TONE.sin.color}` : undefined, opacity: group && group !== key ? 0.25 : 1 }} />)}
                            {over && result.income > 0 && <div style={{ position: 'absolute', top: 0, bottom: 0, left: `calc(${(result.income / scale) * 100}% - 2px)`, width: 4, background: '#111827', outline: '2px solid #fff' }} />}
                        </div>
                        {over && result.income > 0 && <div style={{ fontSize: 15, color: TONE.late.color, fontWeight: 600 }}>{t('results.overLine')}</div>}
                        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: narrow ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(170px, 1fr))' }}>
                            {groups.map(key => {
                                const tone = GROUP_TONE[key];
                                const on = group === key;
                                const part = perHundred(result.groups[key], result.income);
                                return (
                                    <button key={key} type="button" aria-pressed={on} onClick={() => setGroup(on ? null : key)} style={{ ...plain, minHeight: 64, padding: '8px 14px', borderRadius: 12, background: on ? tone.color : tone.background, color: on ? '#fff' : tone.color, border: key === 'sin' ? `2px dashed ${tone.color}` : '2px solid transparent' }}>
                                        <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{groupName(key)}</span>
                                        <span style={{ display: 'block', fontSize: 20, fontWeight: 800 }}>{part === null ? '—' : `₡${part}`}</span>
                                        <span style={{ display: 'block', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{whole(result.groups[key])}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </section>

            <DailyCostPanel result={result} narrow={narrow} whole={whole} />

            <div style={{ display: 'grid', gap: narrow ? 14 : 20, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1.2fr)', alignItems: 'start' }}>
                <section style={{ ...panel, padding: narrow ? 14 : 20 }}>
                    <h2 style={heading}>{t('results.byMonth')}</h2>
                    <div style={{ display: 'flex', gap: 16, fontSize: 14, margin: '8px 0 12px' }}>
                        <span><span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: TONE.money.color, marginRight: 6 }} />{t('results.in')}</span>
                        <span><span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: TONE.muted.color, marginRight: 6 }} />{t('results.out')}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${results.length}, minmax(0, 1fr))`, gap: 6 }}>
                        {results.map(item => {
                            const on = item.month === result.month;
                            const bar = (value: number, color: string) => <span style={{ flex: 1, maxWidth: 40, height: value > 0 ? `max(4px, ${(value / topMonth) * 100}%)` : 2, borderRadius: '6px 6px 0 0', background: color, opacity: on ? 1 : 0.45 }} />;
                            return (
                                <button key={item.month} type="button" aria-pressed={on} aria-label={`${monthName(item.month)}: ${t('results.in')} ${whole(item.income)}, ${t('results.out')} ${whole(item.spent)}`} onClick={() => { setMonth(item.month); setGroup(null); }} style={{ ...plain, textAlign: 'center', borderRadius: 10, padding: '8px 4px', background: on ? '#F3F6FB' : 'transparent' }}>
                                    <span style={{ display: 'flex', gap: 4, alignItems: 'flex-end', justifyContent: 'center', height: narrow ? 120 : 190 }}>{bar(item.income, TONE.money.color)}{bar(item.spent, TONE.muted.color)}</span>
                                    <span style={{ display: 'block', fontSize: 14, fontWeight: on ? 800 : 500, marginTop: 6 }}>{monthName(item.month, 'short')}</span>
                                    <span style={{ display: 'block', fontSize: 13, color: TONE.money.color, fontWeight: 600 }}>{short(item.income)}</span>
                                    <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color, fontWeight: 600 }}>{short(item.spent)}</span>
                                </button>
                            );
                        })}
                    </div>
                </section>

                <section style={{ ...panel, padding: narrow ? 14 : 20 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 44 }}>
                        <h2 style={heading}>{t('results.byVendor')}</h2>
                        {group && <Button onClick={() => setGroup(null)} style={{ minHeight: 44 }}>{groupName(group)} ×</Button>}
                    </div>
                    {mail && <div style={{ fontSize: 14, marginBottom: 8, color: mail.failing ? TONE.late.color : '#5B6472', fontWeight: mail.failing ? 600 : 400 }}>{formatTranslation(t(mail.failing ? 'results.mail.fail' : 'results.mail.ok'), { when: mailWhen })}</div>}
                    {vendors.length === 0 && <div style={{ fontSize: 15, color: '#5B6472' }}>{t(group === 'planilla' || group === 'fijos' ? 'results.noVendorsCosts' : 'results.noVendors')}</div>}
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>
                        {(allVendors ? vendors : vendors.slice(0, limit)).map(item => (
                            <button key={item.key} type="button" onClick={() => setVendorKey(item.key)} style={{ ...plain, width: '100%', minHeight: 52, padding: '6px 0', color: '#1F2937' }}>
                                <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 15 }}>
                                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                                    <span style={{ fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{whole(item.total)}</span>
                                </span>
                                <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                                    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', height: 10, boxSizing: 'border-box', width: `max(4px, ${(Math.max(0, item.total) / topVendor) * 100}%)`, borderRadius: 5, background: item.group === 'sin' ? '#fff' : GROUP_TONE[item.group].color, border: item.group === 'sin' ? `2px dashed ${GROUP_TONE.sin.color}` : undefined }} /></span>
                                    <span style={{ fontSize: 13, color: GROUP_TONE[item.group].color, fontWeight: 600, width: 96, textAlign: 'right' }}>{groupName(item.group)}</span>
                                </span>
                            </button>
                        ))}
                    </div>
                    {vendors.length > limit && <Button type="link" style={{ minHeight: 44, paddingInline: 0 }} onClick={() => setAllVendors(value => !value)}>{allVendors ? t('payables.history.fewerVendors') : formatTranslation(t('payables.history.moreVendors'), { count: vendors.length })}</Button>}
                    {canEdit && <Button block onClick={() => setBuying(true)} style={{ minHeight: 48, marginTop: 10 }}>{t('results.buy.open')}</Button>}
                </section>
            </div>

            <CostsPanel key={result.month} clientId={clientId} result={result} monthLabel={monthName(result.month)} narrow={narrow} canEdit={canEdit} money={money} onSaved={load} />

            <details style={{ ...panel, padding: narrow ? 14 : 20 }}>
                <summary style={{ ...heading, cursor: 'pointer', minHeight: 28 }}>{t('results.how')}</summary>
                <ul style={{ fontSize: 15, lineHeight: 1.6, paddingLeft: 20, margin: '10px 0 0' }}>
                    <li>{t('results.how.income')}{result.internal > 0 ? ` ${formatTranslation(t('results.how.internal'), { amount: whole(result.internal) })}` : ''}</li>
                    <li>{t('results.how.purchases')}</li>
                    <li>{t('results.how.stock')}</li>
                    <li>{t('results.how.fixed')}</li>
                    {result.personal !== 0 && <li>{formatTranslation(t('results.how.personal'), { amount: whole(result.personal) })}</li>}
                    {result.commissions > 0 && <li>{formatTranslation(t('results.how.commissions'), { amount: whole(result.commissions) })}</li>}
                </ul>
            </details>

            {vendor && <VendorDrawer vendor={vendor} narrow={narrow} canEdit={canEdit} saving={saving} money={money} day={day} onCategory={(scope, key, category) => void categorize(scope, key, category)} onRemove={id => void removePurchase(id)} onClose={() => setVendorKey(null)} />}
            {buying && <PurchaseModal clientId={clientId} docs={data.docs} today={today} day={day} onClose={() => setBuying(false)} onSaved={load} />}
        </div>
    );
};

export default Results;
