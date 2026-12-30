import React from 'react';
import { Button, Drawer, Popconfirm, Select } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { PURCHASE_CATEGORIES, type PurchaseCategory, type VendorSpend } from '../../domain/resultados/results';
import type { TranslationKey } from '../../i18n/translations';

interface VendorDrawerProps {
    vendor: VendorSpend;
    narrow: boolean;
    canEdit: boolean;
    saving: boolean;
    money: (value: number, currency?: 'CRC' | 'USD') => string;
    day: (iso: string) => string;
    onCategory: (scope: 'vendor' | 'doc', key: string, category: PurchaseCategory | null) => void;
    /** Quita una compra anotada a mano. */
    onRemove: (id: string) => void;
    onClose: () => void;
}

/** Facturas del mes de un proveedor, con su categoría. */
const VendorDrawer: React.FC<VendorDrawerProps> = ({ vendor, narrow, canEdit, saving, money, day, onCategory, onRemove, onClose }) => {
    const { t } = useLanguage();
    const name = (category: PurchaseCategory) => t(`results.category.${category}` as TranslationKey);
    const options = PURCHASE_CATEGORIES.map(category => ({ value: category, label: name(category) }));
    return (
        <Drawer open onClose={onClose} title={vendor.name} width={narrow ? '100%' : 520}>
            <div style={{ display: 'grid', gap: 16 }}>
                <div style={{ fontSize: 28, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(vendor.total)}</div>
                <div style={{ display: 'grid', gap: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 700 }}>{t('results.vendor.category')}</span>
                    {canEdit
                        ? <Select<PurchaseCategory> value={vendor.category ?? undefined} placeholder={t('results.group.sin')} disabled={saving} options={options} size="large" style={{ width: '100%', minHeight: 48 }} aria-label={t('results.vendor.category')} onChange={value => onCategory('vendor', vendor.key, value)} />
                        : <span style={{ fontSize: 16 }}>{vendor.category ? name(vendor.category) : t('results.group.sin')}</span>}
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
                    {vendor.docs.map(doc => (
                        <li key={doc.key} style={{ border: '1px solid #E3E7ED', borderRadius: 12, padding: 12, display: 'grid', gap: 8, opacity: doc.doc_category === 'personal' ? 0.7 : 1 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                                <span style={{ minWidth: 0 }}>
                                    <span style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{day(doc.date)} · {t(`results.kind.${doc.kind}` as TranslationKey)}</span>
                                    <span style={{ display: 'block', fontSize: 14, color: '#5B6472', overflowWrap: 'anywhere' }}>{doc.number}</span>
                                </span>
                                <span style={{ fontSize: 16, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(doc.total, doc.currency)}</span>
                            </div>
                            {canEdit
                                ? <Select<PurchaseCategory | ''> value={doc.doc_category ?? ''} disabled={saving} options={[{ value: '', label: t('results.vendor.same') }, ...options]} style={{ width: '100%', minHeight: 44 }} aria-label={`${t('results.vendor.docCategory')} ${doc.number}`} onChange={value => onCategory('doc', doc.key, value || null)} />
                                : doc.doc_category && <span style={{ fontSize: 14 }}>{name(doc.doc_category)}</span>}
                            {canEdit && doc.kind === 'manual' && (
                                <Popconfirm title={t('results.buy.removeAsk')} okText={t('results.buy.remove')} cancelText={t('payroll.cancel')} onConfirm={() => onRemove(doc.key.slice(2))}>
                                    <Button danger disabled={saving} style={{ minHeight: 44 }}>{t('results.buy.remove')}</Button>
                                </Popconfirm>
                            )}
                        </li>
                    ))}
                </ul>
            </div>
        </Drawer>
    );
};

export default VendorDrawer;
