import React, { useState } from 'react';
import { Button, Select } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ClosingAdjustment, ClosingBucket } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import type { AdjustableItem } from '../../domain/cierres/adjust';
import { formatTranslation } from '../../utils/planilla';

const BUCKETS: readonly ClosingBucket[] = ['cash', 'card_crc', 'card_usd', 'transfer'];
const keyOf = (item: { order_id: string; from: ClosingBucket }) => `${item.order_id}|${item.from}`;

interface AdjustPanelProps {
    items: AdjustableItem[];
    /** Formas de pago que quedaron cortas: sus cuentas salen de primero. */
    short: readonly ClosingBucket[];
    initial: readonly ClosingAdjustment[];
    suggested: boolean;
    saving: boolean;
    money: (value: number) => string;
    /** Cómo quedaría cada forma de pago con lo que está marcado. */
    preview: (adjustments: ClosingAdjustment[]) => { key: ClosingBucket; label: string; text: string; ok: boolean }[];
    onApply: (adjustments: ClosingAdjustment[]) => void;
    onCancel: () => void;
}

const AdjustPanel: React.FC<AdjustPanelProps> = ({ items, short, initial, suggested, saving, money, preview, onApply, onCancel }) => {
    const { t } = useLanguage();
    const [chosen, setChosen] = useState<Record<string, ClosingBucket>>(() => Object.fromEntries(initial.map(item => [keyOf(item), item.to])));
    const [showAll, setShowAll] = useState(false);

    const adjustments = items.filter(item => chosen[keyOf(item)]).map(({ order_id, from, amount, amount_usd, table_name, invoice }) => ({
        order_id, from, to: chosen[`${order_id}|${from}`], amount, amount_usd, table_name, invoice,
    }));
    const first = items.filter(item => short.includes(item.from) || initial.some(row => keyOf(row) === keyOf(item)));
    const visible = showAll || first.length === 0 ? items : first;
    const result = preview(adjustments);

    return (
        <div style={{ display: 'grid', gap: 12 }}>
            <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{t('closings.adjust.title')}</div>
                <div style={{ fontSize: 15, color: '#374151' }}>
                    {suggested
                        ? formatTranslation(t(initial.length === 1 ? 'closings.adjust.suggestedOne' : 'closings.adjust.suggested'), { count: initial.length })
                        : t('closings.adjust.help')}
                </div>
            </div>

            <div style={{ border: '1px solid #E3E7ED', borderRadius: 12, overflow: 'hidden' }}>
                {visible.map((item, index) => {
                    const to = chosen[keyOf(item)];
                    return (
                        <div
                            key={keyOf(item)}
                            style={{
                                display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '10px 14px',
                                borderTop: index === 0 ? undefined : '1px solid #E3E7ED',
                                borderLeft: `5px solid ${to ? TONE.money.color : 'transparent'}`,
                                background: to ? TONE.money.background : '#fff',
                            }}
                        >
                            <div style={{ flex: '1 1 170px', minWidth: 0 }}>
                                <div style={{ fontSize: 16, fontWeight: 700 }}>{item.table_name || '—'}</div>
                                <div style={{ fontSize: 13, color: TONE.muted.color }}>{item.closed_time} · …{item.invoice.slice(-4)} · {t(`closings.bucket.${item.from}` as TranslationKey)}</div>
                            </div>
                            <strong style={{ fontSize: 18, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(item.amount)}</strong>
                            <Select<ClosingBucket>
                                value={to ?? item.from}
                                aria-label={`${t('closings.adjust.chargedWith')} ${item.table_name}`}
                                onChange={value => setChosen(prev => {
                                    const next = { ...prev };
                                    if (value === item.from) delete next[keyOf(item)];
                                    else next[keyOf(item)] = value;
                                    return next;
                                })}
                                style={{ width: 210, minHeight: 44 }}
                                options={BUCKETS.map(bucket => ({
                                    value: bucket,
                                    label: `${t(`closings.bucket.${bucket}` as TranslationKey)}${bucket === item.from ? ` ${t('closings.adjust.asInvu')}` : ''}`,
                                }))}
                            />
                        </div>
                    );
                })}
            </div>
            {visible.length < items.length && (
                <Button type="link" style={{ justifySelf: 'start', minHeight: 44, padding: 0 }} onClick={() => setShowAll(true)}>
                    {formatTranslation(t('closings.adjust.showAll'), { count: items.length })}
                </Button>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} data-testid="adjust-preview">
                {result.map(line => (
                    <span key={line.key} style={{ ...(line.ok ? TONE.paid : TONE.late), borderRadius: 10, padding: '8px 12px', fontSize: 15, fontWeight: 700 }}>
                        {line.label}: {line.text}
                    </span>
                ))}
            </div>
            <div style={{ fontSize: 14, color: TONE.muted.color }}>{t('closings.adjust.note')}</div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Button type="primary" size="large" icon={<CheckOutlined />} loading={saving} style={{ minHeight: 48 }} onClick={() => onApply(adjustments)}>
                    {adjustments.length === 0
                        ? t('closings.adjust.none')
                        : formatTranslation(t(adjustments.length === 1 ? 'closings.adjust.applyOne' : 'closings.adjust.apply'), { count: adjustments.length })}
                </Button>
                <Button size="large" disabled={saving} style={{ minHeight: 48 }} onClick={onCancel}>{t('closings.adjust.back')}</Button>
            </div>
        </div>
    );
};

export default AdjustPanel;
