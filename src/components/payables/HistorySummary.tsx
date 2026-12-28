import React, { useState } from 'react';
import { Button, Segmented } from 'antd';
import { TONE } from '../comisiones/tones';
import { METHOD_TONE } from './historyTones';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Bar, Totals } from '../../domain/cxp/history';
import type { Currency, PayMethod } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

const PALE = '#BFD0F7';

interface HistorySummaryProps {
    narrow: boolean;
    monthLabel: string;
    totals: Totals;
    count: number;
    /** null: no se pudieron revisar los comprobantes. */
    missing: number | null;
    missingOn: boolean;
    onMissing: () => void;
    currency: Currency;
    /** Solo cuando hay pagos en las dos monedas. */
    showCurrency: boolean;
    onCurrency: (currency: Currency) => void;
    months: readonly Bar[];
    month: string;
    onMonth: (month: string) => void;
    vendors: readonly Bar[];
    vendorId: string;
    vendorName: (id: string) => string;
    onVendor: (id: string) => void;
    methods: readonly Bar<PayMethod>[];
    method: PayMethod | '';
    onMethod: (method: PayMethod) => void;
    money: (value: number, currency: Currency) => string;
}

const label: React.CSSProperties = { fontSize: 15, fontWeight: 600, marginBottom: 4 };
const figure: React.CSSProperties = {
    fontSize: 'clamp(20px, 11cqw, 36px)', lineHeight: 1.2, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
};
const plain: React.CSSProperties = { font: 'inherit', textAlign: 'left', cursor: 'pointer', background: 'none', border: 'none', padding: 0 };
const heading: React.CSSProperties = { fontSize: 15, fontWeight: 700, marginBottom: 10, color: '#1F2937' };

/** Resumen del mes. Cada cuadro, barra y color filtra la lista de abajo. */
const HistorySummary: React.FC<HistorySummaryProps> = ({
    narrow, monthLabel, totals, count, missing, missingOn, onMissing, currency, showCurrency, onCurrency,
    months, month, onMonth, vendors, vendorId, vendorName, onVendor, methods, method, onMethod, money,
}) => {
    const { t, language } = useLanguage();
    const topCount = narrow ? 3 : 5;
    const [allVendors, setAllVendors] = useState(false);
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const short = (value: number) => (value === 0 ? '—' : `${currency === 'USD' ? '$' : '₡'}${new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: value >= 1_000_000 ? 1 : 0 }).format(value)}`);
    const monthName = (key: string, style: 'short' | 'long') =>
        new Intl.DateTimeFormat(locale, { month: style, ...(style === 'long' ? { year: 'numeric' as const } : {}), timeZone: 'UTC' }).format(new Date(`${key}-15T12:00:00Z`));

    const topMonth = Math.max(1, ...months.map(bar => bar.total));
    const topVendor = Math.max(1, ...vendors.map(bar => bar.total));
    const methodTotal = methods.reduce((total, bar) => total + bar.total, 0);
    // El proveedor elegido se ve siempre, aunque no esté entre los primeros.
    const shownVendors = allVendors ? vendors : vendors.filter((bar, index) => index < topCount || bar.key === vendorId);

    const box: React.CSSProperties = { borderRadius: 12, padding: narrow ? '12px 14px' : '16px 18px', minWidth: 0 };
    const panel: React.CSSProperties = { border: '1px solid #E3E7ED', borderRadius: 12, padding: narrow ? 12 : 16, minWidth: 0 };
    const missingTone = missing === null ? TONE.muted : missing > 0 ? TONE.warn : TONE.paid;

    return (
        <div style={{ background: '#fff', border: '1px solid #E3E7ED', borderRadius: 16, padding: narrow ? 12 : 20, display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
                <div style={{ ...box, background: TONE.paid.background, color: TONE.paid.color }}>
                    <div style={label}>{formatTranslation(t('payables.history.totalPaid'), { month: monthLabel })}</div>
                    <div style={{ containerType: 'inline-size' }}>
                        {(totals.CRC > 0 || totals.USD === 0) && <div style={figure} data-testid="history-total">{money(totals.CRC, 'CRC')}</div>}
                        {totals.USD > 0 && <div style={figure}>{money(totals.USD, 'USD')}</div>}
                    </div>
                    <div style={{ fontSize: 14, marginTop: 4 }}>
                        {formatTranslation(t(count === 1 ? 'payables.history.paymentOne' : 'payables.history.paymentCount'), { count })}
                        {vendorId ? ` · ${vendorName(vendorId)}` : ''}
                        {method ? ` · ${t(`payables.method.${method}` as TranslationKey)}` : ''}
                    </div>
                </div>
                <button
                    type="button"
                    aria-pressed={missingOn}
                    disabled={!missing && !missingOn}
                    onClick={onMissing}
                    style={{ ...plain, ...box, background: missingTone.background, color: missingTone.color, border: `2px solid ${missingOn ? missingTone.color : 'transparent'}`, cursor: missing || missingOn ? 'pointer' : 'default' }}
                >
                    <div style={label}>{t('payables.history.noReceipt')}</div>
                    <div style={{ ...figure, fontSize: narrow ? 28 : 34 }} data-testid="history-missing">{missing ?? '—'}</div>
                    <div style={{ fontSize: 14, marginTop: 4 }}>
                        {missing === null
                            ? t('payables.history.receiptsUnknown')
                            : missingOn
                                ? t('payables.history.showAll')
                                : missing > 0 ? t('payables.history.tapToSee') : t('payables.history.allReceipts')}
                    </div>
                </button>
            </div>

            {showCurrency && (
                <Segmented
                    value={currency}
                    onChange={value => onCurrency(value as Currency)}
                    options={[{ value: 'CRC', label: '₡' }, { value: 'USD', label: '$' }]}
                    style={{ justifySelf: 'start' }}
                />
            )}

            {methods.length > 0 && (
                <div style={panel}>
                    <div style={heading}>{t('payables.history.byMethod')}</div>
                    <div aria-hidden style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: '#E3E7ED', marginBottom: 10 }}>
                        {methods.map(bar => (
                            <div key={bar.key} style={{ width: `${(bar.total / (methodTotal || 1)) * 100}%`, background: METHOD_TONE[bar.key].color, opacity: method && method !== bar.key ? 0.25 : 1 }} />
                        ))}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {methods.map(bar => {
                            const tone = METHOD_TONE[bar.key];
                            const on = method === bar.key;
                            return (
                                <button
                                    key={bar.key}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => onMethod(bar.key)}
                                    style={{
                                        ...plain, minHeight: 48, padding: '6px 14px', borderRadius: 10, flex: narrow ? '1 1 45%' : '0 1 auto',
                                        background: on ? tone.color : tone.background, color: on ? '#fff' : tone.color,
                                    }}
                                >
                                    <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{t(`payables.method.${bar.key}` as TranslationKey)}</span>
                                    <span style={{ display: 'block', fontSize: 15, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(bar.total, currency)}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1.2fr)' }}>
                <div style={panel}>
                    <div style={heading}>{t('payables.history.byMonth')}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))`, gap: 6 }}>
                        {months.map(bar => {
                            const on = bar.key === month;
                            return (
                                <button
                                    key={bar.key}
                                    type="button"
                                    aria-pressed={on}
                                    aria-label={`${monthName(bar.key, 'long')}: ${money(bar.total, currency)}`}
                                    onClick={() => onMonth(bar.key)}
                                    style={{ ...plain, textAlign: 'center', borderRadius: 8, padding: '4px 0', background: on ? TONE.money.background : 'transparent', color: on ? TONE.money.color : '#4B5563' }}
                                >
                                    <span style={{ display: 'block', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{short(bar.total)}</span>
                                    <span style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', height: narrow ? 110 : 190, margin: '4px 0' }}>
                                        <span style={{ width: '62%', maxWidth: 44, height: bar.total > 0 ? `max(4px, ${(bar.total / topMonth) * 100}%)` : 2, borderRadius: '6px 6px 0 0', background: bar.total === 0 ? '#D5DAE1' : on ? TONE.money.color : PALE }} />
                                    </span>
                                    <span style={{ display: 'block', fontSize: 14, fontWeight: on ? 800 : 500 }}>{monthName(bar.key, 'short')}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div style={panel}>
                    <div style={heading}>{t('payables.history.byVendor')}</div>
                    {vendors.length === 0 && <div style={{ fontSize: 15, color: '#5B6472' }}>{t('payables.history.noneInMonth')}</div>}
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
                        {shownVendors.map(bar => {
                            const on = bar.key === vendorId;
                            return (
                                <button
                                    key={bar.key}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => onVendor(bar.key)}
                                    style={{ ...plain, width: '100%', minHeight: 44, padding: '4px 8px', borderRadius: 8, background: on ? TONE.money.background : 'transparent', color: '#1F2937' }}
                                >
                                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14 }}>
                                        <span style={{ fontWeight: on ? 800 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{vendorName(bar.key)}</span>
                                        <span style={{ fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(bar.total, currency)}</span>
                                    </span>
                                    <span style={{ display: 'block', height: 10, marginTop: 4, width: `max(4px, ${(bar.total / topVendor) * 100}%)`, borderRadius: 5, background: vendorId && !on ? PALE : TONE.money.color }} />
                                </button>
                            );
                        })}
                    </div>
                    {vendors.length > topCount && (
                        <Button type="link" style={{ minHeight: 44, paddingInline: 8 }} onClick={() => setAllVendors(value => !value)}>
                            {allVendors ? t('payables.history.fewerVendors') : formatTranslation(t('payables.history.moreVendors'), { count: vendors.length })}
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default HistorySummary;
