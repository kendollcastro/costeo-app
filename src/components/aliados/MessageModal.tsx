import React, { useState } from 'react';
import { Alert, Button, Input, Modal, Segmented, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { fillTemplate, mailUrl, pickTemplate, stepFor, whatsappNumber, whatsappUrl, type MessageChannel, type MessageLang, type Prospect, type ProspectTemplate } from '../../domain/aliados/prospects';
import { logProspectEvent, prospectErrorKey } from '../../services/prospects';
import { formatTranslation } from '../../utils/planilla';

interface MessageModalProps {
    prospect: Prospect;
    channel: MessageChannel;
    templates: readonly ProspectTemplate[];
    onClose: () => void;
    onLogged: () => Promise<void>;
}

/** Texto listo para revisar. La persona lo envía desde su teléfono o su correo y después lo confirma. */
const MessageModal: React.FC<MessageModalProps> = ({ prospect, channel, templates, onClose, onLogged }) => {
    const { t } = useLanguage();
    const step = stepFor(prospect);
    const build = (lang: MessageLang) => {
        const template = step ? pickTemplate(templates, step, channel, lang) : null;
        return { subject: template ? fillTemplate(template.subject, { ...prospect, lang }) : '', body: template ? fillTemplate(template.body, { ...prospect, lang }) : '' };
    };
    const [lang, setLang] = useState<MessageLang>(prospect.lang);
    const [draft, setDraft] = useState(() => build(prospect.lang));
    const [opened, setOpened] = useState(false);
    const [saving, setSaving] = useState(false);
    const number = whatsappNumber(prospect);
    const href = channel === 'whatsapp' ? (number ? whatsappUrl(number, draft.body) : '') : mailUrl(prospect.email, draft.subject, draft.body);
    const ready = draft.body.trim() !== '' && href !== '';

    const confirm = async () => {
        if (saving) return;
        setSaving(true);
        try {
            await logProspectEvent(prospect.id, channel, 'salida', channel === 'correo' && draft.subject ? `${draft.subject}\n\n${draft.body}` : draft.body);
            message.success(t('prospects.send.logged'));
            await onLogged();
            onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(prospectErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal open onCancel={onClose} width={560} title={formatTranslation(t('prospects.send.title'), { name: prospect.name })} footer={null}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                {step && <Segmented<MessageLang> value={lang} onChange={next => { setLang(next); setDraft(build(next)); }} options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} />}
                {!step && <Alert type="info" showIcon message={t(prospect.status === 'respondio' ? 'prospects.send.replied' : 'prospects.send.done')} />}
                {channel === 'correo' && <Input value={draft.subject} maxLength={200} placeholder={t('prospects.template.subject')} aria-label={t('prospects.template.subject')} onChange={event => setDraft(prev => ({ ...prev, subject: event.target.value }))} style={{ minHeight: 48 }} />}
                <Input.TextArea value={draft.body} aria-label={t('prospects.template.body')} autoSize={{ minRows: 6, maxRows: 14 }} maxLength={3000} onChange={event => setDraft(prev => ({ ...prev, body: event.target.value }))} style={{ fontSize: 16 }} />
                <Button type={opened ? 'default' : 'primary'} href={ready ? href : undefined} target={channel === 'whatsapp' ? '_blank' : undefined} rel="noopener noreferrer" disabled={!ready} onClick={() => setOpened(true)} style={{ minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {t(channel === 'whatsapp' ? 'prospects.send.whatsapp' : 'prospects.send.mail')}
                </Button>
                {opened && (
                    <div role="status" style={{ background: '#EFF4FF', borderRadius: 12, padding: 14, display: 'grid', gap: 10 }}>
                        <strong style={{ fontSize: 16 }}>{t('prospects.send.ask')}</strong>
                        <div style={{ display: 'flex', gap: 10 }}>
                            <Button type="primary" loading={saving} onClick={() => void confirm()} style={{ minHeight: 48, flex: 1 }}>{t('prospects.send.yes')}</Button>
                            <Button onClick={onClose} style={{ minHeight: 48, flex: 1 }}>{t('prospects.send.no')}</Button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default MessageModal;
