import React, { useState } from 'react';
import { Alert, Button, Input, InputNumber, Modal, message } from 'antd';
import { formatAmount, parseAmount } from './colonesInput';
import { useLanguage } from '../../contexts/LanguageContext';
import { PURCHASE_CATEGORIES, similarPurchases, type ResultDoc } from '../../domain/resultados/results';
import { addManualPurchase, type ManualPurchase } from '../../services/results';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

interface PurchaseModalProps {
    clientId: string;
    docs: ResultDoc[];
    today: string;
    day: (iso: string) => string;
    onClose: () => void;
    onSaved: () => Promise<void>;
}
const CATEGORIES = PURCHASE_CATEGORIES.filter((category): category is ManualPurchase['category'] => category !== 'personal');

/** Compra sin factura electrónica: feria, pulpería. */
const PurchaseModal: React.FC<PurchaseModalProps> = ({ clientId, docs, today, day, onClose, onSaved }) => {
    const { t } = useLanguage();
    const [date, setDate] = useState(today);
    const [vendor, setVendor] = useState('');
    const [amount, setAmount] = useState<number | null>(null);
    const [category, setCategory] = useState<ManualPurchase['category'] | null>(null);
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const ready = date !== '' && date <= today && vendor.trim() !== '' && amount !== null && amount > 0 && category !== null;
    const twin = amount !== null && date ? similarPurchases(docs, date, amount)[0] : undefined;

    const save = async () => {
        if (!ready || saving) return;
        setSaving(true);
        try {
            await addManualPurchase(clientId, { day: date, vendor: vendor.trim(), amount, category, note: note.trim() });
            message.success(t('results.buy.saved'));
            await onSaved();
            onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(cause instanceof Error && cause.message.includes('RESULTS_PURCHASE') ? 'results.buy.invalid' : 'results.saveFail'));
        } finally {
            setSaving(false);
        }
    };
    const field: React.CSSProperties = { display: 'grid', gap: 6, fontSize: 15, fontWeight: 700 };

    return (
        <Modal open onCancel={onClose} title={t('results.buy.title')} width={520} footer={
            <Button type="primary" block loading={saving} disabled={!ready} onClick={() => void save()} style={{ minHeight: 48 }}>{t(twin ? 'results.buy.anyway' : 'results.buy.save')}</Button>
        }>
            <div style={{ display: 'grid', gap: 14 }}>
                <div style={{ fontSize: 15, color: '#5B6472' }}>{t('results.buy.help')}</div>
                <label style={field}>{t('results.buy.vendor')}<Input value={vendor} maxLength={120} placeholder={t('results.buy.vendorHint')} onChange={event => setVendor(event.target.value)} style={{ minHeight: 48 }} /></label>
                <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <label style={field}>{t('results.buy.amount')}<InputNumber<number> value={amount} min={0} max={100000000} precision={2} controls={false} inputMode="decimal" prefix="₡" size="large" formatter={formatAmount} parser={parseAmount} onChange={next => setAmount(typeof next === 'number' ? next : null)} style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center' }} /></label>
                    <label style={field}>{t('results.buy.day')}<Input type="date" value={date} max={today} onChange={event => setDate(event.target.value)} style={{ minHeight: 48 }} /></label>
                </div>
                <div role="group" aria-label={t('results.buy.category')} style={field}>
                    {t('results.buy.category')}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {CATEGORIES.map(key => <Button key={key} type={category === key ? 'primary' : 'default'} aria-pressed={category === key} onClick={() => setCategory(key)} style={{ minHeight: 48 }}>{t(`results.category.${key}` as TranslationKey)}</Button>)}
                    </div>
                </div>
                <label style={field}>{t('results.buy.note')}<Input value={note} maxLength={200} onChange={event => setNote(event.target.value)} style={{ minHeight: 48 }} /></label>
                {twin && <Alert type="warning" showIcon message={formatTranslation(t('results.buy.similar'), { name: twin.vendor, date: day(twin.date) })} />}
            </div>
        </Modal>
    );
};

export default PurchaseModal;
