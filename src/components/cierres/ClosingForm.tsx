import React, { useState } from 'react';
import { Button, Input, Segmented } from 'antd';
import { CalculatorOutlined } from '@ant-design/icons';
import { InputNumber } from '../common/NumberField';
import { TONE } from '../comisiones/tones';
import CardLots from './CardLots';
import { lotTotal, type CardCurrency, type LotRow } from '../../domain/cierres/lots';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

const DENOMINATIONS = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5];

export interface ClosingFormState {
    closedBy: string;
    cashCounted: number | null;
    includesFloat: boolean;
    openingFloat: number | null;
    cashUsd: number | null;
    usdRate: number | null;
    withdrawals: number | null;
    withdrawalsNote: string;
    cardCrc: number | null;
    cardUsd: number | null;
    /** Detalle por lote; cardCrc y cardUsd son su suma. */
    lots: LotRow[];
    transfers: number | null;
    notes: string;
    explanation: string;
}

interface ClosingFormProps {
    form: ClosingFormState;
    defaultFloat: number;
    money: (value: number, usd?: boolean) => string;
    /** Tarjetas según Invu, para comparar mientras se anota; null si no ha llegado. El efectivo sigue a ciegas. */
    invuCards: Record<CardCurrency, number> | null;
    tolerance: Record<CardCurrency, number>;
    /** Propinas que entraron por el datáfono, en colones. */
    cardTips: Record<CardCurrency, number>;
    /** Aviso listo para mostrar si ese lote ya está en otro cierre. */
    repeatedIn: (row: LotRow) => string | null;
    onChange: (patch: Partial<ClosingFormState>) => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section style={{ background: '#F6F8FB', borderRadius: 14, padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{title}</div>
        {children}
    </section>
);

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
    <label style={{ display: 'block', minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{label}</span>
        {children}
        {hint && <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color, marginTop: 2 }}>{hint}</span>}
    </label>
);

const grid: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' };

const ClosingForm: React.FC<ClosingFormProps> = ({ form, defaultFloat, money, invuCards, tolerance, cardTips, repeatedIn, onChange }) => {
    const { t } = useLanguage();
    const [counterOpen, setCounterOpen] = useState(false);
    const [bills, setBills] = useState<Record<number, number | null>>({});
    const counted = round2(DENOMINATIONS.reduce((sum, value) => sum + value * (bills[value] ?? 0), 0));
    const openingFloat = form.openingFloat ?? defaultFloat;
    const usdInColones = round2((form.cashUsd ?? 0) * (form.usdRate ?? 0));
    const cashSales = round2((form.cashCounted ?? 0) + usdInColones - (form.includesFloat ? openingFloat : 0) + (form.withdrawals ?? 0));
    // Contó menos colones que el fondo: lo más probable es que el fondo se quedó en la caja.
    const floatLeft = form.includesFloat && form.cashCounted !== null && form.cashCounted < openingFloat;

    const setLots = (currency: CardCurrency, rows: LotRow[]) => onChange({
        lots: [...form.lots.filter(row => row.currency !== currency), ...rows],
        [currency === 'crc' ? 'cardCrc' : 'cardUsd']: lotTotal(rows, currency),
    });

    const amount = (key: 'cashCounted' | 'openingFloat' | 'cashUsd' | 'usdRate' | 'withdrawals' | 'transfers') => (
        <InputNumber
            min={0}
            precision={2}
            controls={false}
            value={form[key]}
            onChange={value => onChange({ [key]: value })}
            placeholder="—"
            style={{ width: '100%' }}
            styles={{ input: { height: 46, fontSize: 18, fontWeight: 600 } }}
        />
    );

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
            <Field label={t('closings.form.closedBy')}>
                <Input size="large" value={form.closedBy} onChange={event => onChange({ closedBy: event.target.value })} maxLength={120} style={{ minHeight: 46 }} />
            </Field>

            <Section title={t('closings.method.cash')}>
                <div style={grid}>
                    <Field label={t('closings.form.cashCounted')} hint={t('closings.form.cashHelp')}>{amount('cashCounted')}</Field>
                    <Field label={t('closings.form.cashUsd')} hint={(form.cashUsd ?? 0) > 0 ? `${t('closings.form.usdEquivalent')}: ${money(usdInColones)}` : undefined}>{amount('cashUsd')}</Field>
                    {(form.cashUsd ?? 0) > 0 && <Field label={t('closings.form.usdRate')}>{amount('usdRate')}</Field>}
                </div>
                <Button icon={<CalculatorOutlined />} style={{ minHeight: 44, justifySelf: 'start' }} aria-expanded={counterOpen} onClick={() => setCounterOpen(prev => !prev)}>
                    {t('closings.counter.title')}
                </Button>
                {counterOpen && (
                    <div style={{ background: '#fff', borderRadius: 12, padding: 12 }}>
                        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
                            {DENOMINATIONS.map(value => (
                                <label key={value}>
                                    <span style={{ display: 'block', fontSize: 14 }}>{value.toLocaleString('es-CR')}</span>
                                    <InputNumber
                                        min={0}
                                        precision={0}
                                        controls={false}
                                        value={bills[value] ?? null}
                                        onChange={count => setBills(prev => ({ ...prev, [value]: count }))}
                                        style={{ width: '100%', minHeight: 44 }}
                                        placeholder="0"
                                    />
                                </label>
                            ))}
                        </div>
                        <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: 20 }}>{money(counted)}</strong>
                            <Button type="primary" style={{ minHeight: 44 }} onClick={() => { onChange({ cashCounted: counted }); setCounterOpen(false); }}>
                                {t('closings.counter.apply')}
                            </Button>
                        </div>
                    </div>
                )}

                <div>
                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{t('closings.form.floatQuestion')}</div>
                    <Segmented
                        size="large"
                        style={{ background: '#E3E7ED', maxWidth: '100%' }}
                        value={form.includesFloat ? 'yes' : 'no'}
                        onChange={value => onChange({ includesFloat: value === 'yes' })}
                        options={[
                            { value: 'yes', label: t('closings.form.floatYes') },
                            { value: 'no', label: t('closings.form.floatNo') },
                        ]}
                    />
                </div>
                {floatLeft && (
                    <div style={{ ...TONE.warn, borderRadius: 10, padding: '10px 12px', fontSize: 14, fontWeight: 600 }}>
                        {formatTranslation(t('closings.form.floatWarning'), { amount: money(openingFloat) })}
                    </div>
                )}
                <div style={grid}>
                    {form.includesFloat && <Field label={t('closings.form.openingFloat')}>{amount('openingFloat')}</Field>}
                    <Field label={t('closings.form.withdrawals')}>{amount('withdrawals')}</Field>
                    {(form.withdrawals ?? 0) > 0 && (
                        <Field label={`${t('closings.form.withdrawalsNote')} *`}>
                            <Input size="large" value={form.withdrawalsNote} onChange={event => onChange({ withdrawalsNote: event.target.value })} maxLength={500} style={{ minHeight: 46 }} />
                        </Field>
                    )}
                </div>
                {form.cashCounted !== null && (
                    <div style={{ ...TONE.money, borderRadius: 12, padding: '10px 14px' }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{t('closings.compare.cashSales')}</div>
                        <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(cashSales)}</div>
                    </div>
                )}
            </Section>

            <Section title={t('closings.form.dataphone')}>
                <div style={{ ...grid, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
                    {(['crc', 'usd'] as const).map(currency => (
                        <CardLots
                            key={currency}
                            currency={currency}
                            title={t(currency === 'crc' ? 'closings.form.cardCrc' : 'closings.form.cardUsd')}
                            rows={form.lots.filter(row => row.currency === currency)}
                            invu={invuCards ? invuCards[currency] : null}
                            tolerance={tolerance[currency]}
                            money={value => money(value, currency === 'usd')}
                            tipsNote={cardTips[currency] > 0 ? formatTranslation(t('closings.lot.tips'), { amount: money(cardTips[currency]) }) : null}
                            repeatedIn={repeatedIn}
                            onChange={rows => setLots(currency, rows)}
                        />
                    ))}
                </div>
                <div style={grid}>
                    <Field label={t('closings.form.transfers')}>{amount('transfers')}</Field>
                </div>
            </Section>

            <Field label={t('closings.form.notes')}>
                <Input.TextArea rows={2} value={form.notes} onChange={event => onChange({ notes: event.target.value })} maxLength={1000} />
            </Field>
        </div>
    );
};

export default ClosingForm;
