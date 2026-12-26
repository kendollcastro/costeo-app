import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Grid, Skeleton, Space, Switch, Table, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { SaveOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { useClient } from '../../contexts/ClientContext';
import { useSectionAccess } from '../../contexts/SectionAccessContext';
import {
    SECTION_ACCESS_ROLES,
    SECTION_KEYS,
    SECTION_LABEL_KEYS,
    buildSectionAccessMatrix,
    cloneSectionAccessMatrix,
    isSectionConfigurable,
    matrixToOverrides,
    type SectionAccessMatrix,
    type SectionAccessRole,
    type SectionKey,
} from '../../domain/access/sections';
import type { TranslationKey } from '../../i18n/translations';

const { Text } = Typography;
const { useBreakpoint } = Grid;

type AccessRow = { section: SectionKey };

const SectionAccessPanel: React.FC = () => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const { overrides, loading, error, save } = useSectionAccess();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const savedMatrix = useMemo(() => buildSectionAccessMatrix(overrides), [overrides]);
    const [draft, setDraft] = useState<SectionAccessMatrix>(() => cloneSectionAccessMatrix(savedMatrix));
    const [baseline, setBaseline] = useState<SectionAccessMatrix>(() => cloneSectionAccessMatrix(savedMatrix));
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => {
        if (loading) return;
        const next = cloneSectionAccessMatrix(savedMatrix);
        setDraft(next);
        setBaseline(next);
        setSaveError(null);
    }, [loading, savedMatrix]);

    const dirty = useMemo(
        () => JSON.stringify(draft) !== JSON.stringify(baseline),
        [draft, baseline]
    );

    useEffect(() => {
        if (!dirty) return;
        const handler = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [dirty]);

    const roleLabel = useCallback(
        (role: SectionAccessRole): string =>
            role === 'all'
                ? t('access.col.restaurant')
                : t(`auth.role.${role}` as TranslationKey),
        [t]
    );

    const sectionLabel = useCallback(
        (section: SectionKey): string => t(SECTION_LABEL_KEYS[section]),
        [t]
    );

    const handleToggle = (role: SectionAccessRole, section: SectionKey, checked: boolean) => {
        setDraft(prev => ({
            ...prev,
            [role]: {
                ...prev[role],
                [section]: checked,
            },
        }));
    };

    const handleSave = async () => {
        if (!dirty || saving || !activeClient?.id) return;
        setSaving(true);
        setSaveError(null);
        try {
            await save(matrixToOverrides(draft));
            setBaseline(cloneSectionAccessMatrix(draft));
            message.success(t('access.saved'));
        } catch (cause) {
            const detail = cause instanceof Error && cause.message ? cause.message : '';
            setSaveError(detail);
            message.error(t('access.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div style={{ padding: '24px 0' }}>
                <Skeleton active paragraph={{ rows: 6 }} />
            </div>
        );
    }

    const renderSwitch = (role: SectionAccessRole, section: SectionKey, compact = false) => {
        const configurable = isSectionConfigurable(role, section);
        const checked = configurable ? draft[role][section] : false;
        return (
            <div style={{ display: 'flex', flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : 'flex-start', gap: compact ? 10 : 4 }}>
                <Switch
                    size="small"
                    checked={checked}
                    disabled={!configurable}
                    onChange={value => handleToggle(role, section, value)}
                    aria-label={`${sectionLabel(section)} ${roleLabel(role)}`}
                />
                {!configurable && (
                    <Text style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.25 }}>
                        {t('access.locked')}
                    </Text>
                )}
            </div>
        );
    };

    const columns: ColumnsType<AccessRow> = [
        {
            title: t('access.col.section'),
            dataIndex: 'section',
            key: 'section',
            fixed: 'left',
            width: 180,
            render: (section: SectionKey) => (
                <Text strong style={{ fontSize: 13 }}>{sectionLabel(section)}</Text>
            ),
        },
        ...SECTION_ACCESS_ROLES.map<ColumnsType<AccessRow>[number]>(role => ({
            title: roleLabel(role),
            key: role,
            width: role === 'all' ? 96 : 132,
            render: (_value, row) => renderSwitch(role, row.section),
        })),
    ];

    return (
        <div style={{ padding: '24px 0' }}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <div>
                    <Text strong style={{ display: 'block', fontSize: 16 }}>
                        {t('access.title')}
                    </Text>
                    <Text type="secondary">{t('access.subtitle')}</Text>
                </div>

                {error && (
                    <Alert
                        type="error"
                        showIcon
                        message={t('access.loadFail')}
                        description={error === 'SECTION_ACCESS_READ_FAILED' ? undefined : error}
                    />
                )}

                {dirty && (
                    <Alert type="warning" showIcon message={t('access.unsaved')} />
                )}

                {saveError !== null && (
                    <Alert
                        type="error"
                        showIcon
                        message={t('access.saveFail')}
                        description={saveError || undefined}
                    />
                )}

                {isMobile ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {SECTION_ACCESS_ROLES.map(role => (
                            <Card
                                key={role}
                                size="small"
                                title={<span style={{ fontSize: 14 }}>{roleLabel(role)}</span>}
                                style={{ borderRadius: 12 }}
                            >
                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    {SECTION_KEYS.map((section, index) => (
                                        <div
                                            key={section}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: 12,
                                                padding: '10px 0',
                                                borderBottom: index === SECTION_KEYS.length - 1 ? 'none' : '1px solid #F3F4F6',
                                            }}
                                        >
                                            <Text style={{ fontSize: 13 }}>{sectionLabel(section)}</Text>
                                            {renderSwitch(role, section, true)}
                                        </div>
                                    ))}
                                </div>
                            </Card>
                        ))}
                    </div>
                ) : (
                    <Table<AccessRow>
                        rowKey="section"
                        size="small"
                        pagination={false}
                        columns={columns}
                        dataSource={SECTION_KEYS.map(section => ({ section }))}
                        scroll={{ x: 'max-content' }}
                    />
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={saving}
                        disabled={!dirty || !activeClient?.id}
                        onClick={() => void handleSave()}
                    >
                        {t('access.save')}
                    </Button>
                </div>
            </Space>
        </div>
    );
};

export default SectionAccessPanel;
