import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Empty,
    Grid,
    Popconfirm,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import { todayInCostaRica } from '../domain/ventas/periods';
import { InputNumber } from '../components/common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import {
    CheckCircleOutlined,
    LeftOutlined,
    PrinterOutlined,
    ReloadOutlined,
    RightOutlined,
    SaveOutlined,
    SettingOutlined,
    SyncOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLeaveGuard, useUnsavedChanges } from '../hooks/useLeaveGuard';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    Employee,
    ServiceAttendance,
    ServiceChargeDaily,
    ServiceConfig,
    ServicePaymentMethod,
    ServicePayout,
    ServicePeriod,
} from '../types';
import { getEmployees } from '../services/personal';
import { getSgScheduleDays } from '../services/schedules';
import { formatTranslation } from '../utils/planilla';
import {
    approveServicePeriod,
    getServiceAttendance,
    getServiceConfig,
    getServiceDaily,
    getServicePeriod,
    getServicePayouts,
    registerServicePeriodPayment,
    saveServiceAttendance,
    setServicePayoutSigned,
    syncInvuService,
    type ServiceAttendanceInput,
} from '../services/service';
import {
    currentServicePeriodStart,
    formatServicePeriodDay,
    formatServicePeriodRange,
    nextServicePeriodStart,
    paymentDayForPeriod,
    previousServicePeriodStart,
    servicePeriodDates,
    servicePeriodEnd,
} from '../domain/servicio/period';
import {
    empleadoElegibleServicio,
    empleadoParticipaEnDia,
    repartir,
    type RepartoEmpleadoResultado,
} from '../domain/servicio/reparto';
import {
    areaLabel,
    employeeDisplayName,
    formatDateLabel,
    formatDateTimeLabel,
    formatMoney,
} from '../utils/personal';
import {
    paymentMethodLabel,
    periodStatusLabel,
    serviceAreaLabel,
} from '../utils/service';
import { round2 } from '../utils/currency';
import ServiceConfigModal from '../components/service/ServiceConfigModal';
import ServicePaymentModal from '../components/service/ServicePaymentModal';
import ServiceBoletasPrintView, {
    type BoletaItem,
} from '../components/service/ServiceBoletasPrintView';
import MyServiceView from '../components/service/MyServiceView';

const { Title, Text } = Typography;

interface AttendanceCell {
    counts: boolean;
    support_pct: number | null;
    /** Día fuera del rango hire_date..end_date: se muestra "—" y no cuenta. */
    outside?: boolean;
}

type AttendanceMap = Record<string, AttendanceCell>;

const DEFAULT_ATTENDANCE_CELL: AttendanceCell = { counts: true, support_pct: null };

const attendanceKey = (employeeId: string, day: string): string =>
    `${employeeId}|${day}`;

const buildAttendanceState = (
    employees: Employee[],
    days: string[],
    rows: ServiceAttendance[]
): AttendanceMap => {
    const saved = new Map(
        rows.map(row => [attendanceKey(row.employee_id, row.day), row])
    );
    const next: AttendanceMap = {};
    for (const employee of employees) {
        for (const day of days) {
            const key = attendanceKey(employee.id, day);
            const row = saved.get(key);
            const participates = empleadoParticipaEnDia(
                day,
                employee.hire_date,
                employee.end_date
            );
            if (!participates) {
                // Fila guardada fuera de hire_date..end_date se ignora.
                next[key] = { ...DEFAULT_ATTENDANCE_CELL, outside: true };
                continue;
            }
            next[key] = row
                ? { counts: row.counts, support_pct: row.support_pct }
                : { ...DEFAULT_ATTENDANCE_CELL };
        }
    }
    return next;
};

const areaColor = (area: RepartoEmpleadoResultado['area_key']): string => {
    if (area === 'salon') return 'blue';
    if (area === 'cocina') return 'orange';
    if (area === 'apoyo') return 'purple';
    return 'default';
};

const ServiceBoard: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();
    const screens = Grid.useBreakpoint();
    const isMobile = !screens.md;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const canManage = can('service.manage');
    const canApprove = can('service.approve');
    const canPay = can('service.pay');
    const canConfigure = can('settings.manage');

    const [startDay, setStartDay] = useState<string>(() => currentServicePeriodStart());
    const [config, setConfig] = useState<ServiceConfig>({
        client_id: '',
        salon_pct: 0.8,
        cocina_pct: 0.2,
    });
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [daily, setDaily] = useState<ServiceChargeDaily[]>([]);
    const [attendance, setAttendance] = useState<AttendanceMap>({});
    const [sgKeys, setSgKeys] = useState<Set<string>>(new Set());
    const [period, setPeriod] = useState<ServicePeriod | null>(null);
    const [payouts, setPayouts] = useState<ServicePayout[]>([]);
    const [loading, setLoading] = useState(true);
    const [dirty, setDirty] = useState(false);
    useUnsavedChanges(dirty);
    const { guardLeave, leaveHolder } = useLeaveGuard();
    const [savingAttendance, setSavingAttendance] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [approving, setApproving] = useState(false);
    const [paying, setPaying] = useState(false);
    const [signingId, setSigningId] = useState<string | null>(null);
    const [configOpen, setConfigOpen] = useState(false);
    const [paymentOpen, setPaymentOpen] = useState(false);

    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);
    const dirtyRef = useRef(false);

    useEffect(() => {
        dirtyRef.current = dirty;
    }, [dirty]);

    const loadBoard = useCallback(async (options?: { silent?: boolean; preserveDirty?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const start = startDay;
            const end = servicePeriodEnd(start);
            const dayList = servicePeriodDates(start);
            const [cfg, allEmployees, dailyRows, attendanceRows, periodRow, sgRows] = await Promise.all([
                getServiceConfig(clientId),
                getEmployees(clientId),
                getServiceDaily(clientId, start, end),
                getServiceAttendance(clientId, start, end),
                getServicePeriod(clientId, start, end),
                getSgScheduleDays(clientId, start, end).catch(() => []),
            ]);

            let payoutRows: ServicePayout[] = [];
            if (periodRow) {
                payoutRows = await getServicePayouts(clientId, periodRow.id);
            }
            if (requestId !== requestRef.current) return;

            setConfig(cfg);
            setEmployees(allEmployees);
            setDaily(dailyRows);
            setPeriod(periodRow);
            setPayouts(payoutRows);
            setSgKeys(new Set(sgRows.map(row => attendanceKey(row.employee_id, row.day))));

            const payoutEmployeeIds = new Set(payoutRows.map(row => row.employee_id));
            const eligible = allEmployees.filter(
                employee => payoutEmployeeIds.has(employee.id)
                    || (
                        employee.receives_service_charge
                        && empleadoElegibleServicio(employee, start, end)
                    )
            );
            if (!(options?.preserveDirty && dirtyRef.current)) {
                setAttendance(buildAttendanceState(eligible, dayList, attendanceRows));
                setDirty(false);
            }
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('service.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, startDay, t]);

    useEffect(() => {
        void loadBoard();
    }, [loadBoard]);

    const days = useMemo(() => servicePeriodDates(startDay), [startDay]);
    const endDay = useMemo(() => servicePeriodEnd(startDay), [startDay]);
    const periodLabel = formatServicePeriodRange(startDay, locale);

    const employeeById = useMemo(() => {
        const map = new Map<string, Employee>();
        employees.forEach(employee => map.set(employee.id, employee));
        return map;
    }, [employees]);

    const roster = useMemo(() => {
        const payoutEmployeeIds = new Set(payouts.map(payout => payout.employee_id));
        return employees.filter(
            employee => payoutEmployeeIds.has(employee.id)
                || (
                    employee.receives_service_charge
                    && empleadoElegibleServicio(employee, startDay, endDay)
                )
        );
    }, [employees, payouts, startDay, endDay]);

    const dailyByDay = useMemo(() => {
        const map: Record<string, ServiceChargeDaily> = {};
        daily.forEach(row => {
            map[row.day] = row;
        });
        return map;
    }, [daily]);

    const lastSync = useMemo(() => {
        let latest: string | null = null;
        daily.forEach(row => {
            if (row.synced_at && (!latest || row.synced_at > latest)) {
                latest = row.synced_at;
            }
        });
        return latest;
    }, [daily]);

    const periodStatus = period?.status ?? 'draft';
    const periodLocked = periodStatus === 'approved' || periodStatus === 'paid';

    // SG en el horario publicado pero marcado en la asistencia: solo se avisa
    // (nunca se cambia solo; "Desmarcar" deja el cambio listo para guardar).
    const sgWarnings = useMemo(() => {
        if (!canManage || periodLocked) return [];
        const out: { employeeId: string; name: string; day: string }[] = [];
        for (const employee of roster) {
            for (const day of days) {
                const key = attendanceKey(employee.id, day);
                if (!sgKeys.has(key)) continue;
                const cell = attendance[key] ?? DEFAULT_ATTENDANCE_CELL;
                if (cell.outside || !cell.counts) continue;
                out.push({ employeeId: employee.id, name: employeeDisplayName(employee), day });
            }
        }
        return out;
    }, [canManage, periodLocked, roster, days, sgKeys, attendance]);

    const reparto = useMemo(() => {
        const diasInput = days.map(day => ({
            day,
            amount: dailyByDay[day]?.amount ?? 0,
        }));
        const asistenciaInput = roster.flatMap(employee =>
            days.map(day => {
                const cell = attendance[attendanceKey(employee.id, day)] ?? DEFAULT_ATTENDANCE_CELL;
                return {
                    employee_id: employee.id,
                    day,
                    name: employeeDisplayName(employee),
                    area: employee.area,
                    receives_service_charge: employee.receives_service_charge,
                    participates: cell.outside !== true,
                    counts: cell.counts,
                    support_pct: cell.support_pct,
                };
            })
        );
        const computed = repartir(diasInput, asistenciaInput, {
            salon_pct: config.salon_pct,
            cocina_pct: config.cocina_pct,
        });
        if (!periodLocked) return computed;

        // Periodos aprobados/pagados muestran los montos guardados en boletas;
        // no se recalculan con cambios posteriores de configuración o fechas.
        const payoutByEmployee = new Map(
            payouts.map(payout => [payout.employee_id, payout.amount])
        );
        const empleados = computed.empleados.map(employee => ({
            ...employee,
            total: round2(payoutByEmployee.get(employee.employee_id) ?? 0),
        }));
        const repartido = round2(
            empleados.reduce((sum, employee) => sum + employee.total, 0)
        );
        return {
            ...computed,
            empleados,
            repartido,
            diferencia: round2(computed.total - repartido),
            sin_asignar: round2(Math.max(0, computed.total - repartido)),
        };
    }, [days, dailyByDay, roster, attendance, config, periodLocked, payouts]);

    const positivePayouts = useMemo(
        () => reparto.empleados
            .filter(employee => employee.total > 0)
            .map(employee => ({
                employee_id: employee.employee_id,
                amount: employee.total,
            })),
        [reparto]
    );

    const payoutTotal = useMemo(
        () => round2(payouts.reduce((sum, payout) => sum + payout.amount, 0)),
        [payouts]
    );

    const boletas = useMemo<BoletaItem[]>(
        () => payouts
            .map(payout => {
                const employee = employeeById.get(payout.employee_id);
                return {
                    employee_id: payout.employee_id,
                    employeeName: employee ? employeeDisplayName(employee) : payout.employee_id,
                    area: employee?.area ?? null,
                    amount: payout.amount,
                    method: payout.method ?? null,
                    paidAt: payout.paid_at ?? null,
                    signed: payout.signed,
                };
            })
            .sort((a, b) => a.employeeName.localeCompare(b.employeeName)),
        [payouts, employeeById]
    );

    const attendanceEditable = canManage && !periodLocked;
    const balanced = Math.abs(reparto.diferencia) < 0.005;
    const controlOk = balanced && reparto.total > 0;

    // El reparto se aprueba cuando el periodo ya terminó y todos sus días llegaron de Invu.
    const periodEnded = days[days.length - 1] < todayInCostaRica();
    const missingDays = days.filter(day => !dailyByDay[day]);

    const approveDisabled = periodLocked
        || !periodEnded
        || missingDays.length > 0
        || dirty
        || !balanced
        || reparto.total <= 0
        || positivePayouts.length === 0;

    const approveReason = !periodEnded
        ? t('service.approve.notEnded')
        : missingDays.length > 0
        ? formatTranslation(t('service.approve.missingDays'), { days: missingDays.map(day => formatServicePeriodDay(day, locale)).join(', ') })
        : dirty
        ? t('service.approve.dirty')
        : reparto.total <= 0
            ? t('service.approve.noData')
            : !balanced
                ? t('service.approve.notBalanced')
                : null;

    const updateAttendance = (
        employeeId: string,
        day: string,
        patch: Partial<AttendanceCell>
    ) => {
        if (!attendanceEditable) return;
        const key = attendanceKey(employeeId, day);
        if (attendance[key]?.outside) return;
        setAttendance(prev => {
            const current = prev[key] ?? DEFAULT_ATTENDANCE_CELL;
            return { ...prev, [key]: { ...current, ...patch } };
        });
        setDirty(true);
    };

    const handleSaveAttendance = async () => {
        if (!clientId || !attendanceEditable || savingAttendance || roster.length === 0) return;
        const rows: ServiceAttendanceInput[] = roster.flatMap(employee =>
            days.flatMap(day => {
                const cell = attendance[attendanceKey(employee.id, day)] ?? DEFAULT_ATTENDANCE_CELL;
                if (cell.outside) return [];
                return [{
                    client_id: clientId,
                    day,
                    employee_id: employee.id,
                    counts: cell.counts,
                    support_pct: cell.support_pct,
                    note: null,
                }];
            })
        );
        setSavingAttendance(true);
        try {
            const saved = await saveServiceAttendance(rows);
            setAttendance(buildAttendanceState(roster, days, saved));
            setDirty(false);
            message.success(t('service.attendance.saved'));
        } catch (error) {
            console.error(error);
            message.error(t('service.attendance.saveFail'));
        } finally {
            setSavingAttendance(false);
        }
    };

    const handleApprove = async () => {
        if (!clientId || approving || approveDisabled || !canApprove) return;
        setApproving(true);
        try {
            await approveServicePeriod(clientId, startDay, endDay, positivePayouts);
            message.success(t('service.approved'));
            await loadBoard({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('service.approveFail')}${detail}`);
        } finally {
            setApproving(false);
        }
    };

    const handleSign = async (payout: ServicePayout, signed: boolean) => {
        if (!canPay || periodStatus === 'draft' || signingId) return;
        setSigningId(payout.id);
        try {
            const updated = await setServicePayoutSigned(payout.id, signed);
            setPayouts(prev => prev.map(item => (item.id === updated.id ? updated : item)));
            message.success(t('service.payouts.signSaved'));
        } catch (error) {
            console.error(error);
            message.error(t('service.payouts.signFail'));
        } finally {
            setSigningId(null);
        }
    };

    const handleRegisterPayment = async (method: ServicePaymentMethod) => {
        if (!period || period.status !== 'approved' || !canPay || paying) return;
        setPaying(true);
        try {
            await registerServicePeriodPayment(period.id, method);
            message.success(t('service.pay.saved'));
            setPaymentOpen(false);
            await loadBoard({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('service.pay.fail')}${detail}`);
        } finally {
            setPaying(false);
        }
    };

    const handleSync = async () => {
        if (!clientId || !canManage || syncing) return;
        setSyncing(true);
        try {
            const result = await syncInvuService(clientId, 10);
            const count = result.results && result.results.length > 0
                ? result.results.reduce((sum, item) => sum + item.synced_days, 0)
                : result.days_requested ?? 10;
            message.success(t('service.syncSuccess').replace('{count}', String(count)));
            await loadBoard({ silent: true, preserveDirty: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? error.message : '';
            message.error({
                content: detail
                    ? t('service.syncFailDetail').replace('{message}', detail)
                    : t('service.syncFail'),
                duration: 6,
            });
        } finally {
            setSyncing(false);
        }
    };

    const attendanceColumns: ColumnsType<Employee> = [
        {
            title: t('service.attendance.employee'),
            key: 'employee',
            width: 180,
            fixed: 'left',
            render: (_, employee) => (
                <div>
                    <Text strong>{employeeDisplayName(employee)}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {employee.area ? areaLabel(employee.area, t) : '—'}
                        </Text>
                    </div>
                </div>
            ),
        },
        ...days.map<ColumnsType<Employee>[number]>(day => ({
            title: (
                <div style={{ textAlign: 'center' }}>
                    {formatServicePeriodDay(day, locale)}
                </div>
            ),
            key: day,
            width: 114,
            align: 'center' as const,
            render: (_, employee) => {
                const cell = attendance[attendanceKey(employee.id, day)] ?? DEFAULT_ATTENDANCE_CELL;
                const name = employeeDisplayName(employee);
                const dayLabel = formatServicePeriodDay(day, locale);
                if (cell.outside) {
                    return (
                        <span style={{ color: '#9CA3AF' }} aria-label={`${dayLabel} ${name}`}>
                            —
                        </span>
                    );
                }
                return (
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                            flexWrap: 'wrap',
                        }}
                    >
                        <Checkbox
                            checked={cell.counts}
                            disabled={!attendanceEditable}
                            onChange={event => updateAttendance(employee.id, day, {
                                counts: event.target.checked,
                            })}
                            aria-label={`${t('service.attendance.counts')} ${name} ${dayLabel}`}
                        />
                        <InputNumber
                            size="small"
                            min={0}
                            max={100}
                            step={1}
                            precision={2}
                            value={cell.support_pct}
                            disabled={!attendanceEditable}
                            onChange={value => updateAttendance(employee.id, day, {
                                support_pct: value == null ? null : Number(value),
                            })}
                            style={{ width: 64 }}
                            placeholder="—"
                            aria-label={`${t('service.attendance.support')} ${name} ${dayLabel}`}
                        />
                        {!cell.counts && (
                            <Tag color="red" style={{ marginInlineEnd: 0, fontSize: 12, lineHeight: '16px', paddingInline: 4 }}>
                                {t('service.attendance.noPay')}
                            </Tag>
                        )}
                    </div>
                );
            },
        })),
    ];

    const repartoColumns: ColumnsType<RepartoEmpleadoResultado> = [
        {
            title: t('service.reparto.employee'),
            key: 'employee',
            width: 150,
            fixed: 'left',
            render: (_, employee) => (
                <div>
                    <Text strong>{employee.name || employee.employee_id}</Text>
                    <div style={{ marginTop: 2 }}>
                        <Tag color={areaColor(employee.area_key)} style={{ marginInlineEnd: 4 }}>
                            {serviceAreaLabel(employee.area_key, t)}
                        </Tag>
                        {employee.dias_sin_goce > 0 && (
                            <Tag color="orange">
                                {t('service.reparto.noPayTag').replace(
                                    '{count}',
                                    String(employee.dias_sin_goce)
                                )}
                            </Tag>
                        )}
                    </div>
                </div>
            ),
        },
        ...days.map<ColumnsType<RepartoEmpleadoResultado>[number]>(day => ({
            title: (
                <div style={{ textAlign: 'right' }}>
                    {formatServicePeriodDay(day, locale)}
                </div>
            ),
            key: day,
            width: 108,
            align: 'right' as const,
            render: (_, employee) => {
                if (attendance[attendanceKey(employee.employee_id, day)]?.outside) {
                    return <span style={{ color: '#9CA3AF' }}>—</span>;
                }
                const value = employee.dias[day] ?? 0;
                return (
                    <span
                        style={{
                            fontVariantNumeric: 'tabular-nums',
                            color: value === 0 ? '#9CA3AF' : undefined,
                        }}
                    >
                        {formatMoney(value, currency, language)}
                    </span>
                );
            },
        })),
        {
            title: t('service.reparto.total'),
            key: 'total',
            width: 130,
            align: 'right',
            fixed: 'right',
            render: (_, employee) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(employee.total, currency, language)}
                </Text>
            ),
        },
    ];

    const payoutColumns: ColumnsType<ServicePayout> = [
        {
            title: t('service.payouts.employee'),
            key: 'employee',
            width: 200,
            render: (_, payout) => {
                const employee = employeeById.get(payout.employee_id);
                return (
                    <Text strong>
                        {employee ? employeeDisplayName(employee) : payout.employee_id}
                    </Text>
                );
            },
        },
        {
            title: t('service.payouts.amount'),
            dataIndex: 'amount',
            key: 'amount',
            width: 130,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('service.payouts.method'),
            key: 'method',
            width: 150,
            render: (_, payout) => paymentMethodLabel(payout.method, t),
        },
        {
            title: t('service.payouts.paidAt'),
            key: 'paidAt',
            width: 170,
            render: (_, payout) => (
                payout.paid_at ? formatDateTimeLabel(payout.paid_at, language) : '—'
            ),
        },
        {
            title: t('service.payouts.signature'),
            key: 'signature',
            width: 160,
            render: (_, payout) => {
                const employee = employeeById.get(payout.employee_id);
                const name = employee ? employeeDisplayName(employee) : payout.employee_id;
                return (
                    <Checkbox
                        checked={payout.signed}
                        disabled={!canPay || periodStatus === 'draft' || signingId === payout.id}
                        onChange={event => void handleSign(payout, event.target.checked)}
                        aria-label={`${t('service.payouts.sign')} ${name}`}
                    >
                        {payout.signed
                            ? t('service.boleta.signed')
                            : t('service.payouts.pending')}
                    </Checkbox>
                );
            },
        },
    ];

    return (
        <div data-testid="service-board">
            {leaveHolder}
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
                        {t('service.title')}
                    </Title>
                    <Text type="secondary">{t('service.subtitle')}</Text>
                </div>
                <Space wrap>
                    <span data-testid="service-refresh">
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => void loadBoard({ preserveDirty: true })}
                            loading={loading}
                        >
                            {t('service.refresh')}
                        </Button>
                    </span>
                    {canConfigure && (
                        <span data-testid="service-config">
                            <Button
                                icon={<SettingOutlined />}
                                onClick={() => setConfigOpen(true)}
                            >
                                {t('service.config')}
                            </Button>
                        </span>
                    )}
                    {canManage && (
                        <span data-testid="service-sync">
                            <Button
                                type="primary"
                                icon={<SyncOutlined />}
                                loading={syncing}
                                onClick={() => void handleSync()}
                            >
                                {syncing ? t('service.syncing') : t('service.sync')}
                            </Button>
                        </span>
                    )}
                </Space>
            </div>

            <Card
                variant="borderless"
                style={{
                    borderRadius: 16,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                    marginBottom: 16,
                }}
                styles={{ body: { padding: isMobile ? 12 : 16 } }}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                    }}
                >
                    <Space wrap>
                        <Button
                            icon={<LeftOutlined />}
                            onClick={() => guardLeave(() => setStartDay(previousServicePeriodStart(startDay)))}
                            aria-label={t('service.prevPeriod')}
                        >
                            {isMobile ? '' : t('service.prevPeriod')}
                        </Button>
                        <div style={{ textAlign: 'center', minWidth: 170 }}>
                            <Text strong style={{ display: 'block' }} data-testid="service-period-range">
                                {periodLabel}
                            </Text>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {t('service.periodHint')} · {t('service.paymentDate')}:{' '}
                                {formatDateLabel(paymentDayForPeriod(startDay), language)}
                            </Text>
                        </div>
                        <Button
                            icon={<RightOutlined />}
                            onClick={() => guardLeave(() => setStartDay(nextServicePeriodStart(startDay)))}
                            aria-label={t('service.nextPeriod')}
                        >
                            {isMobile ? '' : t('service.nextPeriod')}
                        </Button>
                        <Button onClick={() => guardLeave(() => setStartDay(currentServicePeriodStart()))}>
                            {t('service.thisPeriod')}
                        </Button>
                    </Space>
                    <Space wrap>
                        <span data-testid="service-period-status">
                            <Tag
                                color={
                                    periodStatus === 'paid'
                                        ? 'green'
                                        : periodStatus === 'approved'
                                            ? 'blue'
                                            : 'default'
                                }
                            >
                                {periodStatusLabel(periodStatus, t)}
                            </Tag>
                        </span>
                        {dirty && <Tag color="orange">{t('service.dirty')}</Tag>}
                    </Space>
                </div>
                {periodLocked && (
                    <Alert
                        type="info"
                        showIcon
                        message={t('service.lockedHint')}
                        style={{ marginTop: 12 }}
                    />
                )}
            </Card>

            {loading ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    loading
                />
            ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
                            marginBottom: 12,
                        }}
                    >
                        <div>
                            <Title level={4} style={{ margin: 0 }}>
                                {t('service.daily.title')}
                            </Title>
                            {lastSync && (
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {t('service.daily.lastSync')}:{' '}
                                    {formatDateTimeLabel(lastSync, language)}
                                </Text>
                            )}
                        </div>
                    </div>
                    {daily.length === 0 ? (
                        <div data-testid="service-daily-empty">
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={t('service.daily.empty')}
                            />
                        </div>
                    ) : (
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                                gap: 10,
                            }}
                        >
                            {days.map(day => {
                                const row = dailyByDay[day];
                                const dayResult = reparto.dias.find(item => item.day === day);
                                return (
                                    <div
                                        key={day}
                                        data-testid={`service-day-${day}`}
                                        style={{
                                            border: '1px solid #F3F4F6',
                                            backgroundColor: row ? '#F9FAFB' : '#FFFFFF',
                                            borderRadius: 12,
                                            padding: 12,
                                        }}
                                    >
                                        <Text
                                            type="secondary"
                                            style={{ display: 'block', fontSize: 13 }}
                                        >
                                            {formatServicePeriodDay(day, locale)}
                                        </Text>
                                        <div
                                            data-testid={`service-day-amount-${day}`}
                                            style={{
                                                fontSize: 18,
                                                fontWeight: 700,
                                                marginTop: 4,
                                                fontVariantNumeric: 'tabular-nums',
                                            }}
                                        >
                                            {row
                                                ? formatMoney(row.amount, currency, language)
                                                : t('service.daily.noData')}
                                        </div>
                                        {row ? (
                                            <Text
                                                type="secondary"
                                                style={{ display: 'block', fontSize: 12, marginTop: 2 }}
                                            >
                                                {t('service.daily.orders')}: {row.raw_count}
                                            </Text>
                                        ) : null}
                                        {dayResult && dayResult.sin_asignar > 0 && (
                                            <Tag color="red" style={{ marginTop: 6, marginInlineEnd: 0 }}>
                                                {t('service.control.unassigned')}:{' '}
                                                {formatMoney(dayResult.sin_asignar, currency, language)}
                                            </Tag>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>

                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    styles={{ body: { padding: isMobile ? 12 : 16 } }}
                >
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 12,
                            flexWrap: 'wrap',
                            marginBottom: 8,
                        }}
                    >
                        <div style={{ flex: 1, minWidth: 220 }}>
                            <Title level={4} style={{ margin: 0 }}>
                                {t('service.attendance.title')}
                            </Title>
                            <Text type="secondary">{t('service.attendance.hint')}</Text>
                        </div>
                        <Space wrap>
                            {periodLocked ? (
                                <Tag>{t('service.attendance.locked')}</Tag>
                            ) : !canManage ? (
                                <Tag>{t('service.attendance.readOnly')}</Tag>
                            ) : null}
                            {canManage && (
                                <span data-testid="service-attendance-save">
                                    <Button
                                        type="primary"
                                        icon={<SaveOutlined />}
                                        loading={savingAttendance}
                                        disabled={!attendanceEditable || roster.length === 0}
                                        onClick={() => void handleSaveAttendance()}
                                    >
                                        {t('service.attendance.save')}
                                    </Button>
                                </span>
                            )}
                        </Space>
                    </div>
                    {sgWarnings.length > 0 && (
                        <Space direction="vertical" size={8} style={{ width: '100%', marginBottom: 12 }}>
                            {sgWarnings.map(warning => (
                                <Alert
                                    key={attendanceKey(warning.employeeId, warning.day)}
                                    type="warning"
                                    showIcon
                                    message={formatTranslation(t('service.sgWarning'), {
                                        name: warning.name,
                                        day: formatServicePeriodDay(warning.day, locale),
                                    })}
                                    action={
                                        <Button
                                            size="small"
                                            style={{ minHeight: 36 }}
                                            onClick={() => updateAttendance(warning.employeeId, warning.day, { counts: false })}
                                        >
                                            {t('service.sgUnmark')}
                                        </Button>
                                    }
                                />
                            ))}
                        </Space>
                    )}
                    {roster.length === 0 ? (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={t('service.attendance.empty')}
                        />
                    ) : (
                        <div data-testid="service-attendance">
                            <Table<Employee>
                                rowKey="id"
                                size="small"
                                bordered
                                loading={loading}
                                columns={attendanceColumns}
                                dataSource={roster}
                                pagination={false}
                                scroll={{ x: 180 + 7 * 114 }}
                                locale={{ emptyText: t('service.attendance.empty') }}
                            />
                        </div>
                    )}
                </Card>

                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    styles={{ body: { padding: isMobile ? 12 : 16 } }}
                >
                    <Title level={4} style={{ marginTop: 0, marginBottom: 12 }}>
                        {t('service.reparto.title')}
                    </Title>
                    <div data-testid="service-reparto">
                        <Table<RepartoEmpleadoResultado>
                            rowKey="employee_id"
                            size="small"
                            bordered
                            loading={loading}
                            columns={repartoColumns}
                            dataSource={reparto.empleados}
                            pagination={false}
                            scroll={{ x: 1036 }}
                            locale={{
                                emptyText: (
                                    <div style={{ padding: 24 }}>
                                        <Empty
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                            description={t('service.reparto.empty')}
                                        />
                                    </div>
                                ),
                            }}
                        />
                    </div>
                </Card>

                <div data-testid="service-control">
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
                                marginBottom: 12,
                            }}
                        >
                            <Title level={4} style={{ margin: 0 }}>
                                {t('service.control.title')}
                            </Title>
                            <Tag
                                color={controlOk ? 'green' : balanced ? 'default' : 'red'}
                                data-testid="service-control-tag"
                            >
                                {controlOk
                                    ? t('service.control.ok')
                                    : balanced
                                        ? t('service.daily.noData')
                                        : t('service.control.mismatch')}
                            </Tag>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 12,
                                flexWrap: 'wrap',
                            }}
                        >
                            <div style={{ flex: 1, minWidth: 140 }}>
                                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                    {t('service.control.total')}
                                </Text>
                                <span
                                    data-testid="service-control-total"
                                    style={{
                                        fontSize: 20,
                                        fontWeight: 700,
                                        fontVariantNumeric: 'tabular-nums',
                                    }}
                                >
                                    {formatMoney(reparto.total, currency, language)}
                                </span>
                            </div>
                            <Text style={{ fontSize: 20, color: '#9CA3AF' }}>−</Text>
                            <div style={{ flex: 1, minWidth: 140 }}>
                                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                    {t('service.control.distributed')}
                                </Text>
                                <span
                                    data-testid="service-control-distributed"
                                    style={{
                                        fontSize: 20,
                                        fontWeight: 700,
                                        fontVariantNumeric: 'tabular-nums',
                                    }}
                                >
                                    {formatMoney(reparto.repartido, currency, language)}
                                </span>
                            </div>
                            <Text style={{ fontSize: 20, color: '#9CA3AF' }}>=</Text>
                            <div style={{ flex: 1, minWidth: 140 }}>
                                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                    {t('service.control.difference')}
                                </Text>
                                <span
                                    data-testid="service-control-diff"
                                    data-diff={reparto.diferencia.toFixed(2)}
                                    style={{
                                        fontSize: 22,
                                        fontWeight: 700,
                                        fontVariantNumeric: 'tabular-nums',
                                        color: balanced ? '#16A34A' : '#DC2626',
                                    }}
                                >
                                    {formatMoney(reparto.diferencia, currency, language)}
                                </span>
                            </div>
                        </div>
                        {!balanced && (
                            <div style={{ marginTop: 8 }}>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {t('service.control.mismatchHint')}{' '}
                                    {t('service.control.unassigned')}:{' '}
                                    {formatMoney(reparto.sin_asignar, currency, language)}
                                </Text>
                            </div>
                        )}
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 12,
                                flexWrap: 'wrap',
                                marginTop: 16,
                                paddingTop: 12,
                                borderTop: '1px solid #F3F4F6',
                            }}
                        >
                            <div>
                                {approveReason && (
                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                        {approveReason}
                                    </Text>
                                )}
                                {!canApprove && (
                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                        {t('service.approveOnlyOwner')}
                                    </Text>
                                )}
                            </div>
                            {canApprove && (
                                <span data-testid="service-approve">
                                    {approveDisabled ? (
                                        <Button type="primary" icon={<CheckCircleOutlined />} disabled>
                                            {t('service.approve')}
                                        </Button>
                                    ) : (
                                        <Popconfirm
                                            title={
                                                <div>
                                                    <div>{t('service.approve.confirmTitle')}</div>
                                                    <div style={{ fontWeight: 400, fontSize: 13, marginTop: 4 }}>
                                                        {t('service.approve.confirmDesc')
                                                            .replace(
                                                                '{total}',
                                                                formatMoney(reparto.total, currency, language)
                                                            )
                                                            .replace(
                                                                '{count}',
                                                                String(positivePayouts.length)
                                                            )}
                                                    </div>
                                                </div>
                                            }
                                            okText={t('service.approve.confirm')}
                                            cancelText={t('personal.cancel')}
                                            onConfirm={() => void handleApprove()}
                                        >
                                            <Button
                                                type="primary"
                                                icon={<CheckCircleOutlined />}
                                                loading={approving}
                                            >
                                                {t('service.approve')}
                                            </Button>
                                        </Popconfirm>
                                    )}
                                </span>
                            )}
                        </div>
                    </Card>
                </div>

                <div data-testid="service-payouts">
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
                                marginBottom: 12,
                            }}
                        >
                            <Title level={4} style={{ margin: 0 }}>
                                {t('service.payouts.title')}
                            </Title>
                            <Space wrap>
                                <span data-testid="service-print">
                                    <Button
                                        icon={<PrinterOutlined />}
                                        disabled={!period || boletas.length === 0}
                                        onClick={() => window.print()}
                                    >
                                        {t('service.boletas.print')}
                                    </Button>
                                </span>
                                {period && period.status === 'approved' && canPay && (
                                    <span data-testid="service-pay">
                                        <Button type="primary" onClick={() => setPaymentOpen(true)}>
                                            {t('service.pay')}
                                        </Button>
                                    </span>
                                )}
                            </Space>
                        </div>
                        {payouts.length === 0 ? (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    <div>
                                        <Text strong style={{ display: 'block' }}>
                                            {t('service.payouts.empty')}
                                        </Text>
                                        <Text type="secondary">{t('service.payouts.hintDraft')}</Text>
                                    </div>
                                }
                            />
                        ) : (
                            <Table<ServicePayout>
                                rowKey="id"
                                size="small"
                                loading={loading}
                                columns={payoutColumns}
                                dataSource={payouts}
                                pagination={false}
                                scroll={{ x: 850 }}
                            />
                        )}
                    </Card>
                </div>
            </div>
            )}

            {configOpen && (
                <ServiceConfigModal
                    open
                    clientId={clientId}
                    config={config}
                    onCancel={() => setConfigOpen(false)}
                    onSaved={saved => {
                        setConfig(saved);
                        setConfigOpen(false);
                    }}
                />
            )}

            {paymentOpen && (
                <ServicePaymentModal
                    open
                    periodLabel={periodLabel}
                    total={payoutTotal > 0 ? payoutTotal : reparto.total}
                    loading={paying}
                    onCancel={() => setPaymentOpen(false)}
                    onConfirm={method => void handleRegisterPayment(method)}
                />
            )}

            {createPortal(
                <div id="print-area">
                    {period && boletas.length > 0 && (
                        <ServiceBoletasPrintView
                            clientName={activeClient?.name || ''}
                            currency={currency}
                            periodStart={period.start_day}
                            periodStatus={period.status}
                            paidAt={period.paid_at}
                            boletas={boletas}
                        />
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

const Service: React.FC = () => {
    const { can } = useCan();
    return can('service.viewAll') ? <ServiceBoard /> : <MyServiceView />;
};

export default Service;
