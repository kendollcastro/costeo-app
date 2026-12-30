import React, { useState } from 'react';
import ProspectCard from './ProspectCard';
import { STATUS_TONE } from './prospectTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { PROSPECT_STATUSES, byUrgency, type Prospect, type ProspectStatus } from '../../domain/aliados/prospects';
import type { TranslationKey } from '../../i18n/translations';

interface ProspectBoardProps { prospects: readonly Prospect[]; narrow: boolean; onOpen: (id: string) => void; onMove: (prospect: Prospect, status: ProspectStatus) => void }

/** Tablero por estado: columnas que se arrastran en la compu; en el celular, un estado a la vez. */
const ProspectBoard: React.FC<ProspectBoardProps> = ({ prospects, narrow, onOpen, onMove }) => {
    const { t } = useLanguage();
    const [status, setStatus] = useState<ProspectStatus>('nuevo');
    const [dragged, setDragged] = useState<string | null>(null);
    const [over, setOver] = useState<ProspectStatus | null>(null);
    const of = (key: ProspectStatus) => prospects.filter(item => item.status === key).sort(byUrgency);
    const name = (key: ProspectStatus) => t(`prospects.status.${key}` as TranslationKey);
    if (narrow) {
        return (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {PROSPECT_STATUSES.map(key => (
                        <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)} style={{ font: 'inherit', cursor: 'pointer', minHeight: 48, padding: '4px 14px', borderRadius: 12, border: '2px solid transparent', fontSize: 15, fontWeight: 700, background: status === key ? STATUS_TONE[key].color : STATUS_TONE[key].background, color: status === key ? '#fff' : STATUS_TONE[key].color }}>{name(key)} {of(key).length}</button>
                    ))}
                </div>
                {of(status).map(item => <ProspectCard key={item.id} prospect={item} onOpen={() => onOpen(item.id)} />)}
                {of(status).length === 0 && <div style={{ fontSize: 15, color: '#5B6472' }}>{t('prospects.noneHere')}</div>}
            </div>
        );
    }
    return (
        <div style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8, alignItems: 'flex-start' }}>
            {PROSPECT_STATUSES.map(key => (
                <section key={key} aria-label={name(key)}
                    onDragOver={event => { event.preventDefault(); setOver(key); }}
                    onDragLeave={() => setOver(prev => (prev === key ? null : prev))}
                    onDrop={event => { event.preventDefault(); setOver(null); const item = prospects.find(row => row.id === dragged); setDragged(null); if (item && item.status !== key) onMove(item, key); }}
                    style={{ flex: '1 0 190px', minWidth: 0, background: over === key ? STATUS_TONE[key].background : '#F8FAFC', border: `2px ${over === key ? 'dashed' : 'solid'} ${over === key ? STATUS_TONE[key].color : '#EDF0F4'}`, borderRadius: 14, padding: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: STATUS_TONE[key].color, fontSize: 15, fontWeight: 800, padding: '4px 4px 10px' }}><span>{name(key)}</span><span>{of(key).length}</span></div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, maxHeight: '62vh', overflowY: 'auto' }}>
                        {of(key).map(item => (
                            <div key={item.id} draggable onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id); setDragged(item.id); }} onDragEnd={() => { setDragged(null); setOver(null); }} style={{ opacity: dragged === item.id ? 0.4 : 1, cursor: 'grab' }}>
                                <ProspectCard prospect={item} onOpen={() => onOpen(item.id)} />
                            </div>
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
};

export default ProspectBoard;
