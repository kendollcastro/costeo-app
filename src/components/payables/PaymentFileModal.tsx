import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, Spin, message } from 'antd';
import { DownloadOutlined, EyeOutlined, FilePdfOutlined, PrinterOutlined, ReloadOutlined, ShareAltOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { readableBillNumber } from '../../domain/cxp/openList';
import { payableErrorKey } from '../../services/payables';
import {
    FETCH_BATCH, buildPaymentFile, downloadBillDocument, fetchBillDocuments, getBillDocuments, uploadBillDocument, type BillDocument,
} from '../../services/paymentFile';
import { formatTranslation } from '../../utils/planilla';
import ReceiptPicker from './ReceiptPicker';

export interface FileBill {
    id: string;
    number: string;
    vendor: string;
    /** Con clave de Hacienda se puede buscar en el correo. */
    electronic: boolean;
}

export interface PaymentFileTarget {
    title: string;
    fileName: string;
    /** Pagos de cada depósito. */
    groups: string[][];
    bills: FileBill[];
    /** Depósitos sin comprobante; null si no se pudo revisar. */
    withoutReceipt: number | null;
}

interface PaymentFileModalProps {
    clientId: string;
    target: PaymentFileTarget;
    canManage: boolean;
    onClose: () => void;
}

const pill = (tone: { color: string; background: string }): React.CSSProperties => ({
    ...tone, borderRadius: 999, padding: '3px 12px', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
});

/** Junta portada, facturas y comprobantes de uno o varios pagos en un solo PDF. */
const PaymentFileModal: React.FC<PaymentFileModalProps> = ({ clientId, target, canManage, onClose }) => {
    const { t } = useLanguage();
    const [documents, setDocuments] = useState<BillDocument[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [search, setSearch] = useState<{ done: number; total: number } | null>(null);
    const [mailError, setMailError] = useState('');
    const [notFound, setNotFound] = useState<ReadonlySet<string>>(new Set());
    const [uploading, setUploading] = useState('');
    const [building, setBuilding] = useState(false);
    const [result, setResult] = useState<{ url: string; file: File } | null>(null);
    const alive = useRef(true);
    const bills = useRef(target.bills);

    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);
    useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

    const load = useCallback(async (): Promise<BillDocument[]> => {
        const found = await getBillDocuments(clientId, bills.current.map(bill => bill.id));
        if (alive.current) setDocuments(found);
        return found;
    }, [clientId]);

    const findInMail = useCallback(async (current: readonly BillDocument[]) => {
        const pending = bills.current.filter(bill => bill.electronic && !current.some(item => item.bill_id === bill.id)).map(bill => bill.id);
        if (pending.length === 0) return;
        setMailError('');
        setResult(null);
        try {
            for (let i = 0; i < pending.length && alive.current; i += FETCH_BATCH) {
                setSearch({ done: i, total: pending.length });
                const batch = pending.slice(i, i + FETCH_BATCH);
                const found = await fetchBillDocuments(clientId, batch);
                if (!alive.current) return;
                setNotFound(prev => new Set([...prev, ...batch.filter(id => !found.includes(id))]));
                if (found.length > 0) await load();
            }
        } catch (cause) {
            console.error(cause);
            if (alive.current) setMailError(cause instanceof Error && cause.message === 'INBOX_NOT_CONNECTED' ? 'payables.file.notConnected' : 'payables.file.mailFail');
        } finally {
            if (alive.current) setSearch(null);
        }
    }, [clientId, load]);

    const start = useCallback(async () => {
        setFailed(false);
        try {
            const found = await load();
            if (canManage) await findInMail(found);
        } catch (cause) {
            console.error(cause);
            if (alive.current) setFailed(true);
        }
    }, [canManage, findInMail, load]);

    useEffect(() => {
        void start();
    }, [start]);

    const attach = async (billId: string, file: File) => {
        setUploading(billId);
        try {
            await uploadBillDocument(clientId, billId, file);
            setResult(null);
            await load();
            message.success(t('payables.file.saved'));
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            if (alive.current) setUploading('');
        }
    };

    const view = async (document: BillDocument) => {
        // La pestaña se abre antes de bajar el archivo: después, Safari la bloquea.
        const tab = window.open('', '_blank');
        try {
            const url = URL.createObjectURL(await downloadBillDocument(document));
            if (tab) tab.location.href = url;
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (cause) {
            console.error(cause);
            tab?.close();
            message.error(t('payables.file.viewFail'));
        }
    };

    const build = async () => {
        setBuilding(true);
        try {
            const blob = await buildPaymentFile(clientId, target.groups);
            if (!alive.current) return;
            const file = new File([blob], `${target.fileName}.pdf`, { type: 'application/pdf' });
            setResult({ url: URL.createObjectURL(file), file });
        } catch (cause) {
            console.error(cause);
            message.error(t('payables.file.buildFail'));
        } finally {
            if (alive.current) setBuilding(false);
        }
    };

    const share = async (file: File) => {
        try {
            await navigator.share({ files: [file] });
        } catch (cause) {
            // Cerrar el menú de compartir no es un error.
            if (!(cause instanceof DOMException && cause.name === 'AbortError')) message.error(t('payables.errors.generic'));
        }
    };

    const missing = documents ? target.bills.filter(bill => !documents.some(item => item.bill_id === bill.id)) : [];
    const manyVendors = new Set(target.bills.map(bill => bill.vendor)).size > 1;
    const complete = missing.length === 0 && target.withoutReceipt === 0;
    const canShare = result !== null && typeof navigator.canShare === 'function' && navigator.canShare({ files: [result.file] });

    return (
        <Modal maskClosable={false} open title={target.title} onCancel={onClose} footer={null} width={720}>
            {failed ? (
                <Alert type="error" showIcon message={t('payables.file.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void start()}>{t('payment.retry')}</Button>} />
            ) : !documents ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Spin size="large" /></div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                    <div style={{ ...(complete ? TONE.paid : TONE.warn), borderRadius: 12, padding: '12px 16px', fontSize: 16, fontWeight: 700 }}>
                        {complete ? t('payables.file.complete') : [
                            missing.length > 0 && formatTranslation(t(missing.length === 1 ? 'payables.file.missingOne' : 'payables.file.missingBills'), { count: missing.length }),
                            target.withoutReceipt === null ? t('payables.history.receiptsUnknown')
                                : target.withoutReceipt > 0 && (target.groups.length === 1 ? t('payables.history.noReceiptTag') : formatTranslation(t(target.withoutReceipt === 1 ? 'payables.file.missingReceiptOne' : 'payables.file.missingReceipts'), { count: target.withoutReceipt })),
                        ].filter(Boolean).join(' · ')}
                    </div>

                    {search && (
                        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15 }}>
                            <Spin size="small" /> {formatTranslation(t('payables.file.searching'), { done: Math.min(search.done + 1, search.total), total: search.total })}
                        </div>
                    )}
                    {mailError && <Alert type="info" showIcon message={t(mailError as 'payables.file.mailFail')} />}

                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '42vh', overflowY: 'auto' }}>
                        {target.bills.map(bill => {
                            const own = documents.filter(item => item.bill_id === bill.id);
                            const visible = own.find(item => item.kind === 'doc');
                            return (
                                <li key={bill.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px', padding: '8px 0', borderTop: '1px solid #EEF1F5' }}>
                                    <span style={{ flex: '1 1 150px', minWidth: 0 }}>
                                        <span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>{readableBillNumber(bill.number)}</span>
                                        {manyVendors && <span style={{ fontSize: 13, color: TONE.muted.color }}>{bill.vendor}</span>}
                                        {own.length === 0 && notFound.has(bill.id) && <span style={{ display: 'block', fontSize: 13, color: TONE.muted.color }}>{t('payables.file.notInMail')}</span>}
                                    </span>
                                    <span style={pill(own.length > 0 ? TONE.paid : TONE.warn)}>
                                        {visible ? t('payables.file.hasDoc') : own.length > 0 ? t('payables.file.hasXml') : t('payables.file.noDoc')}
                                    </span>
                                    {visible && <Button type="text" icon={<EyeOutlined />} aria-label={`${t('payables.file.view')} ${bill.number}`} style={{ minWidth: 44, minHeight: 44 }} onClick={() => void view(visible)} />}
                                    {canManage && (
                                        <ReceiptPicker
                                            compact
                                            max={1}
                                            label={t(visible ? 'payables.file.change' : 'payables.receipt.attachShort')}
                                            ariaLabel={`${t(visible ? 'payables.file.change' : 'payables.receipt.attachShort')} ${bill.number}`}
                                            loading={uploading === bill.id}
                                            disabled={uploading !== '' || building}
                                            onPick={files => attach(bill.id, files[0])}
                                        />
                                    )}
                                </li>
                            );
                        })}
                    </ul>

                    {result ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            <Button type="primary" size="large" icon={<PrinterOutlined />} href={result.url} target="_blank" rel="noopener" style={{ minHeight: 52, flex: '1 1 220px' }}>{t('payables.file.open')}</Button>
                            {canShare && <Button size="large" icon={<ShareAltOutlined />} style={{ minHeight: 52 }} onClick={() => void share(result.file)}>{t('payables.receipt.share')}</Button>}
                            <Button size="large" icon={<DownloadOutlined />} href={result.url} download={result.file.name} style={{ minHeight: 52 }}>{t('payables.file.download')}</Button>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            <Button type="primary" size="large" icon={<FilePdfOutlined />} loading={building} disabled={search !== null || uploading !== ''} style={{ minHeight: 52, flex: '1 1 260px' }} onClick={() => void build()}>
                                {t(complete ? 'payables.file.build' : 'payables.file.buildAnyway')}
                            </Button>
                            {canManage && !search && missing.some(bill => bill.electronic) && (
                                <Button size="large" icon={<ReloadOutlined />} disabled={building} style={{ minHeight: 52 }} onClick={() => void findInMail(documents)}>{t('payables.file.searchAgain')}</Button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
};

export default PaymentFileModal;
