import React, { useState } from 'react';
import { Alert, Button, Input, Modal, Typography, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { stockCountError } from '../../services/stockCounts';
import type { CountProduct } from '../../types';

const { Text } = Typography;

export interface AddProductModalProps {
    /** Categoría actual (por defecto). */
    currentSection: string;
    /** Productos sacados de la lista del área. */
    removed: CountProduct[];
    online: boolean;
    onClose: () => void;
    onAdd: (input: { name: string; unit: string; section: string; note: string }) => Promise<void>;
    onRestore: (product: CountProduct) => Promise<void>;
    /** Anotar algo solo en este conteo, sin agregarlo a la lista. */
    onExtra: () => void;
}

const AddProductModal: React.FC<AddProductModalProps> = ({
    currentSection, removed, online, onClose, onAdd, onRestore, onExtra,
}) => {
    const { t } = useLanguage();
    const [name, setName] = useState('');
    const [unit, setUnit] = useState('');
    const [section, setSection] = useState(currentSection);
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [restoring, setRestoring] = useState<string | null>(null);

    const add = async () => {
        if (!name.trim() || !unit.trim() || saving) return;
        if (!online) {
            message.warning(t('stock.add.needOnline'));
            return;
        }
        setSaving(true);
        try {
            await onAdd({ name: name.trim(), unit: unit.trim(), section: section.trim(), note: note.trim() });
            onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setSaving(false);
        }
    };

    const restore = async (product: CountProduct) => {
        if (!online) {
            message.warning(t('stock.add.needOnline'));
            return;
        }
        setRestoring(product.id);
        try {
            await onRestore(product);
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setRestoring(null);
        }
    };

    return (
        <Modal maskClosable={false} open title={t('stock.add.title')} onCancel={onClose} footer={null} width={520}>
            <Button block style={{ minHeight: 48, marginBottom: 14 }} onClick={onExtra}>{t('stock.add.onlyThis')}</Button>
            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.add.name')}</Text>
            <Input value={name} onChange={e => setName(e.target.value)} maxLength={160} style={{ minHeight: 48 }} />
            <Text strong style={{ display: 'block', fontSize: 14, marginTop: 12, marginBottom: 6 }}>{t('stock.add.unit')}</Text>
            <Input value={unit} onChange={e => setUnit(e.target.value)} placeholder={t('stock.add.unitPlaceholder')} maxLength={40} style={{ minHeight: 48 }} />
            <Text strong style={{ display: 'block', fontSize: 14, marginTop: 12, marginBottom: 6 }}>{t('stock.add.section')}</Text>
            <Input value={section} onChange={e => setSection(e.target.value)} maxLength={80} style={{ minHeight: 48 }} />
            <Text strong style={{ display: 'block', fontSize: 14, marginTop: 12, marginBottom: 6 }}>{t('stock.add.note')}</Text>
            <Input value={note} onChange={e => setNote(e.target.value)} maxLength={300} style={{ minHeight: 48 }} />
            <Alert type="info" showIcon message={t('stock.add.help')} style={{ marginTop: 12 }} />

            {removed.length > 0 && (
                <div style={{ marginTop: 16 }}>
                    <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 6 }}>{t('stock.add.removed')}</Text>
                    {removed.map(product => (
                        <div key={product.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                            <Text style={{ fontSize: 14 }}>{product.name}</Text>
                            <Button
                                style={{ minHeight: 44 }}
                                loading={restoring === product.id}
                                onClick={() => void restore(product)}
                            >
                                {t('stock.add.restore')}
                            </Button>
                        </div>
                    ))}
                </div>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 18 }}>
                <Button style={{ minHeight: 48 }} onClick={onClose} disabled={saving}>{t('sales.history.close')}</Button>
                <Button
                    type="primary"
                    style={{ minHeight: 48 }}
                    loading={saving}
                    disabled={!name.trim() || !unit.trim() || !section.trim()}
                    onClick={() => void add()}
                >
                    {t('stock.add.submit')}
                </Button>
            </div>
        </Modal>
    );
};

export default AddProductModal;
