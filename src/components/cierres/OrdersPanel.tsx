import React, { useState } from 'react';
import { Button, Select, Spin, Tag } from 'antd';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import type { CashDayOrder, ClosingAdjustment } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import { bucketOf } from '../../domain/cierres/adjust';

interface OrdersPanelProps {
    orders: CashDayOrder[];
    loading: boolean;
    adjustments: readonly ClosingAdjustment[];
    money: (value: number) => string;
}

/** Las órdenes de Invu, cerradas de entrada: solo hacen falta para buscar una diferencia. */
const OrdersPanel: React.FC<OrdersPanelProps> = ({ orders, loading, adjustments, money }) => {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const [method, setMethod] = useState('');
    const names = [...new Set(orders.flatMap(order => order.payments.map(payment => payment.name)))].sort((a, b) => a.localeCompare(b));
    const rows = method ? orders.filter(order => order.payments.some(payment => payment.name === method)) : orders;

    return (
        <div style={{ border: '1px solid #E3E7ED', borderRadius: 12, overflow: 'hidden' }}>
            <Button
                type="text"
                block
                aria-expanded={open}
                style={{ minHeight: 52, justifyContent: 'space-between', borderRadius: 0, fontSize: 16, fontWeight: 600 }}
                onClick={() => setOpen(prev => !prev)}
            >
                <span>{t('closings.detail.orders')} ({orders.length})</span>
                {open ? <DownOutlined /> : <RightOutlined />}
            </Button>
            {open && (
                <div style={{ borderTop: '1px solid #E3E7ED' }}>
                    {loading ? <div style={{ padding: 24, textAlign: 'center' }}><Spin /></div> : (
                        <>
                            {names.length > 1 && (
                                <div style={{ padding: '10px 14px' }}>
                                    <Select
                                        value={method || undefined}
                                        onChange={value => setMethod(value ?? '')}
                                        allowClear
                                        placeholder={t('closings.detail.allMethods')}
                                        style={{ width: '100%', maxWidth: 280, minHeight: 44 }}
                                        options={names.map(name => ({ value: name, label: name }))}
                                    />
                                </div>
                            )}
                            <div style={{ maxHeight: '45vh', overflowY: 'auto' }}>
                                {rows.map(order => (
                                    <div key={order.order_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderTop: '1px solid #EEF1F5' }}>
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ fontSize: 15, fontWeight: 700 }}>{order.table_name || '—'} <span style={{ fontWeight: 400 }}>· {order.closed_time || '—'}</span></div>
                                            <div style={{ fontSize: 13, color: TONE.muted.color }}>
                                                {order.waiter || '—'} · {t('closings.detail.cashier')}: {order.cashier || '—'}
                                            </div>
                                            {order.kind === 'credit' && <Tag color="volcano">{t('closings.detail.creditNote')}</Tag>}
                                        </div>
                                        <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                            {order.payments.map((payment, index) => {
                                                const moved = adjustments.find(item => item.order_id === order.order_id && item.from === bucketOf(payment.name));
                                                return (
                                                    <div key={index}>
                                                        <strong style={{ fontSize: 16, whiteSpace: 'nowrap' }}>{money(payment.amount)}</strong>
                                                        <div style={{ fontSize: 13, color: moved ? TONE.money.color : TONE.muted.color }}>
                                                            {payment.name}{moved ? ` → ${t(`closings.bucket.${moved.to}` as TranslationKey)}` : ''}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default OrdersPanel;
