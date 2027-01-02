import React, { useEffect, useState } from 'react';
import { Alert, Spin } from 'antd';
import { CheckCircleFilled, WarningFilled } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { getBackupStatus, type BackupStatus } from '../../services/backup';
import { formatDateTimeLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';

const STALE_MS = 2 * 86_400_000;

/** Cuándo fue el último respaldo y qué trae. Se hace solo; aquí solo se ve. */
const BackupPanel: React.FC = () => {
    const { t, language } = useLanguage();
    const [state, setState] = useState<{ status: BackupStatus; stale: boolean } | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        getBackupStatus()
            .then(status => { if (active) setState({ status, stale: !status.good || Date.now() - Date.parse(status.good.made_at) > STALE_MS }); })
            .catch(cause => { console.error(cause); if (active) setFailed(true); });
        return () => { active = false; };
    }, []);

    if (failed) return <Alert type="error" showIcon message={t('backup.loadFail')} />;
    if (!state) return <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>;
    const { status: { good, last }, stale } = state;
    const number = (value: number) => new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', { maximumFractionDigits: 1 }).format(value);
    const figures = good ? [
        [t('backup.last'), formatDateTimeLabel(good.made_at, language)],
        [t('backup.rows'), number(good.row_count)],
        [t('backup.files'), number(good.file_count)],
        [t('backup.size'), good.bytes >= 1_000_000 ? `${number(good.bytes / 1_000_000)} MB` : `${number(good.bytes / 1000)} KB`],
    ] : [];

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, maxWidth: 760 }}>
            <div style={{ ...(stale ? TONE.late : TONE.paid), borderRadius: 14, padding: 18, display: 'flex', alignItems: 'center', gap: 14 }}>
                {stale ? <WarningFilled style={{ fontSize: 30 }} /> : <CheckCircleFilled style={{ fontSize: 30 }} />}
                <div>
                    <div style={{ fontSize: 19, fontWeight: 800 }}>{t(stale ? 'backup.stale' : 'backup.ok')}</div>
                    {!good && <div style={{ fontSize: 15 }}>{t('backup.none')}</div>}
                </div>
            </div>
            {figures.length > 0 && (
                <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                    {figures.map(([label, value]) => (
                        <div key={label} style={{ border: '1px solid #E3E7ED', borderRadius: 12, padding: '12px 14px' }}>
                            <div style={{ fontSize: 14, color: TONE.muted.color }}>{label}</div>
                            <div style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
                        </div>
                    ))}
                </div>
            )}
            {last?.error && <Alert type="error" showIcon message={formatTranslation(t('backup.failed'), { error: last.error })} />}
            {good && good.files_missing > 0 && <Alert type="warning" showIcon message={formatTranslation(t('backup.missing'), { count: String(good.files_missing) })} />}
            <div style={{ fontSize: 15 }}>{t('backup.where')}</div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{t('backup.private')}</div>
        </div>
    );
};

export default BackupPanel;
