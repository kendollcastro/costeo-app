import React from 'react';
import { Button } from 'antd';
import { InputNumber } from '../common/NumberField';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import type { PayPlan } from '../../domain/cxp/payPlan';
import { formatTranslation } from '../../utils/planilla';

interface PaySummaryProps {
    plan: PayPlan;
    /** Lo que se ve en el campo grande. */
    amount: number | null;
    /** Lo escrito que no cabe en las facturas. */
    leftover: number;
    symbol: string;
    narrow: boolean;
    money: (value: number) => string;
    onAmount: (value: number | null) => void;
    overdue: { count: number; total: number } | null;
    all: { count: number; total: number };
    onOverdue: () => void;
    onAll: () => void;
    onClear: () => void;
}

const label: React.CSSProperties = { fontSize: 15, fontWeight: 600, marginBottom: 4 };
/** El número crece hasta donde quepa en su cuadro: nunca se corta ni se sale. */
const figure: React.CSSProperties = {
    fontSize: 'clamp(20px, 11.5cqw, 36px)', lineHeight: 1.2, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
};

/** Le debés − vas a pagar = queda debiendo. Se recalcula mientras se escribe. */
const PaySummary: React.FC<PaySummaryProps> = ({
    plan, amount, leftover, symbol, narrow, money, onAmount, overdue, all, onOverdue, onAll, onClear,
}) => {
    const { t } = useLanguage();
    const box: React.CSSProperties = { borderRadius: 12, padding: narrow ? '12px 14px' : '16px 18px', minWidth: 0 };
    const measured: React.CSSProperties = { containerType: 'inline-size' };
    const leftTone = plan.left <= 0 ? TONE.paid : plan.paying > 0 ? TONE.warn : TONE.muted;
    const progress = [
        plan.full > 0 && formatTranslation(t(plan.full === 1 ? 'payables.pay.fullOne' : 'payables.pay.fullCount'), { count: plan.full }),
        plan.partial > 0 && formatTranslation(t(plan.partial === 1 ? 'payables.pay.partialOne' : 'payables.pay.partialCount'), { count: plan.partial }),
        plan.untouched > 0 && formatTranslation(t('payables.pay.untouched'), { count: plan.untouched }),
    ].filter(Boolean).join(' · ');

    return (
        <div style={{ background: '#fff', border: '1px solid #E3E7ED', borderRadius: 16, padding: narrow ? 12 : 20 }}>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 1fr)' }}>
                <div style={{ ...box, background: TONE.late.background, color: TONE.late.color }}>
                    <div style={label}>{t('payables.pay.owed')}</div>
                    <div style={measured}><div style={figure}>{money(plan.owed)}</div></div>
                    {overdue && <div style={{ fontSize: 14, marginTop: 4 }}>{formatTranslation(t('payables.pay.owedOverdue'), { amount: money(overdue.total) })}</div>}
                </div>

                <div style={{ ...box, background: TONE.money.background, color: TONE.money.color }}>
                    <div style={label}>{t('payables.pay.howMuch')}</div>
                    <InputNumber
                        min={0}
                        precision={2}
                        controls={false}
                        value={amount}
                        onChange={onAmount}
                        className="pay-amount"
                        prefix={<span style={{ fontSize: 26, fontWeight: 800, color: TONE.money.color }}>{symbol}</span>}
                        placeholder="0"
                        aria-label={t('payables.pay.howMuch')}
                        style={{ width: '100%', borderColor: TONE.money.color, borderWidth: 2, borderRadius: 10 }}
                        styles={{ input: { height: 56, fontWeight: 800, color: TONE.money.color, fontVariantNumeric: 'tabular-nums' } }}
                    />
                </div>

                <div style={{ ...box, background: leftTone.background, color: leftTone.color }}>
                    <div style={label}>{t('payables.pay.left')}</div>
                    <div style={measured}><div style={figure} data-testid="pay-left">{money(plan.left)}</div></div>
                    <div style={{ fontSize: 14, marginTop: 4 }}>
                        {plan.left <= 0
                            ? t('payables.pay.upToDate')
                            : plan.overdueLeft > 0
                                ? formatTranslation(t('payables.pay.leftOverdue'), { amount: money(plan.overdueLeft) })
                                : t('payables.pay.nothingOverdue')}
                    </div>
                </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                {overdue && overdue.count < all.count && (
                    <Button style={{ minHeight: 44, color: TONE.late.color, borderColor: TONE.late.color }} onClick={onOverdue}>
                        {formatTranslation(t('payables.pay.fillOverdue'), { count: overdue.count })} · {money(overdue.total)}
                    </Button>
                )}
                <Button style={{ minHeight: 44, color: TONE.money.color, borderColor: TONE.money.color }} onClick={onAll}>
                    {formatTranslation(t('payables.pay.fillAll'), { count: all.count })} · {money(all.total)}
                </Button>
                {(plan.paying > 0 || amount !== null) && (
                    <Button type="text" style={{ minHeight: 44 }} onClick={onClear}>{t('payables.pay.clear')}</Button>
                )}
            </div>

            {leftover > 0 && (
                <div role="alert" style={{ marginTop: 12, padding: '12px 14px', borderRadius: 10, fontSize: 16, fontWeight: 600, ...TONE.late }}>
                    {formatTranslation(t('payables.pay.leftover'), { amount: money(leftover) })}
                </div>
            )}

            <div aria-hidden style={{ height: 12, borderRadius: 6, background: '#E3E7ED', overflow: 'hidden', marginTop: 16 }}>
                <div style={{ height: '100%', width: `${plan.percent}%`, background: plan.left <= 0 ? TONE.paid.color : TONE.money.color }} />
            </div>
            <div style={{ fontSize: 15, marginTop: 8, color: '#1F2937' }}>
                {plan.paying > 0 ? progress : t('payables.pay.oldestFirst')}
            </div>
        </div>
    );
};

export default PaySummary;
