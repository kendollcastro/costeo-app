import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { DownloadOutlined, FilePdfOutlined, PrinterOutlined, ShareAltOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { paymentFileName } from '../../domain/cxp/history';

interface PdfFileButtonProps {
    /** Arma el documento. Tiene que ser estable (useCallback): si cambia, el PDF anterior ya no vale. */
    build: () => Promise<Blob>;
    /** Con que empieza el nombre, para que en la carpeta queden en orden. */
    prefix: string;
    name: string;
    label: string;
    /** Lo genera al aparecer, sin tocar nada. */
    auto?: boolean;
    primary?: boolean;
}

/** Botón que arma un PDF y después deja abrirlo, compartirlo o bajarlo. */
const PdfFileButton: React.FC<PdfFileButtonProps> = ({ build: buildBlob, prefix, name, label, auto, primary }) => {
    const { t } = useLanguage();
    const [result, setResult] = useState<{ url: string; file: File } | null>(null);
    const [building, setBuilding] = useState(Boolean(auto));
    const [failed, setFailed] = useState(false);
    const alive = useRef(true);

    const build = useCallback(async () => {
        setBuilding(true);
        setFailed(false);
        try {
            const blob = await buildBlob();
            if (!alive.current) return;
            const file = new File([blob], `${paymentFileName(prefix, name)}.pdf`, { type: 'application/pdf' });
            setResult({ url: URL.createObjectURL(file), file });
        } catch (cause) {
            console.error(cause);
            if (alive.current) setFailed(true);
        } finally {
            if (alive.current) setBuilding(false);
        }
    }, [buildBlob, name, prefix]);

    useEffect(() => {
        alive.current = true;
        if (auto) void build();
        return () => { alive.current = false; };
    }, [auto, build]);
    useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

    if (!result) {
        return (
            <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <Button type={primary ? 'primary' : 'default'} icon={<FilePdfOutlined />} loading={building} style={{ minHeight: 48 }} onClick={() => void build()}>{label}</Button>
                {failed && <span role="alert" style={{ fontSize: 14, color: TONE.late.color }}>{t('payables.file.buildFail')}</span>}
            </span>
        );
    }
    const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [result.file] });
    return (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8 }}>
            <Button type={primary ? 'primary' : 'default'} icon={<PrinterOutlined />} href={result.url} target="_blank" rel="noopener" style={{ minHeight: 48 }}>{t('commissions.file.open')}</Button>
            <Button icon={<DownloadOutlined />} href={result.url} download={result.file.name} style={{ minHeight: 48 }}>{t('payables.file.download')}</Button>
            {canShare && <Button icon={<ShareAltOutlined />} aria-label={t('payables.receipt.share')} style={{ minHeight: 48 }} onClick={() => void navigator.share({ files: [result.file] }).catch(() => undefined)} />}
        </span>
    );
};

export default PdfFileButton;
