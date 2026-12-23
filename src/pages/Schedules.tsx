import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Button,
    Card,
    Grid,
    Input,
    Popconfirm,
    Select,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    CopyOutlined,
    LeftOutlined,
    PrinterOutlined,
    RightOutlined,
    SaveOutlined,
    SendOutlined,
    SettingOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type { Employee, Schedule, ShiftCatalogItem } from '../types';
import {
    getEmployees,
    getShiftCatalog,
} from '../services/personal';
import {
    getOrCreateSchedule,
    getPreviousWeekEntries,
    getSchedule,
    getScheduleEntries,
    publishSchedule,
    saveScheduleEntries,
    type EntryInput,
} from '../services/schedules';
import { LIBRE, SCHEDULE_AREAS } from '../domain/personal/constants';
import {
    addDays,
    currentWeekStart,
    formatDayName,
    formatDayShort,
    formatWeekRange,
    nextWeekStart,
    previousWeekStart,
    startOfWeekMonday,
    weekDates,
} from '../domain/personal/week';
import {
    areaLabel,
    employeeDisplayName,
    formatDateTimeLabel,
} from '../utils/personal';
import SchedulePrintView from '../components/schedules/SchedulePrintView';
import ShiftCatalogModal from '../components/schedules/ShiftCatalogModal';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

const cellKey = (employeeId: string, day: string): string => `${employeeId}|${day}`;

const Schedules: React.FC = () => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { t, language } = useLanguage();
    const { can, role } = useCan();
    const screens = useBreakpoint();
    const isMobile = !screens.md;
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const clientId = activeClient?.id ?? '';
    const canEdit = can('schedules.edit');

    const allowedAreas = useMemo<readonly string[]>(() => {
        if (role === 'kitchen_lead') return ['Cocina'];
        if (role === 'floor_lead') return ['Salón'];
        return SCHEDULE_AREAS;
    }, [role]);

    const [area, setArea] = useState<string>('Cocina');
    const [weekStart, setWeekStart] = useState<string>(() => currentWeekStart());
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [catalog, setCatalog] = useState<ShiftCatalogItem[]>([]);
    const [schedule, setSchedule] = useState<Schedule | null>(null);
    const [entries, setEntries] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [copying, setCopying] = useState(false);
    const [catalogOpen, setCatalogOpen] = useState(false);
    const [dirty, setDirty] = useState(false);

    useEffect(() => {
        if (!allowedAreas.includes(area)) {
            setArea(allowedAreas[0]);
        }
    }, [allowedAreas, area]);

    const loadCatalog = useCallback(async () => {
        if (!clientId) return;
        try {
            const all = await getShiftCatalog(clientId);
            setCatalog(all.filter(item => item.area === area && item.active));
        } catch (error) {
            console.error(error);
        }
    }, [clientId, area]);

    useEffect(() => {
        if (!clientId) return;
        let active = true;

        const load = async () => {
            setLoading(true);
            try {
                const [allEmployees, allShifts, scheduleRow] = await Promise.all([
                    getEmployees(clientId),
                    getShiftCatalog(clientId),
                    getSchedule(clientId, area, weekStart),
                ]);
                if (!active) return;

                setEmployees(allEmployees);
                setCatalog(allShifts.filter(item => item.area === area && item.active));
                setSchedule(scheduleRow);

                const nextEntries: Record<string, string> = {};
                if (scheduleRow) {
                    const savedEntries = await getScheduleEntries(scheduleRow.id);
                    if (!active) return;
                    savedEntries.forEach(entry => {
                        nextEntries[cellKey(entry.employee_id, entry.day)] = entry.shift_label;
                    });
                }
                setEntries(nextEntries);
                setDirty(false);
            } catch (error) {
                console.error(error);
                if (active) message.error(t('schedules.loadFail'));
            } finally {
                if (active) setLoading(false);
            }
        };

        load();
        return () => {
            active = false;
        };
    }, [clientId, area, weekStart, t]);

    const weekDays = useMemo(() => weekDates(weekStart), [weekStart]);

    const gridEmployees = useMemo(
        () =>
            employees
                .filter(employee => employee.active && employee.area === area)
                .sort((a, b) =>
                    employeeDisplayName(a).localeCompare(employeeDisplayName(b), locale)
                ),
        [employees, area, locale]
    );

    const setCell = (employeeId: string, day: string, shiftLabel: string) => {
        setEntries(prev => ({ ...prev, [cellKey(employeeId, day)]: shiftLabel }));
        setDirty(true);
    };

    const buildEntryRows = (): EntryInput[] => {
        const rows: EntryInput[] = [];
        for (const employee of gridEmployees) {
            for (const day of weekDays) {
                rows.push({
                    employee_id: employee.id,
                    day,
                    shift_label: entries[cellKey(employee.id, day)] || LIBRE,
                });
            }
        }
        return rows;
    };

    const persist = async (): Promise<Schedule | null> => {
        if (!clientId) return null;
        let current = schedule;
        if (!current) {
            current = await getOrCreateSchedule(clientId, area, weekStart);
            setSchedule(current);
        }
        await saveScheduleEntries(current.id, buildEntryRows());
        setDirty(false);
        return current;
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            await persist();
            message.success(t('schedules.saved'));
        } catch (error) {
            console.error(error);
            message.error(t('schedules.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    const handlePublish = async () => {
        setPublishing(true);
        try {
            const current = await persist();
            if (!current) return;
            const published = await publishSchedule(current.id);
            setSchedule(published);
            setDirty(false);
            message.success(t('schedules.published'));
        } catch (error) {
            console.error(error);
            message.error(t('schedules.publishFail'));
        } finally {
            setPublishing(false);
        }
    };

    const handleCopyPrevious = async () => {
        if (!clientId) return;
        setCopying(true);
        try {
            const previousEntries = await getPreviousWeekEntries(clientId, area, weekStart);
            if (previousEntries.length === 0) {
                message.info(t('schedules.copyPrevEmpty'));
                return;
            }
            const activeIds = new Set(gridEmployees.map(employee => employee.id));
            const nextEntries: Record<string, string> = {};
            for (const employee of gridEmployees) {
                for (const day of weekDays) {
                    nextEntries[cellKey(employee.id, day)] = LIBRE;
                }
            }
            previousEntries.forEach(entry => {
                if (!activeIds.has(entry.employee_id)) return;
                const newDay = addDays(entry.day, 7);
                if (!weekDays.includes(newDay)) return;
                nextEntries[cellKey(entry.employee_id, newDay)] = entry.shift_label || LIBRE;
            });
            setEntries(nextEntries);
            setDirty(true);
            message.success(t('schedules.copyPrevSuccess'));
        } catch (error) {
            console.error(error);
            message.error(t('schedules.loadFail'));
        } finally {
            setCopying(false);
        }
    };

    const shiftOptions = useMemo(
        () => [
            { value: LIBRE, label: t('schedules.libre') },
            ...catalog.map(item => ({ value: item.label, label: item.label })),
        ],
        [catalog, t]
    );

    const columns: ColumnsType<Employee> = [
        {
            title: t('schedules.employee'),
            key: 'employee',
            fixed: 'left',
            width: 190,
            render: (_, employee) => (
                <div>
                    <Text strong>{employeeDisplayName(employee)}</Text>
                    {employee.position && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                                {employee.position}
                            </Text>
                        </div>
                    )}
                </div>
            ),
        },
        ...weekDays.map(day => ({
            title: (
                <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 11, textTransform: 'uppercase' as const }}>
                        {formatDayName(day, locale)}
                    </div>
                    <div style={{ fontSize: 11, color: '#6B7280', fontWeight: 400 }}>
                        {formatDayShort(day, locale)}
                    </div>
                </div>
            ),
            key: day,
            width: 108,
            align: 'center' as const,
            render: (_: unknown, employee: Employee) => {
                const value = entries[cellKey(employee.id, day)] || LIBRE;
                const options = shiftOptions.some(option => option.value === value)
                    ? shiftOptions
                    : [...shiftOptions, { value, label: value }];
                return (
                    <Select
                        size="small"
                        value={value}
                        disabled={!canEdit}
                        options={options}
                        onChange={next => setCell(employee.id, day, next)}
                        style={{ width: '100%' }}
                        aria-label={`${employeeDisplayName(employee)} ${day}`}
                    />
                );
            },
        })),
    ];

    const areaOptions = allowedAreas.map(value => ({
        value,
        label: areaLabel(value, t),
    }));

    const handleWeekInput = (value: string) => {
        if (!value) return;
        setWeekStart(startOfWeekMonday(value));
    };

    return (
        <div>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                    marginBottom: 16,
                }}
            >
                <div>
                    <Title level={2} style={{ margin: 0 }}>
                        {t('schedules.title')}
                    </Title>
                    <Text type="secondary">{t('schedules.subtitle')}</Text>
                </div>
                <Space wrap>
                    {canEdit && (
                        <Button icon={<SettingOutlined />} onClick={() => setCatalogOpen(true)}>
                            {t('schedules.catalog')}
                        </Button>
                    )}
                    <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
                        {t('schedules.print')}
                    </Button>
                </Space>
            </div>

            <Card
                variant="borderless"
                style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                styles={{ body: { padding: isMobile ? 12 : 16 } }}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginBottom: 16,
                    }}
                >
                    <Space wrap>
                        <Select
                            value={area}
                            onChange={setArea}
                            options={areaOptions}
                            style={{ width: 170 }}
                            aria-label={t('schedules.area')}
                        />
                        <Button
                            icon={<LeftOutlined />}
                            onClick={() => setWeekStart(previousWeekStart(weekStart))}
                        >
                            {isMobile ? '' : t('schedules.prevWeek')}
                        </Button>
                        <Input
                            type="date"
                            value={weekStart}
                            onChange={event => handleWeekInput(event.target.value)}
                            style={{ width: 160 }}
                            aria-label={t('schedules.week')}
                        />
                        <Button
                            icon={<RightOutlined />}
                            onClick={() => setWeekStart(nextWeekStart(weekStart))}
                        >
                            {isMobile ? '' : t('schedules.nextWeek')}
                        </Button>
                        <Button onClick={() => setWeekStart(currentWeekStart())}>
                            {t('schedules.thisWeek')}
                        </Button>
                    </Space>

                    <Space wrap>
                        <Text type="secondary">{formatWeekRange(weekStart, locale)}</Text>
                        {schedule?.status === 'published' ? (
                            <Tag color="green">{t('schedules.status.published')}</Tag>
                        ) : (
                            <Tag>{t('schedules.status.draft')}</Tag>
                        )}
                        {dirty && <Tag color="orange">{t('schedules.dirty')}</Tag>}
                    </Space>
                </div>

                {schedule?.status === 'published' && schedule.published_at && (
                    <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 12 }}>
                        {t('schedules.publishedAt')}: {formatDateTimeLabel(schedule.published_at, language)}
                    </Text>
                )}

                <Table<Employee>
                    rowKey="id"
                    size="small"
                    bordered
                    loading={loading}
                    columns={columns}
                    dataSource={gridEmployees}
                    pagination={false}
                    scroll={{ x: 190 + 7 * 108 }}
                    locale={{
                        emptyText: (
                            <div style={{ padding: 24 }}>
                                <Text type="secondary">{t('schedules.empty')}</Text>
                            </div>
                        ),
                    }}
                />

                {canEdit && (
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 12,
                            flexWrap: 'wrap',
                            marginTop: 16,
                        }}
                    >
                        <Popconfirm
                            title={t('schedules.copyPrevConfirm')}
                            okText={t('schedules.copyPrev')}
                            cancelText={t('personal.cancel')}
                            onConfirm={handleCopyPrevious}
                        >
                            <Button icon={<CopyOutlined />} loading={copying}>
                                {t('schedules.copyPrev')}
                            </Button>
                        </Popconfirm>

                        <Space wrap>
                            <Button
                                icon={<SaveOutlined />}
                                loading={saving}
                                onClick={handleSave}
                            >
                                {t('schedules.saveDraft')}
                            </Button>
                            <Popconfirm
                                title={t('schedules.publishConfirm')}
                                okText={t('schedules.publish')}
                                cancelText={t('personal.cancel')}
                                onConfirm={handlePublish}
                            >
                                <Button
                                    type="primary"
                                    icon={<SendOutlined />}
                                    loading={publishing}
                                >
                                    {t('schedules.publish')}
                                </Button>
                            </Popconfirm>
                        </Space>
                    </div>
                )}
            </Card>

            <ShiftCatalogModal
                open={catalogOpen}
                clientId={clientId}
                area={area}
                onCancel={() => setCatalogOpen(false)}
                onChanged={loadCatalog}
            />

            {createPortal(
                <div id="print-area">
                    <SchedulePrintView
                        clientName={activeClient?.name || ''}
                        area={area}
                        weekStart={weekStart}
                        employees={gridEmployees}
                        entries={entries}
                        madeBy={session?.user.full_name || ''}
                        approvedBy=""
                        publishedAt={
                            schedule?.published_at
                                ? formatDateTimeLabel(schedule.published_at, language)
                                : undefined
                        }
                    />
                </div>,
                document.body
            )}
        </div>
    );
};

export default Schedules;
