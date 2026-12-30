import React, { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Select, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Prospect } from '../../domain/aliados/prospects';
import { getProviders } from '../../services/commissions';
import { convertProspect, prospectErrorKey } from '../../services/prospects';
import type { CommissionProvider } from '../../types';
import { formatTranslation } from '../../utils/planilla';

interface ConvertModalProps { clientId: string; prospect: Prospect; onClose: () => void; onDone: () => Promise<void> }

/** Crea o enlaza el proveedor de Comisiones y le da su código. */
const ConvertModal: React.FC<ConvertModalProps> = ({ clientId, prospect, onClose, onDone }) => {
    const { t } = useLanguage();
    const [providers, setProviders] = useState<CommissionProvider[]>([]);
    const [failed, setFailed] = useState(false);
    const [providerId, setProviderId] = useState<string | null>(null);
    const [person, setPerson] = useState(prospect.contact_name);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        let alive = true;
        getProviders(clientId).then(list => { if (alive) setProviders(list.filter(item => item.active)); }).catch(cause => { console.error(cause); if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [clientId]);

    const save = async () => {
        if (saving || (!providerId && !person.trim())) return;
        setSaving(true);
        try {
            const code = await convertProspect(prospect.id, providerId, person.trim());
            message.success(formatTranslation(t('prospects.convert.done'), { code }));
            await onDone();
            onClose();
        } catch (cause) {
            console.error(cause);
            message.error(t(prospectErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };
    const field: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, fontSize: 15, fontWeight: 700 };
    return (
        <Modal open onCancel={onClose} title={formatTranslation(t('prospects.convert.title'), { name: prospect.name })} footer={
            <Button type="primary" block loading={saving} disabled={!providerId && !person.trim()} onClick={() => void save()} style={{ minHeight: 48 }}>{t('prospects.convert.save')}</Button>
        }>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                <div style={{ fontSize: 15, color: '#5B6472' }}>{t('prospects.convert.help')}</div>
                <label style={field}>{t('prospects.convert.existing')}
                    <Select<string> allowClear showSearch optionFilterProp="label" size="large" value={providerId ?? undefined} placeholder={t('prospects.convert.new')} options={providers.map(item => ({ value: item.id, label: [item.name, item.company].filter(Boolean).join(' · ') }))} onChange={value => setProviderId(value ?? null)} style={{ minHeight: 48 }} />
                </label>
                {failed && <Alert type="warning" showIcon message={t('prospects.convert.listFail')} />}
                {!providerId && <label style={field}>{t('prospects.convert.person')}<Input value={person} maxLength={120} onChange={event => setPerson(event.target.value)} style={{ minHeight: 48 }} /></label>}
            </div>
        </Modal>
    );
};

export default ConvertModal;
