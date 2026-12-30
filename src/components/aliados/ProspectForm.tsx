import React, { useState } from 'react';
import { Alert, Button, Input, Modal, Select, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { PROSPECT_KINDS, PROSPECT_PRIORITIES, type Prospect, type ProspectData } from '../../domain/aliados/prospects';
import { duplicateOf, prospectErrorKey, saveProspect } from '../../services/prospects';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

interface ProspectFormProps { clientId: string; prospect: Prospect | null; onClose: () => void; onSaved: () => Promise<void> }

const EMPTY: ProspectData = { name: '', kind: 'tour_operador', zone: '', priority: 'media', contact_name: '', whatsapp: '', phone: '', email: '', web: '', source: '', notes: '', lang: 'es', next_step: '', next_step_date: null };

const ProspectForm: React.FC<ProspectFormProps> = ({ clientId, prospect, onClose, onSaved }) => {
    const { t } = useLanguage();
    const [draft, setDraft] = useState<ProspectData>(() => (prospect
        ? (Object.fromEntries(Object.keys(EMPTY).map(key => [key, prospect[key as keyof ProspectData]])) as unknown as ProspectData) : EMPTY));
    const [saving, setSaving] = useState(false);
    const [twin, setTwin] = useState<string | null>(null);
    const set = (patch: Partial<ProspectData>) => { setTwin(null); setDraft(prev => ({ ...prev, ...patch })); };

    const save = async () => {
        if (saving || !draft.name.trim()) return;
        setSaving(true);
        try {
            await saveProspect(clientId, prospect?.id ?? null, draft);
            message.success(t('prospects.saved'));
            await onSaved();
            onClose();
        } catch (cause) {
            const found = duplicateOf(cause);
            if (found !== null) setTwin(found);
            else { console.error(cause); message.error(t(prospectErrorKey(cause))); }
        } finally {
            setSaving(false);
        }
    };

    const field: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4, fontSize: 15, fontWeight: 700, alignContent: 'start' };
    const text = (key: 'name' | 'zone' | 'contact_name' | 'whatsapp' | 'phone' | 'email' | 'web' | 'source' | 'next_step', limit: number, type: 'text' | 'tel' | 'email' | 'url' = 'text') => (
        <label style={field}>{t(`prospects.field.${key}` as TranslationKey)}<Input value={draft[key]} maxLength={limit} inputMode={type} onChange={event => set({ [key]: event.target.value })} style={{ minHeight: 48 }} /></label>
    );
    const row: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' };

    return (
        <Modal open onCancel={onClose} width={640} title={t(prospect ? 'prospects.edit' : 'prospects.new')} footer={
            <Button type="primary" block loading={saving} disabled={!draft.name.trim()} onClick={() => void save()} style={{ minHeight: 48 }}>{t('prospects.save')}</Button>
        }>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
                {text('name', 160)}
                <div style={row}>
                    <label style={field}>{t('prospects.field.kind')}<Select value={draft.kind} size="large" options={PROSPECT_KINDS.map(value => ({ value, label: t(`prospects.kind.${value}` as TranslationKey) }))} onChange={kind => set({ kind })} style={{ minHeight: 48 }} /></label>
                    {text('zone', 80)}
                    <label style={field}>{t('prospects.field.priority')}<Select value={draft.priority} size="large" options={PROSPECT_PRIORITIES.map(value => ({ value, label: t(`prospects.priority.${value}` as TranslationKey) }))} onChange={priority => set({ priority })} style={{ minHeight: 48 }} /></label>
                    <label style={field}>{t('prospects.field.lang')}<Select value={draft.lang} size="large" options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} onChange={lang => set({ lang })} style={{ minHeight: 48 }} /></label>
                    {text('contact_name', 120)}{text('whatsapp', 40, 'tel')}{text('phone', 40, 'tel')}{text('email', 160, 'email')}{text('web', 300, 'url')}{text('source', 500, 'url')}{text('next_step', 200)}
                    <label style={field}>{t('prospects.field.next_step_date')}<Input type="date" value={draft.next_step_date ?? ''} onChange={event => set({ next_step_date: event.target.value || null })} style={{ minHeight: 48 }} /></label>
                </div>
                <label style={field}>{t('prospects.field.notes')}<Input.TextArea value={draft.notes} maxLength={2000} autoSize={{ minRows: 2, maxRows: 6 }} onChange={event => set({ notes: event.target.value })} /></label>
                {twin !== null && <Alert type="error" showIcon message={formatTranslation(t('prospects.error.duplicate'), { name: twin || '—' })} />}
            </div>
        </Modal>
    );
};

export default ProspectForm;
