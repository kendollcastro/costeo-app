import React from 'react';
import { Link } from 'react-router-dom';
import { RightOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { taskLink, type PendingTask, type TaskLevel } from '../../domain/pendientes/tasks';
import type { TranslationKey } from '../../i18n/translations';
import { formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';

export const LEVEL_TONE = { now: TONE.late, week: TONE.warn, later: TONE.muted } as const;

/** Un pendiente: cuántos son, qué es y el toque para ir a resolverlo. */
const TaskCard: React.FC<{ task: PendingTask; level: TaskLevel }> = ({ task, level }) => {
    const { t, language } = useLanguage();
    const tone = LEVEL_TONE[level];
    const short = (iso: string) => new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
    const amount = [task.crc ? formatMoney(task.crc, 'crc', language) : '', task.usd ? formatMoney(task.usd, 'usd', language) : ''].filter(Boolean).join(' + ');
    const shown = task.days.slice(0, 5).map(short).join(', ') + (task.days.length > 5 ? ` +${task.days.length - 5}` : '');
    const names = [...new Set(task.names)];
    const list = names.slice(0, 4).join(', ') + (names.length > 4 ? ` +${names.length - 4}` : '');
    const detail = task.key === 'backup_stale' && !task.since ? t('backup.none') : formatTranslation(t(`tasks.${task.key}.detail` as TranslationKey), { days: shown, names: list, since: task.since ? short(task.since) : '' });

    return (
        <Link
            to={taskLink(task)}
            data-testid={`task-${task.key}`}
            style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: 14, minHeight: 84, padding: '12px 16px 12px 12px', background: '#fff', border: '1px solid #E3E7ED', borderLeft: `5px solid ${tone.color}`, borderRadius: 12, color: '#1F2937' }}
        >
            <span style={{ ...tone, minWidth: 54, height: 54, padding: '0 10px', borderRadius: 12, display: 'grid', placeItems: 'center', fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{task.count}</span>
            <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 17, fontWeight: 700, lineHeight: 1.25 }}>{t(`tasks.${task.key}` as TranslationKey)}</span>
                {amount && <span style={{ display: 'block', fontSize: 16, fontWeight: 700, color: tone.color, fontVariantNumeric: 'tabular-nums' }}>{amount}</span>}
                <span style={{ display: 'block', fontSize: 14, color: TONE.muted.color, overflowWrap: 'anywhere' }}>{detail}</span>
            </span>
            <RightOutlined style={{ color: TONE.muted.color, fontSize: 16 }} />
        </Link>
    );
};

export default TaskCard;
