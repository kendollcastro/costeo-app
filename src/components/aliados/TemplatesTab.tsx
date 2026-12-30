import React, { useState } from 'react';
import { Button, Input, Segmented, message } from 'antd';
import { panel } from '../resultados/resultTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { fillTemplate, type MessageChannel, type MessageLang, type ProspectTemplate, type TemplateStep } from '../../domain/aliados/prospects';
import { prospectErrorKey, saveProspectTemplate } from '../../services/prospects';
import type { TranslationKey } from '../../i18n/translations';

interface TemplatesTabProps { clientId: string; templates: readonly ProspectTemplate[]; narrow: boolean; onSaved: () => Promise<void> }
const STEPS: readonly TemplateStep[] = ['p1', 's2', 's3', 'bienvenida'];
const SAMPLE = { name: 'Hotel Ejemplo', contact_name: 'Ana', code: 'ORG-7K2M' };

const TemplatesTab: React.FC<TemplatesTabProps> = ({ clientId, templates, narrow, onSaved }) => {
    const { t } = useLanguage();
    const [step, setStep] = useState<TemplateStep>('p1');
    const [channel, setChannel] = useState<MessageChannel>('whatsapp');
    const [lang, setLang] = useState<MessageLang>('es');
    const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const saved = templates.find(item => item.step === step && item.channel === channel && item.lang === lang);
    const value = draft ?? { subject: saved?.subject ?? '', body: saved?.body ?? '' };
    const change = (apply: () => void) => { setDraft(null); apply(); };

    const save = async () => {
        if (saving || !value.body.trim()) return;
        setSaving(true);
        try {
            await saveProspectTemplate(clientId, { step, channel, lang, ...value });
            message.success(t('prospects.template.saved'));
            await onSaved();
            setDraft(null);
        } catch (cause) {
            console.error(cause);
            message.error(t(prospectErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };
    return (
        <section style={{ ...panel, padding: narrow ? 14 : 20, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {STEPS.map(key => <Button key={key} type={step === key ? 'primary' : 'default'} aria-pressed={step === key} onClick={() => change(() => setStep(key))} style={{ minHeight: 48 }}>{t(`prospects.step.${key}` as TranslationKey)}</Button>)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Segmented<MessageChannel> size="large" value={channel} onChange={next => change(() => setChannel(next))} options={[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'correo', label: t('prospects.mail') }]} />
                <Segmented<MessageLang> size="large" value={lang} onChange={next => change(() => setLang(next))} options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} />
            </div>
            <div style={{ display: 'grid', gap: 16, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', alignItems: 'start' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
                    {channel === 'correo' && <Input value={value.subject} maxLength={200} placeholder={t('prospects.template.subject')} aria-label={t('prospects.template.subject')} onChange={event => setDraft({ ...value, subject: event.target.value })} style={{ minHeight: 48 }} />}
                    <Input.TextArea value={value.body} maxLength={3000} placeholder={t('prospects.template.empty')} aria-label={t('prospects.template.body')} autoSize={{ minRows: 8, maxRows: 18 }} onChange={event => setDraft({ ...value, body: event.target.value })} style={{ fontSize: 16 }} />
                    <div style={{ fontSize: 14, color: '#5B6472' }}>{t('prospects.template.vars')} {'{{nombre}} {{negocio}} {{codigo}}'}</div>
                    <Button type="primary" loading={saving} disabled={!draft || !value.body.trim()} onClick={() => void save()} style={{ minHeight: 48 }}>{t('prospects.template.save')}</Button>
                </div>
                <div style={{ background: channel === 'whatsapp' ? '#E8F5EC' : '#F8FAFC', borderRadius: 12, padding: 14, fontSize: 15, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    <strong style={{ display: 'block', marginBottom: 6 }}>{t('prospects.template.preview')}</strong>
                    {channel === 'correo' && value.subject && <strong style={{ display: 'block' }}>{fillTemplate(value.subject, { ...SAMPLE, lang })}</strong>}
                    {value.body ? fillTemplate(value.body, { ...SAMPLE, lang }) : t('prospects.template.none')}
                </div>
            </div>
        </section>
    );
};

export default TemplatesTab;
