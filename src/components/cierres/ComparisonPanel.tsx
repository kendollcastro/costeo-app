import React from 'react';
import { Button } from 'antd';
import { CheckCircleFilled, SwapOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ClosingAdjustment, ClosingBucket } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

export interface ComparisonLine {
    key: ClosingBucket;
    label: string;
    /** Lo que se registró (en efectivo, ya sin el fondo). */
    counted: number | null;
    /** Invu con el reajuste aplicado. */
    invu: number;
    /** Como está en Invu. */
    original: number;
    diff: number | null;
    ok: boolean;
    text: string;
    /** Números de lote, si se anotaron. */
    batches?: string[];
}

interface ComparisonPanelProps {
    lines: ComparisonLine[];
    squared: boolean;
    /** Todo sumado en colones: positivo = sobra. */
    net: number;
    tolerance: number;
    adjustments: readonly ClosingAdjustment[];
    adjustedBy: string;
    money: (value: number, usd?: boolean) => string;
    onAdjust?: () => void;
}

const ComparisonPanel: React.FC<ComparisonPanelProps> = ({
    lines, squared, net, tolerance, adjustments, adjustedBy, money, onAdjust,
}) => {
    const { t } = useLanguage();
    const complete = !squared && Math.abs(net) <= tolerance;
    const tone = squared ? TONE.paid : complete ? TONE.warn : TONE.late;
    const netText = Math.abs(net) < 0.005
        ? t('closings.result.netZero')
        : formatTranslation(t(net > 0 ? 'closings.result.netOver' : 'closings.result.netShort'), { amount: money(Math.abs(net)) });
    return (
        <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ ...tone, borderRadius: 14, padding: '14px 18px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ flex: '1 1 260px' }}>
                    <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.25 }}>
                        {squared && <CheckCircleFilled />} {t(squared ? 'closings.result.ok' : complete ? 'closings.result.mixed' : 'closings.result.bad')}
                    </div>
                    <div style={{ fontSize: 15, marginTop: 2 }}>
                        {netText}{complete ? `. ${t('closings.result.mixedHint')}` : ''}
                    </div>
                </div>
                {onAdjust && (
                    <Button
                        size="large"
                        type={complete ? 'primary' : 'default'}
                        icon={<SwapOutlined />}
                        style={{ minHeight: 48 }}
                        onClick={onAdjust}
                    >
                        {t(adjustments.length > 0 ? 'closings.adjust.edit' : 'closings.adjust.button')}
                    </Button>
                )}
            </div>

            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                {lines.map(line => {
                    const usd = line.key === 'card_usd';
                    const colors = line.ok ? TONE.paid : TONE.late;
                    return (
                        <div key={line.key} data-testid={`line-${line.key}`} style={{ borderRadius: 12, padding: '12px 14px', background: colors.background, borderLeft: `5px solid ${colors.color}` }}>
                            <div style={{ fontSize: 15, fontWeight: 600 }}>{line.label}</div>
                            <div style={{ fontSize: 20, fontWeight: 800, color: colors.color, margin: '2px 0 8px', fontVariantNumeric: 'tabular-nums' }}>{line.text}</div>
                            {[
                                { label: t(line.key === 'cash' ? 'closings.compare.cashSales' : 'closings.compare.counted'), value: line.counted },
                                { label: t('closings.compare.invu'), value: line.invu },
                            ].map(row => (
                                <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                                    <span>{row.label}</span>
                                    <strong style={{ whiteSpace: 'nowrap' }}>{row.value === null ? '—' : money(row.value, usd)}</strong>
                                </div>
                            ))}
                            {line.batches && line.batches.length > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14 }}>
                                    <span>{t('closings.lot.number')}</span>
                                    <strong style={{ overflowWrap: 'anywhere', textAlign: 'right' }}>{line.batches.join(', ')}</strong>
                                </div>
                            )}
                            {Math.abs(line.original - line.invu) > 0.004 && (
                                <div style={{ fontSize: 13, color: TONE.muted.color, marginTop: 2 }}>
                                    {formatTranslation(t('closings.adjust.before'), { amount: money(line.original, usd) })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {adjustments.length > 0 && (
                <div style={{ ...TONE.money, borderRadius: 12, padding: '10px 14px', fontSize: 14 }}>
                    <strong>{t('closings.adjust.done')}{adjustedBy ? ` · ${adjustedBy}` : ''}</strong>
                    {adjustments.map(item => (
                        <div key={`${item.order_id}|${item.from}`} style={{ color: '#1F2937' }}>
                            {item.table_name || '—'} (…{item.invoice.slice(-4)}) {money(item.amount)}:{' '}
                            {t(`closings.bucket.${item.from}` as TranslationKey)} → <strong>{t(`closings.bucket.${item.to}` as TranslationKey)}</strong>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ComparisonPanel;
