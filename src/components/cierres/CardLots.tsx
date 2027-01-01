import React from 'react';
import { Button, Input } from 'antd';
import { CheckCircleFilled, DeleteOutlined, PlusOutlined, WarningFilled } from '@ant-design/icons';
import { InputNumber } from '../common/NumberField';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { MAX_LOTS, lotTotal, type CardCurrency, type LotRow } from '../../domain/cierres/lots';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

interface CardLotsProps {
    currency: CardCurrency;
    title: string;
    rows: LotRow[];
    /** Lo que dice Invu; null si todavía no ha llegado. */
    invu: number | null;
    tolerance: number;
    money: (value: number) => string;
    /** Cuánto de lo cobrado son propinas, listo para mostrar. */
    tipsNote: string | null;
    /** Aviso si ese lote ya está en otro cierre, listo para mostrar. */
    repeatedIn: (row: LotRow) => string | null;
    onChange: (rows: LotRow[]) => void;
}

const inputStyles = { input: { height: 46, fontSize: 18, fontWeight: 600 } };

/** Una moneda del datáfono: sus lotes y, al lado, lo que dice Invu. */
const CardLots: React.FC<CardLotsProps> = ({ currency, title, rows, invu, tolerance, money, tipsNote, repeatedIn, onChange }) => {
    const { t } = useLanguage();
    const total = lotTotal(rows, currency);
    const diff = total === null || invu === null ? null : round2(total - invu);
    const ok = diff !== null && Math.abs(diff) <= tolerance;
    const tone = diff === null ? TONE.muted : ok ? TONE.paid : TONE.late;
    const patch = (index: number, change: Partial<LotRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
    const figure = (label: string, value: string) => (
        <div>
            <div style={{ fontSize: 13 }}>{label}</div>
            <div style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
        </div>
    );

    return (
        <div data-testid={`lots-${currency}`} style={{ background: '#fff', borderRadius: 12, padding: 12, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10, alignContent: 'start' }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
            {rows.map((row, index) => {
                const repeated = repeatedIn(row);
                return (
                    <div key={index}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                            <label style={{ flex: '0 1 130px', minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 14, marginBottom: 4 }}>{t('closings.lot.number')}</span>
                                <Input
                                    value={row.batch}
                                    inputMode="numeric"
                                    maxLength={20}
                                    placeholder="—"
                                    aria-label={`${t('closings.lot.number')} ${title} ${index + 1}`}
                                    onChange={event => patch(index, { batch: event.target.value })}
                                    style={{ height: 48, fontSize: 18 }}
                                />
                            </label>
                            <label style={{ flex: '1 1 160px', minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 14, marginBottom: 4 }}>{t('closings.lot.amount')}</span>
                                <InputNumber
                                    min={0}
                                    precision={2}
                                    controls={false}
                                    value={row.amount}
                                    placeholder="—"
                                    aria-label={`${title} ${index + 1}`}
                                    onChange={value => patch(index, { amount: value === null ? null : Number(value) })}
                                    style={{ width: '100%' }}
                                    styles={inputStyles}
                                />
                            </label>
                            {rows.length > 1 && (
                                <Button icon={<DeleteOutlined />} aria-label={`${t('closings.lot.remove')} ${index + 1}`} style={{ height: 48, width: 48 }} onClick={() => onChange(rows.filter((_, i) => i !== index))} />
                            )}
                        </div>
                        {repeated && (
                            <div style={{ color: TONE.warn.color, fontSize: 14, fontWeight: 600, marginTop: 4 }}>
                                <WarningFilled /> {repeated}
                            </div>
                        )}
                    </div>
                );
            })}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: TONE.muted.color }}>{t('closings.form.dataphoneHelp')}</span>
                {rows.length < MAX_LOTS && (
                    <Button icon={<PlusOutlined />} style={{ minHeight: 44 }} onClick={() => onChange([...rows, { currency, batch: '', amount: null }])}>{t('closings.lot.add')}</Button>
                )}
            </div>
            <div style={{ ...tone, borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px' }}>
                    {figure(t('closings.lot.terminal'), total === null ? '—' : money(total))}
                    {figure(t('closings.lot.invu'), invu === null ? '—' : money(invu))}
                </div>
                {tipsNote && invu !== null && <div style={{ fontSize: 14, color: '#1F2937', marginTop: 4 }}>{tipsNote}</div>}
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }} aria-live="polite">
                    {invu === null ? t('closings.lot.noInvu')
                        : diff === null ? t('closings.lot.waiting')
                            : ok ? <><CheckCircleFilled /> {t('closings.lot.match')}</>
                                : formatTranslation(t(diff > 0 ? 'closings.lot.over' : 'closings.lot.short'), { amount: money(Math.abs(diff)) })}
                </div>
            </div>
        </div>
    );
};

export default CardLots;
