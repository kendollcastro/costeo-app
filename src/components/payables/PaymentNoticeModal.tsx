import React from 'react';
import { Alert, Button, Input, Modal, Space, Typography, message } from 'antd';
import { CopyOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { whatsappLink } from '../../domain/cxp/paymentMessage';
import { hasWhatsappPhone } from '../../domain/cxp/paymentNotice';

const { Text } = Typography;

export interface PaymentNoticeModalProps {
    open: boolean;
    title: string;
    messageText: string;
    phone: string;
    onChange: (value: string) => void;
    onClose: () => void;
    /** Botón extra, por ejemplo el documento del pago. */
    extra?: React.ReactNode;
}

/**
 * Aviso de pago para el proveedor: el mensaje es editable y WhatsApp se abre
 * solo con el toque del usuario. La app no envía nada ni marca el aviso.
 */
const PaymentNoticeModal: React.FC<PaymentNoticeModalProps> = ({
    open, title, messageText, phone, onChange, onClose, extra,
}) => {
    const { t } = useLanguage();
    const noPhone = !hasWhatsappPhone(phone);

    const openWhatsApp = () => {
        window.open(whatsappLink(messageText, phone), '_blank', 'noopener,noreferrer');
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
                <Text type="secondary" style={{ fontSize: 13 }}>{t('payables.notify.hint')}</Text>
                <Input.TextArea
                    value={messageText}
                    onChange={event => onChange(event.target.value)}
                    autoSize={{ minRows: 8, maxRows: 16 }}
                    aria-label={t('payables.notify.message')}
                />
                {noPhone && (
                    <Alert type="warning" showIcon message={t('payables.notify.noPhone')} />
                )}
                <Space wrap>
                    <Button
                        type="primary"
                        icon={<WhatsAppOutlined />}
                        onClick={openWhatsApp}
                        style={{ minHeight: 44 }}
                    >
                        {t('payables.notify.openWhatsApp')}
                    </Button>
                    <Button icon={<CopyOutlined />} onClick={() => void copy()} style={{ minHeight: 44 }}>
                        {t('payables.notify.copy')}
                    </Button>
                    {extra}
                    <Button onClick={onClose} style={{ minHeight: 44 }}>
                        {t('payables.notify.close')}
                    </Button>
                </Space>
            </Space>
        </Modal>
    );
};

export default PaymentNoticeModal;
