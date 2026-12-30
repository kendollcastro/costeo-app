import React, { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Space, Spin, Typography, message } from 'antd';
import { CopyOutlined, FilePdfOutlined, ShareAltOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { whatsappLink } from '../../domain/cxp/paymentMessage';
import { hasWhatsappPhone } from '../../domain/cxp/paymentNotice';
import { canCopyImages, canShareFiles, toPng } from './noticeFiles';

const { Text } = Typography;
const NO_FILES: readonly File[] = [];

export interface PaymentNoticeModalProps {
    open: boolean;
    title: string;
    messageText: string;
    phone: string;
    /** El chat se elige en WhatsApp a propósito: no se avisa que falta el teléfono. */
    pickChat?: boolean;
    /** Comprobantes del pago, para mandarlos junto al mensaje. */
    files?: readonly File[];
    filesLoading?: boolean;
    /** Aclaración sobre los comprobantes, por ejemplo que no hay. */
    filesNote?: string;
    onChange: (value: string) => void;
    onClose: () => void;
    /** Botón extra, por ejemplo el documento del pago. */
    extra?: React.ReactNode;
}

interface Preview {
    file: File;
    url: string;
    /** null: no es imagen o no se pudo convertir. */
    png: Blob | null;
}

/**
 * Aviso de pago: el mensaje es editable y WhatsApp se abre solo con el toque
 * del usuario. La app no envía nada ni marca el aviso.
 */
const PaymentNoticeModal: React.FC<PaymentNoticeModalProps> = ({
    open, title, messageText, phone, pickChat, files = NO_FILES, filesLoading, filesNote, onChange, onClose, extra,
}) => {
    const { t } = useLanguage();
    const noPhone = !hasWhatsappPhone(phone);
    const [previews, setPreviews] = useState<Preview[]>([]);
    const sharing = open && canShareFiles(files);
    const copyable = previews.filter(item => item.png !== null);
    const autoCopy = !sharing && canCopyImages() && copyable.length === 1;

    // Se convierten al abrir: el portapapeles exige responder al toque enseguida.
    useEffect(() => {
        if (!open || files.length === 0) return undefined;
        let active = true;
        const urls: string[] = [];
        void Promise.all(files.map(async file => {
            const url = URL.createObjectURL(file);
            urls.push(url);
            return { file, url, png: await toPng(file) };
        })).then(items => { if (active) setPreviews(items); });
        return () => {
            active = false;
            urls.forEach(url => URL.revokeObjectURL(url));
            setPreviews([]);
        };
    }, [files, open]);

    const copyImage = async (png: Blob): Promise<boolean> => {
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
            return true;
        } catch (cause) {
            console.error(cause);
            return false;
        }
    };

    const openWhatsApp = async () => {
        if (autoCopy) {
            if (await copyImage(copyable[0].png!)) message.success(t('payables.notify.imageCopied'), 8);
            else message.warning(t('payables.notify.imageFail'), 8);
        }
        window.open(whatsappLink(messageText, phone), '_blank', 'noopener,noreferrer');
    };

    const share = async () => {
        // Algunos WhatsApp reciben la foto pero botan el texto: va copiado por si acaso.
        void navigator.clipboard?.writeText(messageText).catch(() => undefined);
        try {
            await navigator.share({ files: [...files], text: messageText });
        } catch (cause) {
            // Cerrar el menú de compartir no es un error.
            if (!(cause instanceof DOMException && cause.name === 'AbortError')) message.error(t('payables.errors.generic'));
        }
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(messageText);
            message.success(t('payables.notify.copied'));
        } catch {
            message.error(t('payables.errors.generic'));
        }
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={title}
            onCancel={onClose}
            footer={null}
            width={640}
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Text type="secondary" style={{ fontSize: 14 }}>{t('payables.notify.hint')}</Text>
                <Input.TextArea
                    value={messageText}
                    onChange={event => onChange(event.target.value)}
                    autoSize={{ minRows: 6, maxRows: 14 }}
                    aria-label={t('payables.notify.message')}
                />
                {filesLoading && <div role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 15 }}><Spin size="small" /> {t('payables.notify.loadingFiles')}</div>}
                {filesNote && !filesLoading && <div style={{ ...TONE.warn, borderRadius: 10, padding: '10px 14px', fontSize: 15, fontWeight: 600 }}>{filesNote}</div>}
                {previews.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        {previews.map(({ file, url, png }, index) => (
                            <div key={url} style={{ width: 132, display: 'grid', gap: 6 }}>
                                <a href={url} target="_blank" rel="noopener" aria-label={`${t('payables.receipt.title')} ${index + 1}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 150, borderRadius: 10, border: '1px solid #E3E7ED', overflow: 'hidden', background: '#F6F8FB' }}>
                                    {file.type.startsWith('image/')
                                        ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} />
                                        : <FilePdfOutlined style={{ fontSize: 40, color: TONE.late.color }} />}
                                </a>
                                {!sharing && png && copyable.length > 1 && canCopyImages() && (
                                    <Button icon={<CopyOutlined />} style={{ minHeight: 44 }} onClick={() => void copyImage(png).then(done => (done ? message.success(t('payables.notify.imageCopied'), 8) : message.warning(t('payables.notify.imageFail'), 8)))}>
                                        {t('payables.notify.copy')}
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
                {previews.length > 0 && <Text style={{ fontSize: 14 }}>{t(sharing ? 'payables.notify.howShare' : autoCopy ? 'payables.notify.howPaste' : 'payables.notify.howAttach')}</Text>}
                {noPhone && !pickChat && !sharing && (
                    <Alert type="warning" showIcon message={t('payables.notify.noPhone')} />
                )}
                <Space wrap>
                    {sharing && (
                        <Button type="primary" icon={<ShareAltOutlined />} onClick={() => void share()} style={{ minHeight: 48 }}>
                            {t('payables.notify.shareWithReceipt')}
                        </Button>
                    )}
                    <Button
                        type={sharing ? 'default' : 'primary'}
                        icon={<WhatsAppOutlined />}
                        onClick={() => void openWhatsApp()}
                        disabled={filesLoading}
                        style={{ minHeight: 48 }}
                    >
                        {t(sharing ? 'payables.notify.textOnly' : 'payables.notify.openWhatsApp')}
                    </Button>
                    <Button icon={<CopyOutlined />} onClick={() => void copy()} style={{ minHeight: 48 }}>
                        {t('payables.notify.copyText')}
                    </Button>
                    {extra}
                    <Button onClick={onClose} style={{ minHeight: 48 }}>
                        {t('payables.notify.close')}
                    </Button>
                </Space>
            </Space>
        </Modal>
    );
};

export default PaymentNoticeModal;
