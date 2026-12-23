import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    ClockCircleOutlined,
    LeftOutlined,
    PlusOutlined,
    ReloadOutlined,
    RightOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type { ClockMark, Employee } from '../types';
import {
    getClockMarks,
    getEmployees,
    importClockMarks,
    setClockMarksEmployee,
    updateEmployee,
} from '../services/personal';
import { parseAttlog, type AttlogParseResult } from '../domain/personal/attlog';
import {
    addDays,
    currentWeekStart,
    formatDayName,
    formatDayShort,
    formatWeekRange,
    nextWeekStart,
    parseISODate,
    previousWeekStart,
    toISODate,
    weekDates,
} from '../domain/personal/week';
import {
    employeeDisplayName,
} from '../utils/personal';

const { Title, Text } = Typography;

interface PersonRow {
    key: string;
    clockUserId: string;
    employeeId: string | null;
    label: string;
}

interface LinkRow {
    clockUserId: string;
}

const Clock: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();
    const canManage = can('clock.manage');
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const clientId = activeClient?.id ?? '';

    const [activeTab, setActiveTab] = useState<string>(canManage ? 'upload' : 'marks');
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [marks, setMarks] = useState<ClockMark[]>([]);
    const [marksLoading, setMarksLoading] = useState(false);
    const [weekStart, setWeekStart] = useState<string>(() => currentWeekStart());

    const [fileName, setFileName] = useState('');
    const [parsed, setParsed] = useState<AttlogParseResult | null>(null);
    const [importing, setImporting] = useState(false);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const [extraClockIds, setExtraClockIds] = useState<string[]>([]);
    const [manualClockId, setManualClockId] = useState('');
    const [linkingClockId, setLinkingClockId] = useState<string | null>(null);

    useEffect(() => {
        if (!canManage && activeTab !== 'marks') {
            setActiveTab('marks');
        }
    }, [canManage, activeTab]);

    const loadEmployees = useCallback(async () => {
        if (!clientId) return;
        try {
            const data = await getEmployees(clientId);
            setEmployees(data);
        } catch (error) {
            console.error(error);
        }
    }, [clientId]);

    const loadMarks = useCallback(async () => {
        if (!clientId) return;
        setMarksLoading(true);
        try {
            const from = parseISODate(weekStart);
            const to = parseISODate(addDays(weekStart, 7));
            const data = await getClockMarks(clientId, from.toISOString(), to.toISOString());
            setMarks(data);
        } catch (error) {
            console.error(error);
            message.error(t('clock.marks.loadFail'));
        } finally {
            setMarksLoading(false);
        }
    }, [clientId, weekStart, t]);

    useEffect(() => {
        loadEmployees();
    }, [loadEmployees]);

    useEffect(() => {
        loadMarks();
    }, [loadMarks]);

    const weekDays = useMemo(() => weekDates(weekStart), [weekStart]);

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        setFileName(file.name);
        try {
            const content = await file.text();
            setParsed(parseAttlog(content));
        } catch {
            message.error(t('clock.upload.readFail'));
            setParsed(null);
        }
    };

    const handleImport = async () => {
        if (!clientId || !parsed || parsed.marks.length === 0) return;
        setImporting(true);
        try {
            const inserted = await importClockMarks(clientId, parsed.marks, fileName);
            message.success(
                t('clock.upload.imported')
                    .replace('{inserted}', String(inserted))
                    .replace('{total}', String(parsed.marks.length))
            );
            setExtraClockIds(prev =>
                Array.from(new Set([...prev, ...parsed.marks.map(mark => mark.clock_user_id)]))
            );
            await Promise.all([loadMarks(), loadEmployees()]);
            setActiveTab('marks');
        } catch (error) {
            console.error(error);
            message.error(t('clock.upload.fail'));
        } finally {
            setImporting(false);
        }
    };

    const resetUpload = () => {
        setFileName('');
        setParsed(null);
        if (inputRef.current) inputRef.current.value = '';
    };

    const employeeByClockId = useMemo(() => {
        const map = new Map<string, Employee>();
        employees.forEach(employee => {
            if (employee.clock_user_id) map.set(employee.clock_user_id, employee);
        });
        return map;
    }, [employees]);

    const personData = useMemo(() => {
        const rows = new Map<string, PersonRow>();
        const cells: Record<string, Record<string, string[]>> = {};

        marks.forEach(mark => {
            const employee = employeeByClockId.get(mark.clock_user_id) ?? null;
            const key = employee ? `emp:${employee.id}` : `unlinked:${mark.clock_user_id}`;
            if (!rows.has(key)) {
                rows.set(key, {
                    key,
                    clockUserId: mark.clock_user_id,
                    employeeId: employee?.id ?? null,
                    label: employee ? employeeDisplayName(employee) : mark.clock_user_id,
                });
            }
            const markedAt = new Date(mark.marked_at);
            if (Number.isNaN(markedAt.getTime())) return;
            const day = toISODate(markedAt);
            const time = `${String(markedAt.getHours()).padStart(2, '0')}:${String(
                markedAt.getMinutes()
            ).padStart(2, '0')}`;
            const personCells = cells[key] ?? {};
            const dayTimes = personCells[day] ?? [];
            if (!dayTimes.includes(time)) dayTimes.push(time);
            personCells[day] = dayTimes;
            cells[key] = personCells;
        });

        Object.values(cells).forEach(personCells => {
            Object.values(personCells).forEach(times => times.sort());
        });

        return {
            rows: Array.from(rows.values()).sort((a, b) =>
                a.label.localeCompare(b.label, locale)
            ),
            cells,
        };
    }, [marks, employeeByClockId, locale]);

    const markColumns: ColumnsType<PersonRow> = [
        {
            title: t('clock.marks.employee'),
            key: 'person',
            fixed: 'left',
            width: 190,
            render: (_, row) =>
                row.employeeId ? (
                    <div>
                        <Text strong>{row.label}</Text>
                        <div>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                                #{row.clockUserId}
                            </Text>
                        </div>
                    </div>
                ) : (
                    <div>
                        <Tag color="orange">{t('clock.marks.unlinked')}</Tag>
                        <div>
                            <Text>#{row.clockUserId}</Text>
                        </div>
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
            width: 112,
            align: 'center' as const,
            render: (_: unknown, row: PersonRow) => {
                const times = personData.cells[row.key]?.[day] ?? [];
                if (times.length === 0) return <Text type="secondary">—</Text>;
                return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {times.map(time => (
                            <span key={time} style={{ fontVariantNumeric: 'tabular-nums' }}>
                                {time}
                            </span>
                        ))}
                    </div>
                );
            },
        })),
    ];

    const allClockIds = useMemo(() => {
        const ids = new Set<string>();
        employees.forEach(employee => {
            if (employee.clock_user_id) ids.add(employee.clock_user_id);
        });
        marks.forEach(mark => ids.add(mark.clock_user_id));
        extraClockIds.forEach(id => ids.add(id));
        return Array.from(ids).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    }, [employees, marks, extraClockIds]);

    const linkRows: LinkRow[] = useMemo(
        () => allClockIds.map(clockUserId => ({ clockUserId })),
        [allClockIds]
    );

    const handleLink = async (clockUserId: string, employeeId: string | null) => {
        if (!clientId) return;
        setLinkingClockId(clockUserId);
        try {
            const previousEmployee = employees.find(
                employee => employee.clock_user_id === clockUserId
            );
            if (!employeeId) {
                if (previousEmployee) {
                    await updateEmployee(previousEmployee.id, { clock_user_id: null });
                }
                await setClockMarksEmployee(clientId, clockUserId, null);
                message.success(t('clock.link.saved'));
            } else {
                if (previousEmployee && previousEmployee.id !== employeeId) {
                    await updateEmployee(previousEmployee.id, { clock_user_id: null });
                }
                await updateEmployee(employeeId, { clock_user_id: clockUserId });
                await setClockMarksEmployee(clientId, clockUserId, employeeId);
                message.success(t('clock.link.saved'));
            }
            await Promise.all([loadEmployees(), loadMarks()]);
        } catch (error) {
            console.error(error);
            message.error(t('clock.link.fail'));
        } finally {
            setLinkingClockId(null);
        }
    };

    const handleAddManualId = () => {
        const trimmed = manualClockId.trim();
        if (!trimmed) return;
        setExtraClockIds(prev => Array.from(new Set([...prev, trimmed])));
        setManualClockId('');
    };

    const linkColumns: ColumnsType<LinkRow> = [
        {
            title: t('clock.link.col.clockId'),
            dataIndex: 'clockUserId',
            key: 'clockUserId',
            width: 160,
            render: (value: string) => <Text strong>#{value}</Text>,
        },
        {
            title: t('clock.link.col.employee'),
            key: 'employee',
            render: (_, row) => {
                const linked = employeeByClockId.get(row.clockUserId);
                return (
                    <Select
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        placeholder={t('clock.link.unlinked')}
                        value={linked?.id}
                        loading={linkingClockId === row.clockUserId}
                        disabled={linkingClockId !== null}
                        onChange={value => handleLink(row.clockUserId, value ?? null)}
                        options={employees.map(employee => ({
                            value: employee.id,
                            label: employeeDisplayName(employee),
                        }))}
                        style={{ width: '100%', maxWidth: 300 }}
                    />
                );
            },
        },
        {
            title: t('personal.col.status'),
            key: 'status',
            width: 140,
            render: (_, row) => {
                const linked = employeeByClockId.get(row.clockUserId);
                return linked ? (
                    <Tag color="green">{t('personal.active')}</Tag>
                ) : (
                    <Tag color="orange">{t('clock.link.unlinked')}</Tag>
                );
            },
        },
    ];

    const uploadContent = (
        <div>
            <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
                {t('clock.upload.hint')}
            </Text>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
                <input
                    ref={inputRef}
                    type="file"
                    accept=".dat,.txt,text/plain"
                    aria-label={t('clock.upload.select')}
                    onChange={event => handleFile(event.target.files?.[0])}
                    style={{ display: 'none' }}
                />
                <Button icon={<UploadOutlined />} onClick={() => inputRef.current?.click()}>
                    {t('clock.upload.select')}
                </Button>
                {fileName && <Tag>{fileName}</Tag>}
                {parsed && (
                    <Button type="link" onClick={resetUpload}>
                        {t('personal.cancel')}
                    </Button>
                )}
            </div>

            {parsed && (
                <>
                    <Alert
                        type={parsed.errors.length > 0 ? 'warning' : 'info'}
                        showIcon
                        style={{ marginBottom: 12 }}
                        message={
                            <span>
                                {t('clock.upload.parsed').replace(
                                    '{count}',
                                    String(parsed.marks.length)
                                )}
                                {parsed.errors.length > 0
                                    ? ` · ${t('clock.upload.errors').replace(
                                        '{count}',
                                        String(parsed.errors.length)
                                    )}`
                                    : ''}
                            </span>
                        }
                        description={
                            parsed.marks.length === 0
                                ? t('clock.upload.noMarks')
                                : undefined
                        }
                    />

                    {parsed.errors.length > 0 && (
                        <div
                            style={{
                                maxHeight: 120,
                                overflow: 'auto',
                                border: '1px solid #FDE68A',
                                background: '#FFFBEB',
                                borderRadius: 8,
                                padding: '8px 12px',
                                marginBottom: 12,
                            }}
                        >
                            {parsed.errors.map((error, index) => (
                                <div
                                    key={`${error.line}-${index}`}
                                    style={{ fontSize: 12, color: '#92400E' }}
                                >
                                    {t('personal.import.line')} {error.line}: {error.message}
                                </div>
                            ))}
                        </div>
                    )}

                    {parsed.marks.length > 0 && (
                        <>
                            <Table
                                rowKey={(record: AttlogParseResult['marks'][number], index) =>
                                    `${record.clock_user_id}-${record.marked_at}-${index}`
                                }
                                size="small"
                                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                dataSource={parsed.marks}
                                scroll={{ x: 520 }}
                                columns={[
                                    {
                                        title: t('clock.link.col.clockId'),
                                        dataIndex: 'clock_user_id',
                                        key: 'clock_user_id',
                                        render: (value: string) => <Text strong>#{value}</Text>,
                                    },
                                    {
                                        title: t('personal.hireDate'),
                                        dataIndex: 'date',
                                        key: 'date',
                                    },
                                    { title: t('mySchedule.shift'), dataIndex: 'time', key: 'time' },
                                ]}
                            />
                            <Button
                                type="primary"
                                icon={<UploadOutlined />}
                                loading={importing}
                                onClick={handleImport}
                                style={{ marginTop: 12 }}
                            >
                                {t('clock.upload.import')}
                            </Button>
                        </>
                    )}
                </>
            )}
        </div>
    );

    const marksContent = (
        <div>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 12,
                }}
            >
                <Space wrap>
                    <Button
                        icon={<LeftOutlined />}
                        onClick={() => setWeekStart(previousWeekStart(weekStart))}
                    >
                        {t('schedules.prevWeek')}
                    </Button>
                    <Input
                        type="date"
                        value={weekStart}
                        onChange={event => {
                            const value = event.target.value;
                            if (value) setWeekStart(currentWeekStart(parseISODate(value)));
                        }}
                        style={{ width: 160 }}
                        aria-label={t('schedules.week')}
                    />
                    <Button
                        icon={<RightOutlined />}
                        onClick={() => setWeekStart(nextWeekStart(weekStart))}
                    >
                        {t('schedules.nextWeek')}
                    </Button>
                    <Button onClick={() => setWeekStart(currentWeekStart())}>
                        {t('schedules.thisWeek')}
                    </Button>
                    <Button icon={<ReloadOutlined />} onClick={() => loadMarks()} loading={marksLoading}>
                        {t('clock.marks.today')}
                    </Button>
                </Space>
                <Text type="secondary">{formatWeekRange(weekStart, locale)}</Text>
            </div>

            <Table<PersonRow>
                rowKey="key"
                size="small"
                bordered
                loading={marksLoading}
                columns={markColumns}
                dataSource={personData.rows}
                pagination={false}
                scroll={{ x: 190 + 7 * 112 }}
                locale={{
                    emptyText: (
                        <div style={{ padding: 24 }}>
                            <Text type="secondary">{t('clock.marks.empty')}</Text>
                        </div>
                    ),
                }}
            />
        </div>
    );

    const linkContent = (
        <div>
            <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
                {t('clock.link.hint')}
            </Text>

            <Space.Compact style={{ width: '100%', maxWidth: 420, marginBottom: 16 }}>
                <Input
                    value={manualClockId}
                    placeholder={t('clock.link.manual')}
                    onChange={event => setManualClockId(event.target.value)}
                    onPressEnter={handleAddManualId}
                />
                <Button
                    icon={<PlusOutlined />}
                    disabled={!manualClockId.trim()}
                    onClick={handleAddManualId}
                >
                    {t('clock.link.manual')}
                </Button>
            </Space.Compact>

            <Table<LinkRow>
                rowKey="clockUserId"
                size="small"
                bordered
                columns={linkColumns}
                dataSource={linkRows}
                pagination={false}
                locale={{ emptyText: t('clock.link.empty') }}
            />
        </div>
    );

    const tabItems = [
        ...(canManage
            ? [{ key: 'upload', label: t('clock.tab.upload'), children: uploadContent }]
            : []),
        { key: 'marks', label: t('clock.tab.marks'), children: marksContent },
        ...(canManage
            ? [{ key: 'link', label: t('clock.tab.link'), children: linkContent }]
            : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>
                <ClockCircleOutlined style={{ marginRight: 8 }} />
                {t('clock.title')}
            </Title>
            <Text type="secondary">{t('clock.subtitle')}</Text>

            {!clientId ? (
                <Card variant="borderless" style={{ borderRadius: 16, marginTop: 16 }}>
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
                </Card>
            ) : (
                <Card
                    variant="borderless"
                    style={{
                        borderRadius: 16,
                        marginTop: 16,
                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                    }}
                    styles={{ body: { padding: 16 } }}
                >
                    <Tabs
                        activeKey={activeTab}
                        onChange={setActiveTab}
                        items={tabItems}
                        destroyOnHidden
                    />
                </Card>
            )}
        </div>
    );
};

export default Clock;
