import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Empty, Input, Modal, Space, Spin, Typography, message } from 'antd';
import { DeleteOutlined, FilePdfOutlined, ShareAltOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { MAX_RECEIPTS_PER_PAYMENT } from '../../domain/cxp/receipts';
import { payableErrorKey } from '../../services/payables';
import { downloadReceipt, getReceipts, removeReceipt, uploadReceipts, type PaymentReceipt, type ReceiptSource } from '../../services/paymentReceipts';
import { formatTranslation } from '../../utils/planilla';
import ReceiptPicker from './ReceiptPicker';

const { Text } = Typography;

interface LoadedReceipt {
    receipt: PaymentReceipt;
    file: File | null;
    url: string;
}

export interface ReceiptsModalProps {
    clientId: string;
    paymentId: string;
    /** Otras partes del mismo depósito: sus comprobantes también se ven aquí. */
    alsoPaymentIds?: readonly string[];
    title: string;
    canEdit: boolean;
    source?: ReceiptSource;
    onClose: () => void;
    onChanged: () => void;
}

const canShare = (file: File): boolean =>
    typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

/** Comprobantes de un pago: ver, agregar, compartir y quitar con motivo. */
const ReceiptsModal: React.FC<ReceiptsModalProps> = ({ clientId, paymentId, alsoPaymentIds, title, canEdit, source = 'vendor', onClose, onChanged }) => {
    const { t } = useLanguage();
    const [items, setItems] = useState<LoadedReceipt[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState<string | null>(null);
    const [reason, setReason] = useState('');
    const [reload, setReload] = useState(0);
    const allIds = [paymentId, ...(alsoPaymentIds ?? [])].join(',');

    // Los archivos son privados: se bajan con la sesión y se muestran desde
    // memoria. Al cerrar se liberan.
    useEffect(() => {
        let active = true;
        const urls: string[] = [];
        const load = async () => {
            setLoading(true);
            setFailed(false);
            try {
                const receipts = await getReceipts(clientId, allIds.split(','), source);
                const loaded = await Promise.all(receipts.map(async (receipt): Promise<LoadedReceipt> => {
                    try {
                        const blob = await downloadReceipt(receipt, source);
                        const url = URL.createObjectURL(blob);
                        urls.push(url);
                        return { receipt, url, file: new File([blob], receipt.file_name || 'comprobante', { type: receipt.mime }) };
                    } catch (cause) {
                        console.error(cause);
                        return { receipt, url: '', file: null };
                    }
                }));
                if (active) setItems(loaded);
                else urls.forEach(url => URL.revokeObjectURL(url));
            } catch (cause) {
                console.error(cause);
                if (active) setFailed(true);
            } finally {
                if (active) setLoading(false);
            }
        };
        void load();
        return () => {
            active = false;
            urls.forEach(url => URL.revokeObjectURL(url));
        };
    }, [clientId, allIds, reload, source]);

    const refresh = useCallback(() => {
        setReload(value => value + 1);
        onChanged();
    }, [onChanged]);

    const add = async (files: File[]) => {
        setBusy(true);
        const failed = await uploadReceipts(clientId, paymentId, files, source);
        setBusy(false);
        if (failed.length < files.length) {
            message.success(t('payables.receipt.saved'));
            refresh();
        }
        if (failed.length > 0) message.error(formatTranslation(t('payables.receipt.someFailed'), { names: failed.map(file => file.name).join(', ') }), 10);
    };

    const share = async (file: File) => {
        try {
            await navigator.share({ files: [file] });
        } catch (cause) {
            // Cerrar el menú de compartir no es un error.
            if (!(cause instanceof DOMException && cause.name === 'AbortError')) message.error(t('payables.errors.generic'));
        }
    };

    const remove = async () => {
        if (!removing || !reason.trim() || busy) return;
        setBusy(true);
        try {
            await removeReceipt(removing, reason.trim(), source);
            setRemoving(null);
            setReason('');
            refresh();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal maskClosable={false} open title={title} onCancel={onClose} footer={null} width={640}>
            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Spin size="large" /></div>
            ) : failed ? (
                <Alert
                    type="error"
                    showIcon
                    message={t('payables.receipt.loadFail')}
                    action={<Button onClick={() => setReload(value => value + 1)}>{t('payment.retry')}</Button>}
                />
            ) : (
                <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    {items.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.receipt.empty')} />}
                    {items.map(({ receipt, url, file }) => (
                        <div key={receipt.id} style={{ border: '1px solid #E3E7ED', borderRadius: 10, padding: 10 }}>
                            {!file ? (
                                <Alert type="warning" showIcon message={t('payables.receipt.loadFail')} />
                            ) : receipt.mime === 'application/pdf' ? (
                                <Button block icon={<FilePdfOutlined />} href={url} target="_blank" rel="noopener" style={{ minHeight: 56 }}>
                                    {receipt.file_name || 'PDF'}
                                </Button>
                            ) : (
                                <a href={url} target="_blank" rel="noopener">
                                    <img
                                        src={url}
                                        alt={t('payables.receipt.title')}
                                        style={{ display: 'block', maxWidth: '100%', maxHeight: '55vh', margin: '0 auto', borderRadius: 6 }}
                                    />
                                </a>
                            )}
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                                <Text type="secondary" style={{ fontSize: 13, marginRight: 'auto' }}>
                                    {receipt.created_by_name || '—'} · {new Date(receipt.created_at).toLocaleDateString('es-CR')}
                                </Text>
                                {file && canShare(file) && (
                                    <Button icon={<ShareAltOutlined />} onClick={() => void share(file)}>{t('payables.receipt.share')}</Button>
                                )}
                                {canEdit && removing !== receipt.id && (
                                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => { setRemoving(receipt.id); setReason(''); }}>
                                        {t('payables.receipt.remove')}
                                    </Button>
                                )}
                            </div>
                            {removing === receipt.id && (
                                <Space.Compact style={{ width: '100%', marginTop: 8 }}>
                                    <Input
                                        value={reason}
                                        onChange={event => setReason(event.target.value)}
                                        placeholder={t('payables.receipt.removeReason')}
                                        aria-label={t('payables.receipt.removeReason')}
                                        maxLength={400}
                                        autoFocus
                                    />
                                    <Button danger loading={busy} disabled={!reason.trim()} onClick={() => void remove()}>{t('payables.receipt.remove')}</Button>
                                    <Button onClick={() => setRemoving(null)}>{t('payables.receipt.keep')}</Button>
                                </Space.Compact>
                            )}
                        </div>
                    ))}
                    {canEdit && items.length < MAX_RECEIPTS_PER_PAYMENT && (
                        <ReceiptPicker label={t('payables.receipt.attach')} max={MAX_RECEIPTS_PER_PAYMENT - items.length} loading={busy} onPick={add} />
                    )}
                </Space>
            )}
        </Modal>
    );
};

export default ReceiptsModal;
