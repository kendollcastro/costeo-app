import React from 'react';
import { TONE } from '../comisiones/tones';
import { GROUP_TONE, heading, panel } from './resultTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { dailyCost, type MonthResult } from '../../domain/resultados/results';
import { formatTranslation } from '../../utils/planilla';

interface DailyCostPanelProps { result: MonthResult; narrow: boolean; whole: (value: number) => string }

/** Cuánto cuesta abrir cada día y cuánto hay que vender para no perder. */
const DailyCostPanel: React.FC<DailyCostPanelProps> = ({ result, narrow, whole }) => {
    const { t } = useLanguage();
    const daily = dailyCost(result, { payroll: t('results.daily.payroll'), services: t('results.daily.services') });
    if (daily.lines.length === 0) return null;
    const share = daily.foodShare === null ? 0 : Math.round(daily.foodShare * 100);
    const bars = [
        { key: 'sold', label: t('results.daily.sold'), value: daily.soldPerDay, color: TONE.money.color },
        { key: 'target', label: t('results.daily.needTarget'), value: daily.neededTarget, color: TONE.warn.color },
        { key: 'now', label: formatTranslation(t('results.daily.needNow'), { share }), value: daily.neededNow, color: TONE.late.color },
    ].filter((bar): bar is typeof bar & { value: number } => bar.value !== null);
    const top = Math.max(1, ...bars.map(bar => bar.value));
    const missing = result.missing.payroll || result.missing.expenses.length > 0 || result.missing.rate;
    const cell: React.CSSProperties = { padding: '8px 0', borderBottom: '1px solid #EDF0F4', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
    const name: React.CSSProperties = { ...cell, textAlign: 'left', whiteSpace: 'normal', paddingRight: 8 };
    return (
        <section aria-label={t('results.daily.title')} style={{ ...panel, padding: narrow ? 14 : 20, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
            <h2 style={heading}>{t('results.daily.title')}</h2>
            <div style={{ display: 'grid', gap: narrow ? 14 : 24, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(220px, 0.7fr) minmax(0, 1.3fr)', alignItems: 'start' }}>
                <div style={{ ...GROUP_TONE.fijos, borderRadius: 14, padding: '14px 18px' }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{t('results.daily.cost')}</div>
                    <div data-testid="results-daily" style={{ fontSize: 34, lineHeight: 1.2, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{whole(daily.perDay)}</div>
                    <div style={{ fontSize: 14 }}>{t('results.daily.costHint')}</div>
                    <div style={{ fontSize: 14 }}>{formatTranslation(t('results.daily.basis'), { days: daily.days })}</div>
                </div>
                <div style={{ display: 'grid', gap: 10, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{t('results.daily.sales')}</div>
                    {bars.map(bar => (
                        <div key={bar.key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 15 }}>
                                <span>{bar.label}</span><strong style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{whole(bar.value)}</strong>
                            </div>
                            <div aria-hidden style={{ height: 12, borderRadius: 6, background: '#EDF0F4', marginTop: 4 }}><div style={{ height: '100%', borderRadius: 6, width: `${(Math.max(0, bar.value) / top) * 100}%`, background: bar.color }} /></div>
                        </div>
                    ))}
                    {daily.neededNow === null && daily.foodShare !== null && <div style={{ fontSize: 15, color: TONE.late.color, fontWeight: 600 }}>{t('results.daily.needNone')}</div>}
                    <div style={{ fontSize: 14, color: '#5B6472' }}>{t('results.daily.soldHint')}</div>
                </div>
            </div>
            {missing && <div style={{ fontSize: 15, color: TONE.warn.color, fontWeight: 600 }}>{t('results.daily.missing')}</div>}
            <details>
                <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 15, fontWeight: 600, color: TONE.money.color }}>{t('results.daily.detail')}</summary>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 15 }}>
                    <thead><tr><td style={cell} /><th scope="col" style={{ ...cell, fontWeight: 600 }}>{t('results.daily.month')}</th><th scope="col" style={{ ...cell, fontWeight: 600 }}>{t('results.daily.day')}</th></tr></thead>
                    <tbody>
                        {daily.lines.map(line => <tr key={line.key}><th scope="row" style={{ ...name, fontWeight: 500 }}>{line.concept}</th><td style={cell}>{whole(line.amount)}</td><td style={{ ...cell, fontWeight: 700, paddingLeft: 10 }}>{whole(line.perDay)}</td></tr>)}
                        <tr style={{ fontWeight: 800 }}><th scope="row" style={name}>{t('results.daily.total')}</th><td style={cell}>{whole(daily.perDay * daily.days)}</td><td style={{ ...cell, paddingLeft: 10 }}>{whole(daily.perDay)}</td></tr>
                    </tbody>
                </table>
            </details>
        </section>
    );
};

export default DailyCostPanel;
