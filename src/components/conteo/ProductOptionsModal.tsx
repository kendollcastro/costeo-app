import React, { useState } from 'react';
import { Alert, Button, Input, Modal, Select, Switch, Typography, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatQtyInput, parseCountQty } from '../../domain/conteo/qty';
import { stockCountError } from '../../services/stockCounts';
import type { CountProduct, OrderVendor } from '../../types';

const { Text } = Typography;

export interface ProductOptionsModalProps {
    product: CountProduct;
    /** Comentario de este conteo. */
    note: string;
    language: 'en' | 'es';
    online: boolean;
    onClose: () => void;
    onSaveNote: (note: string) => Promise<void>;
    onSaveLimits: (input: { min: number | null; max: number | null; note: string }) => Promise<void>;
    vendors: OrderVendor[];
    onSaveOrdering: (input: { vendorId: string | null; orderUnit: string; unitsPerOrder: number | null; inOrders: boolean }) => Promise<void>;
    /** Devuelve false si no se pudo (hay cambios pendientes). */
    onRemove: (reason: string) => Promise<boolean>;
}

const numberOrNull = (raw: string): number | null => {
    const parsed = parseCountQty(raw);
    return parsed.status === 'ok' ? parsed.value : null;
};

const ProductOptionsModal: React.FC<ProductOptionsModalProps> = ({
    product, note, language, online, vendors, onClose, onSaveNote, onSaveLimits, onSaveOrdering, onRemove,
}) => {
    const { t } = useLanguage();
    const [comment, setComment] = useState(note);
    const [min, setMin] = useState(product.min_qty === null ? '' : formatQtyInput(product.min_qty, language));
    const [max, setMax] = useState(product.max_qty === null ? '' : formatQtyInput(product.max_qty, language));
    const [fixedNote, setFixedNote] = useState(product.note);
    const [askingReason, setAskingReason] = useState(false);
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [limitError, setLimitError] = useState(false);
    const [vendorId, setVendorId] = useState<string | null>(product.vendor_id ?? null);
    const [orderUnit, setOrderUnit] = useState(product.order_unit ?? '');
    const [unitsPer, setUnitsPer] = useState(product.units_per_order == null ? '' : formatQtyInput(product.units_per_order, language));
    const [inOrders, setInOrders] = useState(product.in_orders !== false);
    const [orderError, setOrderError] = useState(false);

    const save = async () => {
        if (saving) return;
        if (!online) {
            message.warning(t('stock.opts.needOnline'));
            return;
        }
        const minValue = min.trim() === '' ? null : numberOrNull(min);
        const maxValue = max.trim() === '' ? null : numberOrNull(max);
        if ((min.trim() !== '' && minValue === null) || (max.trim() !== '' && maxValue === null)) {
            setLimitError(true);
            return;
        }
        if (minValue !== null && maxValue !== null && maxValue < minValue) {
            setLimitError(true);
            return;
        }
        setLimitError(false);
        const perUnit = unitsPer.trim() === '' ? null : numberOrNull(unitsPer);
        // Unidad y equivalencia van juntas: una sin la otra no sirve para calcular.
        if ((orderUnit.trim() === '') !== (unitsPer.trim() === '') || (unitsPer.trim() !== '' && !perUnit)) {
            setOrderError(true);
            return;
        }
        setOrderError(false);
        const orderingChanged = vendorId !== (product.vendor_id ?? null) || orderUnit.trim() !== (product.order_unit ?? '')
            || perUnit !== (product.units_per_order ?? null) || inOrders !== (product.in_orders !== false);
        setSaving(true);
        try {
            await onSaveNote(comment);
            await onSaveLimits({ min: minValue, max: maxValue, note: fixedNote });
            if (orderingChanged) await onSaveOrdering({ vendorId, orderUnit: orderUnit.trim(), unitsPerOrder: perUnit, inOrders });
            onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setSaving(false);
        }
    };

    const remove = async () => {
        if (saving || !reason.trim()) return;
        if (!online) {
            message.warning(t('stock.opts.needOnline'));
            return;
        }
        setSaving(true);
        try {
            const done = await onRemove(reason.trim());
            if (done) onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open
            title={product.name}
            onCancel={onClose}
            footer={null}
            width={520}
        >
            {!askingReason ? (
                <div>
                    <Text type="secondary" style={{ fontSize: 14 }}>
                        {t('stock.opts.countedIn')} {product?.count_unit ?? ''}
                    </Text>
                    <Text strong style={{ display: 'block', fontSize: 14, marginTop: 14, marginBottom: 6 }}>{t('stock.opts.note')}</Text>
                    <Input
                        value={comment}
                        onChange={e => setComment(e.target.value)}
                        placeholder={t('stock.opts.notePlaceholder')}
                        maxLength={300}
                        style={{ minHeight: 48 }}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                        <div>
                            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.opts.min')}</Text>
                            <Input value={min} onChange={e => setMin(e.target.value)} inputMode="decimal" style={{ minHeight: 48 }} />
                        </div>
                        <div>
                            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.opts.max')}</Text>
                            <Input value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" style={{ minHeight: 48 }} />
                        </div>
                    </div>
                    {limitError && (
                        <Alert type="error" showIcon message={t('stock.errors.limits')} style={{ marginTop: 10 }} />
                    )}
                    <Text strong style={{ display: 'block', fontSize: 14, marginTop: 14, marginBottom: 6 }}>{t('stock.opts.fixedNote')}</Text>
                    <Input value={fixedNote} onChange={e => setFixedNote(e.target.value)} maxLength={300} style={{ minHeight: 48 }} />

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, marginTop: 14, borderTop: '1px solid #EEF1F5', cursor: 'pointer' }}>
                        <Text strong style={{ fontSize: 14 }}>{t('stock.opts.inOrders')}</Text>
                        <Switch checked={inOrders} onChange={setInOrders} aria-label={t('stock.opts.inOrders')} />
                    </label>
                    {inOrders && (
                        <>
                            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.opts.vendor')}</Text>
                            <Select
                                value={vendorId ?? undefined}
                                onChange={value => setVendorId(value ?? null)}
                                allowClear
                                placeholder={t('stock.list.noVendor')}
                                aria-label={t('stock.opts.vendor')}
                                options={vendors.map(vendor => ({ value: vendor.id, label: vendor.name }))}
                                style={{ width: '100%', minHeight: 48 }}
                            />
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                                <div>
                                    <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.opts.orderUnit')}</Text>
                                    <Input value={orderUnit} onChange={e => setOrderUnit(e.target.value)} placeholder={t('stock.opts.orderUnitPlaceholder')} aria-label={t('stock.opts.orderUnit')} maxLength={40} style={{ minHeight: 48 }} />
                                </div>
                                <div>
                                    <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>
                                        {t('stock.opts.unitsPer').replace('{unit}', product.count_unit)}
                                    </Text>
                                    <Input value={unitsPer} onChange={e => setUnitsPer(e.target.value)} inputMode="decimal" aria-label={t('stock.opts.unitsPer').replace('{unit}', product.count_unit)} style={{ minHeight: 48 }} />
                                </div>
                            </div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 6 }}>{t('stock.opts.orderHelp')}</Text>
                        </>
                    )}
                    {orderError && <Alert type="error" showIcon message={t('stock.opts.orderError')} style={{ marginTop: 10 }} />}

                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 18, flexWrap: 'wrap' }}>
                        <Button danger style={{ minHeight: 48, marginRight: 'auto' }} onClick={() => setAskingReason(true)}>
                            {t('stock.opts.remove')}
                        </Button>
                        <Button style={{ minHeight: 48 }} onClick={onClose} disabled={saving}>{t('sales.history.close')}</Button>
                        <Button type="primary" style={{ minHeight: 48 }} loading={saving} onClick={() => void save()}>
                            {t('stock.opts.save')}
                        </Button>
                    </div>
                </div>
            ) : (
                <div>
                    <Text style={{ fontSize: 15 }}>{t('stock.opts.removeTitle')}</Text>
                    <Text type="secondary" style={{ display: 'block', fontSize: 14, marginTop: 6 }}>{t('stock.opts.removeHelp')}</Text>
                    <Text strong style={{ display: 'block', fontSize: 14, marginTop: 14, marginBottom: 6 }}>{t('stock.opts.reason')}</Text>
                    <Input
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        placeholder={t('stock.opts.reasonPlaceholder')}
                        maxLength={300}
                        style={{ minHeight: 48 }}
                        autoFocus
                    />
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 18 }}>
                        <Button style={{ minHeight: 48 }} onClick={() => setAskingReason(false)} disabled={saving}>{t('sales.history.close')}</Button>
                        <Button type="primary" style={{ minHeight: 48 }} loading={saving} disabled={!reason.trim()} onClick={() => void remove()}>
                            {t('stock.opts.removeConfirm')}
                        </Button>
                    </div>
                </div>
            )}
        </Modal>
    );
};

export default ProductOptionsModal;
