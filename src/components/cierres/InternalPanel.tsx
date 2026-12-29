import React from 'react';
import { Spin } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { internalPayments } from '../../domain/cierres/internal';
import type { CashDayOrder } from '../../types';
import { formatTranslation } from '../../utils/planilla';

interface InternalPanelProps {
    orders: readonly CashDayOrder[];
    loading: boolean;
    /** Total que calcula la base para el día. */
    total: number;
    money: (value: number) => string;
}

const TONES = {
    personal: { color: '#6B21A8', background: '#F5EBFF' },
    management: { color: '#0E5A6B', background: '#E3F4F7' },
} as const;

/** Cuentas personales y de gerencia: siempre a la vista, aunque no entren a caja. */
const InternalPanel: React.FC<InternalPanelProps> = ({ orders, loading, total, money }) => {
    const { t } = useLanguage();
    const items = internalPayments(orders);
    return (
        <section aria-label={t('closings.internal.title')} style={{ border: '1px solid #E3E7ED', borderRadius: 12, padding: '14px 16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 12px' }}>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{t('closings.internal.title')}</span>
                <span style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{money(total)}</span>
            </div>
            <div style={{ fontSize: 14, color: '#5B6472' }}>{t('closings.internal.note')}</div>
            {loading ? <Spin size="small" style={{ marginTop: 10 }} />
                : items.length === 0 ? <div style={{ fontSize: 15, marginTop: 8 }}>{t(total === 0 ? 'closings.internal.none' : 'closings.internal.noDetail')}</div>
                    : items.map((item, index) => (
                        <div key={`${item.order_id}-${index}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', padding: '10px 0 0' }}>
                            <span style={{ ...TONES[item.kind], borderRadius: 999, padding: '3px 12px', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>{t(`closings.internal.${item.kind}`)}</span>
                            <span style={{ flex: '1 1 140px', fontSize: 14 }}>
                                {[item.table_name && item.table_name !== '-' ? item.table_name : formatTranslation(t('closings.internal.order'), { order: item.order_id }), item.closed_time, item.waiter].filter(Boolean).join(' · ')}
                            </span>
                            <strong style={{ fontSize: 16, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(item.amount)}</strong>
                        </div>
                    ))}
        </section>
    );
};

export default InternalPanel;
