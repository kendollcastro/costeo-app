import React from 'react';
import { Button } from 'antd';
import { MailOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { PRIORITY_TONE, STATUS_TONE, pill } from './prospectTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { canMessage, whatsappNumber, type MessageChannel, type Prospect } from '../../domain/aliados/prospects';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

interface ProspectCardProps {
    prospect: Prospect;
    showStatus?: boolean;
    onOpen: () => void;
    /** Sin esto, la tarjeta solo se abre (tablero). */
    onMessage?: (channel: MessageChannel) => void;
}

const ProspectCard: React.FC<ProspectCardProps> = ({ prospect, showStatus, onOpen, onMessage }) => {
    const { t } = useLanguage();
    const number = whatsappNumber(prospect);
    return (
        <div style={{ background: '#fff', border: '1px solid #E3E7ED', borderRadius: 12, padding: 12, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
            <button type="button" onClick={onOpen} style={{ font: 'inherit', textAlign: 'left', cursor: 'pointer', background: 'none', border: 'none', padding: 0, minHeight: 44, color: '#1F2937' }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' }}>{prospect.name}</span>
                <span style={{ display: 'block', fontSize: 14, color: '#5B6472' }}>{[t(`prospects.kind.${prospect.kind}` as TranslationKey), prospect.zone].filter(Boolean).join(' · ')}</span>
            </button>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {showStatus && <span style={{ ...pill, ...STATUS_TONE[prospect.status] }}>{t(`prospects.status.${prospect.status}` as TranslationKey)}</span>}
                <span style={{ ...pill, ...PRIORITY_TONE[prospect.priority] }}>{t(`prospects.priority.${prospect.priority}` as TranslationKey)}</span>
                {prospect.maybe_name && <span style={{ ...pill, ...TONE.late, whiteSpace: 'normal' }}>{formatTranslation(t('prospects.maybe'), { name: prospect.maybe_name })}</span>}
            </div>
            {prospect.next_step && <div style={{ fontSize: 14, color: '#374151' }}>{prospect.next_step}</div>}
            {onMessage && canMessage(prospect.status) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {number && <Button type="primary" icon={<WhatsAppOutlined />} onClick={() => onMessage('whatsapp')} style={{ minHeight: 48, flex: 1 }}>WhatsApp</Button>}
                    {prospect.email && <Button type={number ? 'default' : 'primary'} icon={<MailOutlined />} onClick={() => onMessage('correo')} style={{ minHeight: 48, flex: 1 }}>{t('prospects.mail')}</Button>}
                    {!number && !prospect.email && <Button onClick={onOpen} style={{ minHeight: 48, flex: 1 }}>{t('prospects.open')}</Button>}
                </div>
            )}
        </div>
    );
};

export default ProspectCard;
