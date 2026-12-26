import React, { useRef, useState } from 'react';
import { Button, message } from 'antd';
import { CameraOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { payableErrorKey } from '../../services/payables';
import { prepareReceipt } from '../../services/paymentReceipts';

export interface ReceiptPickerProps {
    label: string;
    disabled?: boolean;
    loading?: boolean;
    onPick: (file: File) => void | Promise<void>;
}

/**
 * Un solo botón: en iPad y celular el sistema ofrece "Tomar foto", "Fototeca"
 * (para la captura del banco) o "Seleccionar archivo" (PDF).
 */
const ReceiptPicker: React.FC<ReceiptPickerProps> = ({ label, disabled, loading, onPick }) => {
    const { t } = useLanguage();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [preparing, setPreparing] = useState(false);

    const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setPreparing(true);
        try {
            await onPick(await prepareReceipt(file));
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setPreparing(false);
        }
    };

    return (
        <>
            <input
                ref={inputRef}
                type="file"
                accept="image/*,application/pdf"
                hidden
                aria-label={label}
                onChange={event => void handleFile(event)}
            />
            <Button
                icon={<CameraOutlined />}
                style={{ minHeight: 44 }}
                disabled={disabled}
                loading={loading || preparing}
                onClick={() => inputRef.current?.click()}
            >
                {label}
            </Button>
        </>
    );
};

export default ReceiptPicker;
