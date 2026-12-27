import React, { useMemo, useState } from 'react';
import { Button, Drawer, Input, Modal, Space, Switch, Typography, message } from 'antd';
import { MoreOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatQtyNumber } from '../../domain/conteo/qty';
import { formatTranslation } from '../../utils/planilla';
import { stockCountError } from '../../services/stockCounts';
import type { CountProduct, OrderVendor } from '../../types';

const { Text } = Typography;

export interface ListSettingsDrawerProps {
    products: CountProduct[];
    vendors: OrderVendor[];
    online: boolean;
    onClose: () => void;
    /** Devuelve false si no se pudo (hay cambios pendientes). */
    onHide: (product: CountProduct, reason: string) => Promise<boolean>;
    onShow: (product: CountProduct) => Promise<void>;
    onOptions: (product: CountProduct) => void;
}

/** Toda la lista del área con su interruptor: qué se cuenta y cómo se pide. */
const ListSettingsDrawer: React.FC<ListSettingsDrawerProps> = ({
    products, vendors, online, onClose, onHide, onShow, onOptions,
}) => {
    const { t, language } = useLanguage();
    const [query, setQuery] = useState('');
    const [hiding, setHiding] = useState<CountProduct | null>(null);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState<string | null>(null);

    const vendorNames = useMemo(() => new Map(vendors.map(vendor => [vendor.id, vendor.name])), [vendors]);
    const sections = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const groups = new Map<string, CountProduct[]>();
        for (const product of products) {
            if (needle && !product.name.toLowerCase().includes(needle)) continue;
            groups.set(product.section, [...(groups.get(product.section) ?? []), product]);
        }
        return [...groups];
    }, [products, query]);

    const run = async (id: string, action: () => Promise<unknown>) => {
        if (busy) return;
        if (!online) {
            message.warning(t('stock.opts.needOnline'));
            return;
        }
        setBusy(id);
        try {
            await action();
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setBusy(null);
        }
    };

    const hide = (why: string) => {
        if (!hiding) return;
        const product = hiding;
        void run(product.id, async () => {
            if (await onHide(product, why)) { setHiding(null); setReason(''); }
        });
    };

    const summary = (product: CountProduct): string => [
        product.min_qty === null
            ? t('stock.list.noMin')
            : `${t('stock.opts.min')} ${formatQtyNumber(product.min_qty, language)}${product.max_qty === null ? '' : ` · ${t('stock.opts.max')} ${formatQtyNumber(product.max_qty, language)}`}`,
        product.vendor_id ? vendorNames.get(product.vendor_id) ?? '' : t('stock.list.noVendor'),
        product.in_orders === false ? t('stock.list.notOrdered') : '',
    ].filter(Boolean).join(' · ');

    return (
        <Drawer open title={t('stock.list.title')} width={640} onClose={onClose} maskClosable={false}>
            <Text type="secondary" style={{ display: 'block', fontSize: 14, marginBottom: 12 }}>{t('stock.list.help')}</Text>
            <Input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={t('stock.search')}
                aria-label={t('stock.search')}
                allowClear
                style={{ minHeight: 48 }}
            />
            {sections.map(([section, rows]) => (
                <section key={section} style={{ marginTop: 20 }}>
                    <Text strong style={{ fontSize: 16 }}>{section}</Text>
                    {rows.map(product => (
                        <div key={product.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, borderBottom: '1px solid #EEF1F5' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <Text type={product.active ? undefined : 'secondary'} style={{ display: 'block', fontSize: 15 }}>{product.name}</Text>
                                <Text type="secondary" style={{ fontSize: 13 }}>{summary(product)}</Text>
                            </div>
                            <Switch
                                checked={product.active}
                                loading={busy === product.id}
                                aria-label={product.name}
                                onChange={checked => (checked ? void run(product.id, () => onShow(product)) : setHiding(product))}
                            />
                            <Button
                                icon={<MoreOutlined />}
                                aria-label={formatTranslation(t('stock.list.options'), { name: product.name })}
                                style={{ minWidth: 44, minHeight: 44 }}
                                onClick={() => onOptions(product)}
                            />
                        </div>
                    ))}
                </section>
            ))}

            <Modal
                open={hiding !== null}
                title={hiding ? formatTranslation(t('stock.list.hideTitle'), { name: hiding.name }) : ''}
                maskClosable={false}
                footer={null}
                onCancel={() => { setHiding(null); setReason(''); }}
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>{t('stock.opts.removeHelp')}</Text>
                <Space wrap>
                    {(['stock.list.reason.unused', 'stock.list.reason.season', 'stock.list.reason.duplicate'] as const).map(key => (
                        <Button key={key} style={{ minHeight: 48 }} disabled={busy !== null} onClick={() => hide(t(key))}>{t(key)}</Button>
                    ))}
                </Space>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <Input value={reason} onChange={event => setReason(event.target.value)} maxLength={300} placeholder={t('stock.list.reason.other')} style={{ minHeight: 48 }} />
                    <Button type="primary" style={{ minHeight: 48 }} disabled={!reason.trim() || busy !== null} onClick={() => hide(reason.trim())}>
                        {t('stock.opts.removeConfirm')}
                    </Button>
                </div>
            </Modal>
        </Drawer>
    );
};

export default ListSettingsDrawer;
