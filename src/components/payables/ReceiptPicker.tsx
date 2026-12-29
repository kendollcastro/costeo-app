import React, { useEffect, useRef, useState } from 'react';
import { Button, Tag, Typography, message } from 'antd';
import { CameraOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { payableErrorKey } from '../../services/payables';
import { prepareReceipt } from '../../services/paymentReceipts';
import { formatTranslation } from '../../utils/planilla';

const { Text } = Typography;

export interface ReceiptPickerProps {
    label: string;
    /** Cuántos archivos más se aceptan. */
    max: number;
    /** Para el lector de pantalla, si hay varios iguales en la pantalla. */
    ariaLabel?: string;
    compact?: boolean;
    disabled?: boolean;
    loading?: boolean;
    onPick: (files: File[]) => void | Promise<void>;
}

const hasFiles = (event: DragEvent | React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
const stopFiles = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };

/**
 * Botón y zona para soltar. En iPad y celular el sistema ofrece "Tomar foto",
 * "Fototeca" (para la captura del banco) o "Seleccionar archivo" (PDF).
 */
const ReceiptPicker: React.FC<ReceiptPickerProps> = ({ label, max, ariaLabel, compact, disabled, loading, onPick }) => {
    const { t } = useLanguage();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const depth = useRef(0);
    const [over, setOver] = useState(false);
    const [preparing, setPreparing] = useState(false);
    const blocked = disabled || loading || preparing || max <= 0;

    // Un archivo soltado fuera del cuadro haría que el navegador lo abra y se
    // pierda lo que se está llenando.
    useEffect(() => {
        window.addEventListener('dragover', stopFiles);
        window.addEventListener('drop', stopFiles);
        return () => {
            window.removeEventListener('dragover', stopFiles);
            window.removeEventListener('drop', stopFiles);
        };
    }, []);

    const take = async (picked: File[]) => {
        if (picked.length === 0 || blocked) return;
        if (picked.length > max) message.warning(formatTranslation(t('payables.receipt.tooMany'), { count: max }), 6);
        setPreparing(true);
        try {
            const ready: File[] = [];
            for (const file of picked.slice(0, max)) {
                try {
                    ready.push(await prepareReceipt(file));
                } catch (cause) {
                    console.error(cause);
                    message.error(`${file.name}: ${t(payableErrorKey(cause))}`);
                }
            }
            if (ready.length > 0) await onPick(ready);
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            setPreparing(false);
        }
    };

    const button = (
        <Button
            icon={<CameraOutlined />}
            style={{ minHeight: 44 }}
            disabled={disabled || max <= 0}
            loading={loading || preparing}
            aria-label={ariaLabel}
            onClick={() => inputRef.current?.click()}
        >
            {label}
        </Button>
    );

    return (
        <div
            data-testid="receipt-drop"
            onDragEnter={event => { if (hasFiles(event)) { event.preventDefault(); depth.current += 1; setOver(true); } }}
            onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = blocked ? 'none' : 'copy'; } }}
            onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setOver(false); }}
            onDrop={event => {
                if (!hasFiles(event)) return;
                event.preventDefault();
                depth.current = 0;
                setOver(false);
                void take(Array.from(event.dataTransfer.files));
            }}
            style={{
                borderRadius: 12, border: `2px dashed ${over && !blocked ? TONE.money.color : compact ? 'transparent' : '#C5CDD8'}`,
                background: over && !blocked ? TONE.money.background : 'transparent',
                ...(compact ? {} : { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', padding: 12 }),
            }}
        >
            <input
                ref={inputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple={max > 1}
                hidden
                aria-label={ariaLabel ?? label}
                onChange={event => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    void take(files);
                }}
            />
            {button}
            {!compact && <Text type="secondary" style={{ fontSize: 14 }}>{t('payables.receipt.dropHint')}</Text>}
        </div>
    );
};

/** Archivos elegidos que todavía no se han subido. */
export const PickedFiles: React.FC<{ files: readonly File[]; disabled?: boolean; onRemove: (index: number) => void }> = ({ files, disabled, onRemove }) => (
    files.length === 0 ? null : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {files.map((file, index) => (
                <Tag key={`${file.name}-${index}`} color="green" closable={!disabled} onClose={event => { event.preventDefault(); onRemove(index); }} style={{ fontSize: 14, padding: '6px 10px', margin: 0, maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    {file.name}
                </Tag>
            ))}
        </div>
    )
);

export default ReceiptPicker;
