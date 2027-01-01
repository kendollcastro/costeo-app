import React from 'react';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { tipsTotal } from '../../domain/cierres/tips';
import type { CashDayTip } from '../../types';
import type { TranslationKey } from '../../i18n/translations';

interface TipsPanelProps {
    tips: readonly CashDayTip[];
    money: (value: number) => string;
}

/** Propinas voluntarias del día: ya van dentro de lo cobrado, aquí solo se ven aparte. */
const TipsPanel: React.FC<TipsPanelProps> = ({ tips, money }) => {
    const { t } = useLanguage();
    if (tips.length === 0) return null;
    return (
        <section aria-label={t('closings.tips.title')} style={{ border: '1px solid #E3E7ED', borderRadius: 12, padding: '14px 16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 12px' }}>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{t('closings.tips.title')}</span>
                <span style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{money(tipsTotal(tips))}</span>
            </div>
            <div style={{ fontSize: 14, color: TONE.muted.color }}>{t('closings.tips.note')}</div>
            {tips.map((tip, index) => (
                <div key={`${tip.order_id}-${index}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', paddingTop: 10 }}>
                    <span style={{ ...TONE.money, borderRadius: 999, padding: '3px 12px', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {t(`closings.tips.bucket.${tip.bucket}` as TranslationKey)}
                    </span>
                    <span style={{ flex: '1 1 140px', fontSize: 14 }}>
                        {tip.order_id ? [tip.table_name || '—', tip.closed_time, tip.waiter].filter(Boolean).join(' · ') : t('closings.tips.noOrder')}
                    </span>
                    <strong style={{ fontSize: 16, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(tip.amount)}</strong>
                </div>
            ))}
            <div style={{ fontSize: 14, marginTop: 10 }}>{t('closings.tips.cashHint')}</div>
        </section>
    );
};

export default TipsPanel;
