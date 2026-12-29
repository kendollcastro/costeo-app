import React, { useState } from 'react';
import { Button, Input, InputNumber, message } from 'antd';
import { TONE } from '../comisiones/tones';
import { heading, panel } from './resultTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { createFixedExpense } from '../../services/payables';
import { setMonthCosts } from '../../services/results';
import type { MonthResult } from '../../domain/resultados/results';
import { formatTranslation } from '../../utils/planilla';

interface CostsPanelProps {
    clientId: string;
    result: MonthResult;
    monthLabel: string;
    narrow: boolean;
    canEdit: boolean;
    money: (value: number, currency?: 'CRC' | 'USD') => string;
    onSaved: () => Promise<void>;
}

/** Casillas para lo que no llega con factura: planilla, luz, agua… Una por gasto y por mes. */
const CostsPanel: React.FC<CostsPanelProps> = ({ clientId, result, monthLabel, narrow, canEdit, money, onSaved }) => {
    const { t } = useLanguage();
    // Solo lo que cambió: lo demás sigue como está guardado.
    const [draft, setDraft] = useState<Record<string, number | null>>({});
    const [saving, setSaving] = useState(false);
    const [concept, setConcept] = useState('');
    const [adding, setAdding] = useState(false);

    const rows = [
        { key: 'planilla', label: t('results.costs.payroll'), currency: 'CRC' as const, saved: result.payroll, hint: t('results.costs.payrollHint') },
        ...result.expenses.map(({ expense, amount, source }) => ({
            key: expense.id, label: expense.concept, currency: expense.currency, saved: amount,
            hint: source === 'default' ? t('results.costs.everyMonth') : source === 'paid' ? t('results.costs.paid') : '',
        })),
        { key: 'dolar', label: t('results.costs.rate'), currency: 'CRC' as const, saved: result.rate, hint: t('results.costs.rateHint') },
    ];
    const changed = Object.keys(draft).filter(key => draft[key] !== (rows.find(row => row.key === key)?.saved ?? null));

    const save = async () => {
        if (saving || changed.length === 0) return;
        setSaving(true);
        try {
            await setMonthCosts(clientId, result.month, changed.map(key => ({ key, amount: draft[key] })));
            message.success(t('results.costs.saved'));
            await onSaved();
            setDraft({});
        } catch (cause) {
            console.error(cause);
            message.error(t(cause instanceof Error && cause.message.includes('RESULTS_COST') ? 'results.costs.invalid' : 'results.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    const add = async () => {
        if (!concept.trim() || adding) return;
        setAdding(true);
        try {
            await createFixedExpense(clientId, { concept: concept.trim(), payee: '', currency: 'CRC', amount: null, frequency: 'variable', pay_day: '', active: true, notes: '' });
            setConcept('');
            await onSaved();
        } catch (cause) {
            console.error(cause);
            message.error(t(cause instanceof Error && cause.message.includes('idx_fixed_expenses_concept') ? 'results.costs.repeated' : 'results.saveFail'));
        } finally {
            setAdding(false);
        }
    };

    return (
        <section id="gastos-del-mes" aria-label={t('results.costs.title')} style={{ ...panel, padding: narrow ? 14 : 20, display: 'grid', gap: 14 }}>
            <div>
                <h2 style={heading}>{formatTranslation(t('results.costs.of'), { month: monthLabel })}</h2>
                <div style={{ fontSize: 14, color: '#5B6472', marginTop: 4 }}>{t('results.costs.help')}</div>
            </div>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(230px, 1fr))' }}>
                {rows.map(row => {
                    const value = row.key in draft ? draft[row.key] : row.saved;
                    const empty = value === null;
                    return (
                        <label key={row.key} style={{ display: 'grid', gap: 6, alignContent: 'start', borderRadius: 12, padding: 12, background: empty ? TONE.warn.background : '#F8FAFC' }}>
                            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 15, fontWeight: 700, color: '#1F2937' }}>
                                {row.label}{empty && <span style={{ color: TONE.warn.color, whiteSpace: 'nowrap' }}>{t('results.costs.missing')}</span>}
                            </span>
                            {canEdit ? (
                                <InputNumber<number>
                                    value={value}
                                    onChange={next => setDraft(prev => ({ ...prev, [row.key]: typeof next === 'number' ? next : null }))}
                                    min={0}
                                    precision={2}
                                    controls={false}
                                    inputMode="decimal"
                                    prefix={row.currency === 'USD' ? '$' : '₡'}
                                    aria-label={row.label}
                                    size="large"
                                    style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center' }}
                                    formatter={(next, info) => (info.userTyping ? info.input : next === undefined || (next as unknown) === '' ? '' : new Intl.NumberFormat('es-CR', { maximumFractionDigits: 2 }).format(Number(next)))}
                                    parser={text => {
                                        const clean = (text ?? '').replace(/[^\d.,]/g, '');
                                        // Coma decimal; el punto solo separa miles cuando lleva tres cifras detrás.
                                        const plain = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/\.(?=\d{3}(\D|$))/g, '');
                                        return (plain === '' ? '' : Number(plain)) as number;
                                    }}
                                />
                            ) : <span style={{ fontSize: 18, fontWeight: 700 }}>{value === null ? '—' : money(value, row.currency)}</span>}
                            {row.hint && !(row.key in draft) && <span style={{ fontSize: 14, color: '#5B6472' }}>{row.hint}</span>}
                        </label>
                    );
                })}
            </div>
            {canEdit && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', gap: 8, flex: narrow ? '1 1 100%' : '0 1 380px' }}>
                        <Input value={concept} onChange={event => setConcept(event.target.value)} onPressEnter={() => void add()} maxLength={160} placeholder={t('results.costs.other')} aria-label={t('results.costs.other')} style={{ minHeight: 48 }} />
                        <Button onClick={() => void add()} loading={adding} disabled={!concept.trim()} style={{ minHeight: 48 }}>{t('results.costs.add')}</Button>
                    </div>
                    <Button type="primary" onClick={() => void save()} loading={saving} disabled={changed.length === 0} style={{ minHeight: 48, flex: narrow ? '1 1 100%' : undefined }}>{t('results.costs.save')}</Button>
                </div>
            )}
        </section>
    );
};

export default CostsPanel;
