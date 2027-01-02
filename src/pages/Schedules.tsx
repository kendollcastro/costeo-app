import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { queryParam } from '../utils/query';
import { createPortal } from 'react-dom';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Grid,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Spin,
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
    WarningOutlined,
    WhatsAppOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { useUnsavedChanges } from '../hooks/useLeaveGuard';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type { Employee, Schedule, ShiftCatalogItem } from '../types';
import {
    createShift,
    getShiftCatalog,
} from '../services/personal';
import { getProfileDisplayName } from '../services/auth';
import { useScheduleWeek } from '../hooks/useScheduleWeek';
import {
    getOrCreateSchedule,
    getPreviousWeekEntries,
    publishSchedule,
    saveScheduleEntries,
    type EntryInput,
} from '../services/schedules';
import { SCHEDULE_AREAS, fixedShiftColor } from '../domain/personal/constants';
import { FIXED_SHIFT_STATES, hasUnrecognizedHours, isEmptyShift, shiftHours, sumShiftHours } from '../domain/personal/hours';
import { buildScheduleWarnings, formatScheduleWhatsApp } from '../domain/personal/warnings';
import {
    addDays,
    currentWeekStart,
    formatDayName,
    formatDayShort,
    formatWeekRange,
    nextWeekStart,
    previousWeekStart,
    startOfWeekMonday,
    toISODate,
    weekDates,
} from '../domain/personal/week';
import {
    areaLabel,
    employeeDisplayName,
    formatDateTimeLabel,
} from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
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
    const [weekStart, setWeekStart] = useState<string>(() => queryParam('semana', /^\d{4}-\d{2}-\d{2}$/) ?? currentWeekStart());
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [catalog, setCatalog] = useState<ShiftCatalogItem[]>([]);
    const [schedule, setSchedule] = useState<Schedule | null>(null);
    const [entries, setEntries] = useState<Record<string, string>>({});
    // Turnos tal como estaban en el servidor al cargar: solo esos se pueden borrar.
    const [loadedEntries, setLoadedEntries] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [copying, setCopying] = useState(false);
    const [catalogOpen, setCatalogOpen] = useState(false);
    const [dirty, setDirty] = useState(false);
    useUnsavedChanges(dirty);
    const [selectedDay, setSelectedDay] = useState<string>(() => currentWeekStart());
    const [otherTarget, setOtherTarget] = useState<{ employeeId: string; day: string } | null>(null);
    const [otherLabel, setOtherLabel] = useState('');
    const [otherSaveToCatalog, setOtherSaveToCatalog] = useState(false);
    const [publisherName, setPublisherName] = useState<string | null>(null);
    // Cambio de semana/área pendiente de confirmar cuando hay cambios sin guardar.
    const [pendingChange, setPendingChange] = useState<(() => void) | null>(null);

    const isDayView = !screens.lg;

    const scheduleWeek = useScheduleWeek(
        clientId ? { clientId, area, weekStart } : null
    );
    const loading = scheduleWeek.loading;
    const loadError = scheduleWeek.error;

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

    // Cuando la carga termina bien, se copian TODOS los datos juntos. Si falla,
    // no se toca nada y la pantalla muestra el error con Reintentar.
    const loadedData = scheduleWeek.data;
    useEffect(() => {
        if (!loadedData) return;
        setEmployees(loadedData.employees);
        setCatalog(loadedData.catalog);
        setSchedule(loadedData.schedule);
        setEntries(loadedData.entries);
        setLoadedEntries(loadedData.entries);
        setDirty(false);
    }, [loadedData]);

    const weekDays = useMemo(() => weekDates(weekStart), [weekStart]);

    useEffect(() => {
        if (!weekDays.includes(selectedDay)) {
            const todayISO = toISODate(new Date());
            setSelectedDay(weekDays.includes(todayISO) ? todayISO : weekStart);
        }
    }, [weekDays, weekStart, selectedDay]);

    useEffect(() => {
        let active = true;
        const publisherId = schedule?.published_by;
        if (!publisherId) {
            setPublisherName(null);
            return;
        }
        getProfileDisplayName(publisherId)
            .then(name => {
                if (active) setPublisherName(name);
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [schedule?.published_by]);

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

    // Claves que tenían turno en el servidor al cargar. El servicio solo borra esas.
    const originallyFilled = useMemo(
        () => Object.entries(loadedEntries)
            .filter(([, label]) => !isEmptyShift(label))
            .map(([key]) => key),
        [loadedEntries]
    );

    const buildEntryRows = (): EntryInput[] => {
        const filled = new Set(originallyFilled);
        const rows: EntryInput[] = [];
        for (const employee of gridEmployees) {
            for (const day of weekDays) {
                const key = cellKey(employee.id, day);
                const label = entries[key] ?? '';
                if (!isEmptyShift(label)) {
                    rows.push({ employee_id: employee.id, day, shift_label: label });
                } else if (filled.has(key)) {
                    // Tenía turno al cargar y se vació: este es el único vacío que se manda.
                    rows.push({ employee_id: employee.id, day, shift_label: '' });
                }
            }
        }
        return rows;
    };

    const emptyCellCount = useMemo(
        () => gridEmployees.reduce(
            (total, employee) => total + weekDays.filter(day => isEmptyShift(entries[cellKey(employee.id, day)])).length,
            0
        ),
        [gridEmployees, weekDays, entries]
    );

    const scheduleWarnings = useMemo(
        () => buildScheduleWarnings(
            gridEmployees.map(employee => ({ id: employee.id, payType: employee.pay_type })),
            entries,
            weekStart,
            area
        ),
        [gridEmployees, entries, weekStart, area]
    );

    const [showWarnings, setShowWarnings] = useState(false);

    const employeeNameOf = useCallback((employeeId: string): string => {
        const found = gridEmployees.find(employee => employee.id === employeeId);
        return found ? employeeDisplayName(found) : employeeId;
    }, [gridEmployees]);

    /** Texto corto por aviso (sin el nombre; la fila lo antepone). */
    const warningDetailText = useCallback((warning: (typeof scheduleWarnings)[number]): string => {
        switch (warning.type) {
            case 'no_day_off':
                return t('schedules.warn.noDayOff');
            case 'many_days_off':
                return formatTranslation(t('schedules.warn.manyDaysOff'), { count: warning.count });
            case 'empty_cells':
                return formatTranslation(t('schedules.warn.emptyCells'), { count: warning.count });
            case 'week_empty':
                return t('schedules.warn.weekEmpty');
            case 'day_without_staff':
                return formatTranslation(t('schedules.warn.dayWithoutStaff'), {
                    day: `${formatDayName(warning.day, locale)} ${formatDayShort(warning.day, locale)}`,
                    area: areaLabel(area, t),
                });
        }
    }, [t, locale, area]);

    /** Líneas visibles: una por persona (sus avisos juntos) + días sin nadie. */
    const warningLines = useMemo(() => {
        const byEmployee = new Map<string, string[]>();
        const lines: string[] = [];
        for (const warning of scheduleWarnings) {
            if (warning.type === 'week_empty') {
                lines.push(t('schedules.warn.weekEmpty'));
            } else if ('employeeId' in warning) {
                const list = byEmployee.get(warning.employeeId) ?? [];
                list.push(warningDetailText(warning));
                byEmployee.set(warning.employeeId, list);
            } else {
                lines.push(warningDetailText(warning));
            }
        }
        byEmployee.forEach((texts, employeeId) => {
            lines.push(`${employeeNameOf(employeeId)}: ${texts.join(' · ')}`);
        });
        return lines;
    }, [scheduleWarnings, employeeNameOf, t, warningDetailText]);

    const weekHoursOf = useCallback((employeeId: string): number =>
        sumShiftHours(weekDays.map(day => entries[cellKey(employeeId, day)]), area),
    [weekDays, entries, area]);

    const handleCopyWhatsApp = async () => {
        const text = formatScheduleWhatsApp({
            employees: gridEmployees.map(employee => ({
                id: employee.id,
                name: employeeDisplayName(employee),
            })),
            entries,
            weekStart,
            dayLabel: day => `${formatDayName(day, locale)} ${formatDayShort(day, locale)}`,
            emptyLabel: '—',
        });
        try {
            await navigator.clipboard.writeText(text);
            message.success(t('schedules.whatsappCopied'));
        } catch {
            message.error(t('schedules.whatsappFail'));
        }
    };

    const fixedStateLabel = useCallback((state: string): string => {
        switch (state) {
            case 'LIBRE':
                return t('schedules.libre');
            case 'VACACIONES':
                return t('schedules.state.vacaciones');
            case 'INCAPACIDAD':
                return t('schedules.state.incapacidad');
            case 'SG':
                return t('schedules.state.sg');
            default:
                return state;
        }
    }, [t]);

    const handleCellChange = (employeeId: string, day: string, next: string | undefined) => {
        if (next === '__otro__') {
            setOtherTarget({ employeeId, day });
            setOtherLabel(entries[cellKey(employeeId, day)] ?? '');
            setOtherSaveToCatalog(false);
            return;
        }
        setCell(employeeId, day, next ?? '');
    };

    const applyOtherShift = async () => {
        if (!otherTarget) return;
        const label = otherLabel.trim();
        if (!label) return;
        setCell(otherTarget.employeeId, otherTarget.day, label);
        if (otherSaveToCatalog && !catalog.some(item => item.label.toUpperCase() === label.toUpperCase())) {
            try {
                await createShift(clientId, { area, label, active: true });
                await loadCatalog();
            } catch (error) {
                console.error(error);
                message.error(t('schedules.catalog.addFail'));
            }
        }
        setOtherTarget(null);
        setOtherLabel('');
        setOtherSaveToCatalog(false);
    };

    const persist = async (): Promise<Schedule | null> => {
        if (!clientId || loadError) return null;
        const key = scheduleWeek.loadedKey;
        // Solo se guarda si lo cargado es del mismo cliente, área y semana.
        if (!key || key.clientId !== clientId || key.area !== area || key.weekStart !== weekStart) {
            message.error(t('schedules.loadFail'));
            return null;
        }
        // Foto de lo que se manda: si algo cambia mientras se guarda, no se da
        // por guardado (además la grilla queda bloqueada).
        const snapshot = { ...entries };
        const rows = buildEntryRows();
        const filled = originallyFilled;
        let current = schedule;
        if (!current) {
            current = await getOrCreateSchedule(clientId, area, weekStart);
            setSchedule(current);
        }
        await saveScheduleEntries(current.id, rows, filled);
        setLoadedEntries(snapshot);
        setDirty(false);
        return current;
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const current = await persist();
            if (!current) return;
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
            // Sin relleno: lo que no venga de la semana anterior queda vacío ("—").
            const nextEntries: Record<string, string> = {};
            previousEntries.forEach(entry => {
                if (!activeIds.has(entry.employee_id)) return;
                if (isEmptyShift(entry.shift_label)) return;
                const newDay = addDays(entry.day, 7);
                if (!weekDays.includes(newDay)) return;
                nextEntries[cellKey(entry.employee_id, newDay)] = entry.shift_label;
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
            ...FIXED_SHIFT_STATES.map(state => ({ value: state, label: fixedStateLabel(state) })),
            ...catalog
                .filter(item => !FIXED_SHIFT_STATES.some(state => fixedStateLabel(state).toLowerCase() === item.label.trim().toLowerCase()))
                .map(item => ({ value: item.label, label: item.label })),
            { value: '__otro__', label: t('schedules.otherShift') },
            { value: '', label: t('schedules.emptyCell') },
        ],
        [catalog, t, fixedStateLabel]
    );

    const columns: ColumnsType<Employee> = [
        {
            title: t('schedules.employee'),
            key: 'employee',
            fixed: 'left',
            width: 150,
            render: (_, employee) => (
                <div>
                    <Text strong>{employeeDisplayName(employee)}</Text>
                    {employee.position && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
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
                    <div style={{ fontSize: 12, textTransform: 'uppercase' as const }}>
                        {formatDayName(day, locale)}
                    </div>
                    <div style={{ fontSize: 12, color: '#6B7280', fontWeight: 400 }}>
                        {formatDayShort(day, locale)}
                    </div>
                </div>
            ),
            key: day,
            width: 112,
            align: 'center' as const,
            onCell: () => ({ style: { padding: 3 } }),
            render: (_: unknown, employee: Employee) => {
                const rawValue = entries[cellKey(employee.id, day)] ?? '';
                const value = rawValue === '' ? undefined : rawValue;
                const color = fixedShiftColor(rawValue);
                const options = rawValue === '' || shiftOptions.some(option => option.value === rawValue)
                    ? shiftOptions
                    : [...shiftOptions, { value: rawValue, label: rawValue }];
                const unrecognized = hasUnrecognizedHours(rawValue, area);
                return (
                    <div style={{ background: color?.bg ?? 'transparent', borderRadius: 8, padding: 2 }}>
                        <Select
                            size="small"
                            variant="borderless"
                            value={value}
                            disabled={cellsDisabled}
                            suffixIcon={null}
                            popupMatchSelectWidth={false}
                            placeholder="—"
                            options={options}
                            onChange={next => handleCellChange(employee.id, day, next)}
                            optionRender={option => {
                                const optionColor = fixedShiftColor(option.value as string);
                                return (
                                    <span>
                                        {optionColor && (
                                            <span
                                                style={{
                                                    display: 'inline-block',
                                                    width: 8,
                                                    height: 8,
                                                    borderRadius: 4,
                                                    background: optionColor.fg,
                                                    marginRight: 6,
                                                }}
                                            />
                                        )}
                                        {option.label}
                                    </span>
                                );
                            }}
                            style={{ width: '100%', color: color?.fg, fontSize: 13, paddingInline: 4 }}
                            aria-label={`${employeeDisplayName(employee)} ${day}`}
                        />
                        {unrecognized && (
                            <div style={{ fontSize: 12, color: '#92400E', padding: '0 6px 3px' }}>
                                <WarningOutlined /> {t('schedules.hoursWarning')}
                            </div>
                        )}
                    </div>
                );
            },
        })),
        {
            title: t('schedules.hours'),
            key: 'hours',
            width: 68,
            align: 'right' as const,
            render: (_: unknown, employee: Employee) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatTranslation(t('schedules.otherShift.hours'), { hours: weekHoursOf(employee.id) })}
                </Text>
            ),
        },
    ];

    const areaOptions = allowedAreas.map(value => ({
        value,
        label: areaLabel(value, t),
    }));

    // Antes de cambiar de semana, fecha o área con cambios sin guardar, se pregunta.
    const confirmIfDirty = (apply: () => void) => {
        if (!dirty) {
            apply();
            return;
        }
        setPendingChange(() => apply);
    };

    const handleWeekInput = (value: string) => {
        if (!value) return;
        confirmIfDirty(() => setWeekStart(startOfWeekMonday(value)));
    };

    // Mientras guarda o publica la grilla queda bloqueada: lo que se escriba
    // después no se puede dar por guardado.
    const cellsDisabled = !canEdit || saving || publishing;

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
                    <Button icon={<WhatsAppOutlined />} onClick={() => void handleCopyWhatsApp()}>
                        {t('schedules.whatsapp')}
                    </Button>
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
                            onChange={value => confirmIfDirty(() => setArea(value))}
                            options={areaOptions}
                            style={{ width: 170 }}
                            aria-label={t('schedules.area')}
                        />
                        <Button
                            icon={<LeftOutlined />}
                            onClick={() => confirmIfDirty(() => setWeekStart(previousWeekStart(weekStart)))}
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
                            onClick={() => confirmIfDirty(() => setWeekStart(nextWeekStart(weekStart)))}
                        >
                            {isMobile ? '' : t('schedules.nextWeek')}
                        </Button>
                        <Button onClick={() => confirmIfDirty(() => setWeekStart(currentWeekStart()))}>
                            {t('schedules.thisWeek')}
                        </Button>
                    </Space>

                    <Space wrap>
                        <Text type="secondary">{formatWeekRange(weekStart, locale)}</Text>
                        {!loadError && (
                            schedule?.status === 'published' ? (
                                <Tag color="green">{t('schedules.status.published')}</Tag>
                            ) : (
                                <Tag>{t('schedules.status.draft')}</Tag>
                            )
                        )}
                        {dirty && !loadError && <Tag color="orange">{t('schedules.dirty')}</Tag>}
                    </Space>
                </div>

                {!loadError && schedule?.status === 'published' && schedule.published_at && (
                    <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 13 }}>
                        {publisherName
                            ? `${t('schedules.publishedBy')} ${publisherName} · `
                            : ''}
                        {t('schedules.publishedAt')}: {formatDateTimeLabel(schedule.published_at, language)}
                    </Text>
                )}

                {scheduleWarnings.length > 0 && (
                    <div style={{ marginBottom: 12 }}>
                        <Button
                            type="link"
                            size="small"
                            style={{ minHeight: 36, fontSize: 13, paddingLeft: 0 }}
                            onClick={() => setShowWarnings(prev => !prev)}
                        >
                            <WarningOutlined style={{ color: '#D97706', marginRight: 6 }} />
                            {scheduleWarnings.length === 1
                                ? t('schedules.warn.countOne')
                                : formatTranslation(t('schedules.warn.count'), { count: scheduleWarnings.length })}
                            {' '}{showWarnings ? '▲' : '▼'}
                        </Button>
                        {showWarnings && (
                            <Alert
                                type="warning"
                                showIcon
                                message={(
                                    <div>
                                        {warningLines.map((line, index) => (
                                            <div key={index} style={{ fontSize: 13 }}>{line}</div>
                                        ))}
                                    </div>
                                )}
                            />
                        )}
                    </div>
                )}

                {loadError ? (
                    <Alert
                        type="error"
                        showIcon
                        message={t('schedules.loadFail')}
                        action={(
                            <Button size="small" style={{ minHeight: 36 }} onClick={scheduleWeek.reload}>
                                {t('payment.retry')}
                            </Button>
                        )}
                    />
                ) : (
                    <>
                {isDayView ? (
                    <Spin spinning={loading}>
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                        <Space wrap size={[6, 6]}>
                            {weekDays.map(day => (
                                <Button
                                    key={day}
                                    type={selectedDay === day ? 'primary' : 'default'}
                                    style={{ minHeight: 48, minWidth: 52, fontSize: 13 }}
                                    onClick={() => setSelectedDay(day)}
                                >
                                    {formatDayShort(day, locale)}
                                </Button>
                            ))}
                        </Space>

                        {gridEmployees.length === 0 ? (
                            <Text type="secondary">{t('schedules.empty')}</Text>
                        ) : (
                            gridEmployees.map(employee => {
                                const value = entries[cellKey(employee.id, selectedDay)] ?? '';
                                const color = fixedShiftColor(value);
                                const unrecognized = hasUnrecognizedHours(value, area);
                                return (
                                    <Card key={employee.id} size="small" style={{ borderRadius: 12 }}>
                                        <div style={{ marginBottom: 8 }}>
                                            <Text strong style={{ fontSize: 15 }}>{employeeDisplayName(employee)}</Text>
                                            <Text type="secondary" style={{ fontSize: 13, marginLeft: 8 }}>
                                                {formatTranslation(t('schedules.otherShift.hours'), { hours: weekHoursOf(employee.id) })}
                                            </Text>
                                            {employee.position && (
                                                <Text type="secondary" style={{ fontSize: 13, marginLeft: 8 }}>
                                                    {employee.position}
                                                </Text>
                                            )}
                                        </div>
                                        <Space wrap size={[6, 6]}>
                                            {catalog.map(item => (
                                                <Button
                                                    key={item.id}
                                                    type={value === item.label ? 'primary' : 'default'}
                                                    disabled={cellsDisabled}
                                                    style={{ minHeight: 48, minWidth: 64, fontSize: 14 }}
                                                    onClick={() => setCell(employee.id, selectedDay, item.label)}
                                                >
                                                    {item.label}
                                                </Button>
                                            ))}
                                            {FIXED_SHIFT_STATES.map(state => {
                                                const stateColor = fixedShiftColor(state)!;
                                                const selected = value.toUpperCase() === state;
                                                return (
                                                    <Button
                                                        key={state}
                                                        disabled={cellsDisabled}
                                                        style={{
                                                            minHeight: 48,
                                                            fontSize: 14,
                                                            ...(selected
                                                                ? {
                                                                    background: stateColor.bg,
                                                                    borderColor: stateColor.fg,
                                                                    color: stateColor.fg,
                                                                    fontWeight: 700,
                                                                }
                                                                : {}),
                                                        }}
                                                        onClick={() => setCell(employee.id, selectedDay, state)}
                                                    >
                                                        {fixedStateLabel(state)}
                                                    </Button>
                                                );
                                            })}
                                            <Button
                                                disabled={cellsDisabled}
                                                style={{
                                                    minHeight: 48,
                                                    fontSize: 14,
                                                    ...(value === ''
                                                        ? { borderColor: '#9CA3AF', fontWeight: 700 }
                                                        : {}),
                                                }}
                                                onClick={() => setCell(employee.id, selectedDay, '')}
                                            >
                                                {t('schedules.emptyCell')}
                                            </Button>
                                            <Button
                                                disabled={cellsDisabled}
                                                style={{ minHeight: 48, fontSize: 14 }}
                                                onClick={() => handleCellChange(employee.id, selectedDay, '__otro__')}
                                            >
                                                {t('schedules.otherShift')}
                                            </Button>
                                        </Space>
                                        {color && (
                                            <div style={{ marginTop: 6 }}>
                                                <Tag
                                                    style={{
                                                        background: color.bg,
                                                        color: color.fg,
                                                        borderColor: color.fg,
                                                        fontSize: 13,
                                                    }}
                                                >
                                                    {fixedStateLabel(value.toUpperCase())}
                                                </Tag>
                                            </div>
                                        )}
                                        {unrecognized && (
                                            <div style={{ marginTop: 4, fontSize: 13, color: '#92400E' }}>
                                                <WarningOutlined /> {t('schedules.hoursWarning')}
                                            </div>
                                        )}
                                    </Card>
                                );
                            })
                        )}
                    </Space>
                    </Spin>
                ) : (
                    <Table<Employee>
                        rowKey="id"
                        size="small"
                        bordered
                        loading={loading}
                        columns={columns}
                        dataSource={gridEmployees}
                        pagination={false}
                        scroll={{ x: 150 + 7 * 112 + 68 }}
                        locale={{
                            emptyText: (
                                <div style={{ padding: 24 }}>
                                    <Text type="secondary">{t('schedules.empty')}</Text>
                                </div>
                            ),
                        }}
                    />
                )}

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
                            <Button icon={<CopyOutlined />} loading={copying} disabled={loading}>
                                {t('schedules.copyPrev')}
                            </Button>
                        </Popconfirm>

                        <Space direction="vertical" size={8} style={{ alignItems: 'flex-end' }}>
                            {schedule?.status === 'published' && dirty && (
                                <Alert
                                    type="warning"
                                    showIcon
                                    message={t('schedules.publishedEditWarning')}
                                    style={{ maxWidth: 420 }}
                                />
                            )}
                            <Space wrap>
                                <Button
                                    icon={<SaveOutlined />}
                                    loading={saving}
                                    disabled={loading}
                                    onClick={handleSave}
                                >
                                    {schedule?.status === 'published'
                                        ? t('schedules.saveChanges')
                                        : t('schedules.saveDraft')}
                                </Button>
                                <Popconfirm
                                    title={emptyCellCount > 0
                                        ? t('schedules.publishConfirmEmpty')
                                        : t('schedules.publishConfirm')}
                                    okText={t('schedules.publish')}
                                    cancelText={t('personal.cancel')}
                                    onConfirm={handlePublish}
                                >
                                    <Button
                                        type="primary"
                                        icon={<SendOutlined />}
                                        loading={publishing}
                                        disabled={loading}
                                    >
                                        {t('schedules.publish')}
                                    </Button>
                                </Popconfirm>
                            </Space>
                        </Space>
                    </div>
                )}
                    </>
                )}
            </Card>

            <Modal
                maskClosable={false}
                open={pendingChange !== null}
                title={t('schedules.dirtyTitle')}
                onOk={() => {
                    const apply = pendingChange;
                    setPendingChange(null);
                    apply?.();
                }}
                onCancel={() => setPendingChange(null)}
                okText={t('schedules.dirtyLeave')}
                cancelText={t('personal.cancel')}
            >
                <Text>{t('schedules.dirtyConfirm')}</Text>
            </Modal>

            <ShiftCatalogModal
                open={catalogOpen}
                clientId={clientId}
                area={area}
                onCancel={() => setCatalogOpen(false)}
                onChanged={loadCatalog}
            />

            <Modal
                maskClosable={false}
                open={otherTarget !== null}
                title={t('schedules.otherShift.title')}
                onOk={() => void applyOtherShift()}
                onCancel={() => setOtherTarget(null)}
                okText={t('schedules.otherShift.apply')}
                cancelText={t('personal.cancel')}
                okButtonProps={{ disabled: otherLabel.trim() === '' }}
            >
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                    <Input
                        size="large"
                        value={otherLabel}
                        onChange={event => setOtherLabel(event.target.value)}
                        placeholder={t('schedules.otherShift.placeholder')}
                        maxLength={30}
                        autoFocus
                        onPressEnter={() => void applyOtherShift()}
                    />
                    {otherLabel.trim() !== '' && (
                        hasUnrecognizedHours(otherLabel, area) ? (
                            <Alert
                                type="warning"
                                showIcon
                                message={formatTranslation(t('schedules.otherShift.hoursWarning'), {
                                    label: otherLabel.trim(),
                                })}
                            />
                        ) : (
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {formatTranslation(t('schedules.otherShift.hours'), {
                                    hours: shiftHours(otherLabel, area).hours,
                                })}
                            </Text>
                        )
                    )}
                    <Checkbox
                        checked={otherSaveToCatalog}
                        onChange={event => setOtherSaveToCatalog(event.target.checked)}
                    >
                        {t('schedules.otherShift.saveToCatalog')}
                    </Checkbox>
                </Space>
            </Modal>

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
