import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Spin, Typography } from 'antd';
import { CheckCircleFilled, ReloadOutlined } from '@ant-design/icons';
import TaskCard, { LEVEL_TONE } from '../components/pendientes/TaskCard';
import { TONE } from '../components/comisiones/tones';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useNavigationState } from '../hooks/useNavigationState';
import { groupTasks, type PendingTasks } from '../domain/pendientes/tasks';
import { getPendingTasks } from '../services/pendingTasks';
import type { TranslationKey } from '../i18n/translations';

/** Lo que falta hacer, de lo más urgente a lo que puede esperar. */
const Today: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const { visibleOptions } = useNavigationState();
    const clientId = activeClient?.id ?? '';
    const [loaded, setLoaded] = useState<{ clientId: string; data: PendingTasks } | null>(null);
    const [failed, setFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const request = useRef(0);

    const load = useCallback(async () => {
        if (!clientId) return;
        const id = ++request.current;
        setRefreshing(true);
        try {
            const data = await getPendingTasks(clientId);
            if (id !== request.current) return;
            setLoaded({ clientId, data });
            setFailed(false);
        } catch (cause) {
            console.error(cause);
            if (id === request.current) setFailed(true);
        } finally {
            if (id === request.current) setRefreshing(false);
        }
    }, [clientId]);

    useEffect(() => {
        void load();
        // Al volver a la app se revisa otra vez: otra persona pudo resolver algo.
        const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [load]);

    const data = loaded?.clientId === clientId ? loaded.data : null;
    const groups = data ? groupTasks(data.tasks, page => visibleOptions.some(option => option.path === page)) : [];
    const total = groups.reduce((sum, group) => sum + group.tasks.length, 0);
    const date = data && new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${data.today}T12:00:00Z`));

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 20 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                    <Typography.Title level={2} style={{ margin: 0 }}>{t('tasks.title')}</Typography.Title>
                    <div style={{ fontSize: 15, color: TONE.muted.color }}>{date ? date.charAt(0).toUpperCase() + date.slice(1) : t('tasks.subtitle')}</div>
                </div>
                <Button icon={<ReloadOutlined />} loading={refreshing && data !== null} style={{ minHeight: 44 }} onClick={() => void load()}>{t('tasks.refresh')}</Button>
            </div>

            {failed && <Alert type="error" showIcon message={t('tasks.fail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('tasks.retry')}</Button>} />}
            {!data && !failed && <div style={{ padding: 60, textAlign: 'center' }}><Spin size="large" /></div>}

            {data && total === 0 && (
                <div style={{ ...TONE.paid, borderRadius: 14, padding: 24, display: 'flex', alignItems: 'center', gap: 14 }}>
                    <CheckCircleFilled style={{ fontSize: 34 }} />
                    <div><div style={{ fontSize: 20, fontWeight: 800 }}>{t('tasks.done')}</div><div style={{ fontSize: 15 }}>{t('tasks.doneHint')}</div></div>
                </div>
            )}

            {groups.filter(group => group.tasks.length > 0).map(group => (
                <section key={group.level} aria-label={t(`tasks.level.${group.level}` as TranslationKey)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <span style={{ width: 12, height: 12, borderRadius: 999, background: LEVEL_TONE[group.level].color }} />
                        <span style={{ fontSize: 18, fontWeight: 800 }}>{t(`tasks.level.${group.level}` as TranslationKey)}</span>
                    </div>
                    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))' }}>
                        {group.tasks.map(task => <TaskCard key={task.key} task={task} level={group.level} />)}
                    </div>
                </section>
            ))}
        </div>
    );
};

export default Today;
