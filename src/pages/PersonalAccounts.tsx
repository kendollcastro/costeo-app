import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import {
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
    ReloadOutlined,
    SyncOutlined,
    WalletOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type {
    Advance,
    Employee,
    PersonalAccount,
    PersonalAccountStatus,
} from '../types';
import {
    getEmployees,
    isInvuCustomerDuplicateError,
    updateEmployee,
} from '../services/personal';
import {
    createAdvance,
    createPersonalAccount,
    deleteAdvance,
    deletePersonalAccount,
    getAdvances,
    getPersonalAccounts,
    updateAdvance,
    updatePersonalAccount,
    type AdvanceInput,
    type PersonalAccountInput,
} from '../services/payroll';
import {
    syncInvuService,
    type InvuCreditNoteReview,
    type InvuUnmatchedCustomer,
} from '../services/service';
import { employeeDisplayName, formatDateLabel, formatMoney } from '../utils/personal';
import {
    accountStatusColor,
    accountStatusLabel,
    advanceStatusColor,
    advanceStatusLabel,
    formatTranslation,
    personalAccountCanBeDeleted,
} from '../utils/planilla';

const { Title, Text } = Typography;

const ACCOUNT_STATUSES: readonly PersonalAccountStatus[] = [
    'pendiente',
    'rebajado',
    'pagado',
    'gerencia',
];

const todayISO = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

interface AccountModalProps {
    open: boolean;
    account: PersonalAccount | null;
    employees: Employee[];
    saving: boolean;
    onCancel: () => void;
    onSubmit: (input: PersonalAccountInput) => void;
}

const AccountModal: React.FC<AccountModalProps> = ({
    open,
    account,
    employees,
    saving,
    onCancel,
    onSubmit,
}) => {
    const { t } = useLanguage();
    const [employeeId, setEmployeeId] = useState(() => account?.employee_id ?? '');
    const [fecha, setFecha] = useState(() => account?.fecha ?? todayISO());
    const [descripcion, setDescripcion] = useState(() => account?.descripcion ?? '');
    const [monto, setMonto] = useState<number>(() => account?.monto ?? 0);
    const [estado, setEstado] = useState<PersonalAccountStatus>(() => account?.estado ?? 'pendiente');

    const valid = Boolean(employeeId && fecha && descripcion.trim() && Number(monto) > 0);

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={account ? t('accounts.edit') : t('accounts.new')}
            onCancel={onCancel}
            onOk={() => onSubmit({
                employee_id: employeeId,
                fecha,
                descripcion: descripcion.trim(),
                monto: Number(monto) || 0,
                estado,
            })}
            okText={t('accounts.save')}
            cancelText={t('payroll.cancel')}
            confirmLoading={saving}
            okButtonProps={{ disabled: !valid }}
            destroyOnHidden
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.employee')}
                    </Text>
                    <Select<string>
                        value={employeeId || undefined}
                        onChange={setEmployeeId}
                        style={{ width: '100%' }}
                        placeholder={t('accounts.filter.employee')}
                        options={employees.map(employee => ({
                            value: employee.id,
                            label: employeeDisplayName(employee),
                        }))}
                        aria-label={t('accounts.employee')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.date')}
                    </Text>
                    <Input
                        type="date"
                        value={fecha}
                        onChange={event => setFecha(event.target.value)}
                        aria-label={t('accounts.date')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.description')}
                    </Text>
                    <Input
                        value={descripcion}
                        onChange={event => setDescripcion(event.target.value)}
                        aria-label={t('accounts.description')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.amount')}
                    </Text>
                    <InputNumber
                        min={1}
                        step={1000}
                        value={monto}
                        onChange={value => setMonto(Number(value ?? 0))}
                        style={{ width: '100%' }}
                        aria-label={t('accounts.amount')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.estado')}
                    </Text>
                    <Select<PersonalAccountStatus>
                        value={estado}
                        onChange={setEstado}
                        style={{ width: '100%' }}
                        options={ACCOUNT_STATUSES.map(status => ({
                            value: status,
                            label: accountStatusLabel(status, t),
                        }))}
                        aria-label={t('accounts.estado')}
                    />
                </div>
            </Space>
        </Modal>
    );
};

interface AdvanceModalProps {
    open: boolean;
    advance: Advance | null;
    employees: Employee[];
    saving: boolean;
    onCancel: () => void;
    onSubmit: (input: AdvanceInput) => void;
}

const AdvanceModal: React.FC<AdvanceModalProps> = ({
    open,
    advance,
    employees,
    saving,
    onCancel,
    onSubmit,
}) => {
    const { t } = useLanguage();
    const [employeeId, setEmployeeId] = useState(() => advance?.employee_id ?? '');
    const [fecha, setFecha] = useState(() => advance?.fecha ?? todayISO());
    const [descripcion, setDescripcion] = useState(() => advance?.descripcion ?? '');
    const [monto, setMonto] = useState<number>(() => advance?.monto ?? 0);

    const valid = Boolean(employeeId && fecha && descripcion.trim() && Number(monto) > 0);

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={advance ? t('advances.edit') : t('advances.new')}
            onCancel={onCancel}
            onOk={() => onSubmit({
                employee_id: employeeId,
                fecha,
                descripcion: descripcion.trim(),
                monto: Number(monto) || 0,
            })}
            okText={t('accounts.save')}
            cancelText={t('payroll.cancel')}
            confirmLoading={saving}
            okButtonProps={{ disabled: !valid }}
            destroyOnHidden
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.employee')}
                    </Text>
                    <Select<string>
                        value={employeeId || undefined}
                        onChange={setEmployeeId}
                        style={{ width: '100%' }}
                        placeholder={t('accounts.filter.employee')}
                        options={employees.map(employee => ({
                            value: employee.id,
                            label: employeeDisplayName(employee),
                        }))}
                        aria-label={t('accounts.employee')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.date')}
                    </Text>
                    <Input
                        type="date"
                        value={fecha}
                        onChange={event => setFecha(event.target.value)}
                        aria-label={t('accounts.date')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.description')}
                    </Text>
                    <Input
                        value={descripcion}
                        onChange={event => setDescripcion(event.target.value)}
                        aria-label={t('accounts.description')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('accounts.amount')}
                    </Text>
                    <InputNumber
                        min={1}
                        step={1000}
                        value={monto}
                        onChange={value => setMonto(Number(value ?? 0))}
                        style={{ width: '100%' }}
                        aria-label={t('accounts.amount')}
                    />
                </div>
            </Space>
        </Modal>
    );
};

const accountLocked = (account: PersonalAccount): boolean =>
    Boolean(account.payroll_line_id)
    || account.estado === 'rebajado'
    || account.estado === 'pagado';

const advanceLocked = (advance: Advance): boolean =>
    Boolean(advance.payroll_line_id) || advance.estado === 'rebajado';

interface PendingInvuAssignment {
    customerId: string;
    customerName: string;
    employeeId: string;
    employeeName: string;
}

const PersonalAccounts: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can, role } = useCan();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const canManage = can('personalAccounts.manage');
    const canAssignInvu = role === 'consultant' || role === 'owner' || role === 'manager';

    const [accounts, setAccounts] = useState<PersonalAccount[]>([]);
    const [advances, setAdvances] = useState<Advance[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'accounts' | 'advances'>('accounts');
    const [statusFilter, setStatusFilter] = useState<PersonalAccountStatus | 'all'>('all');
    const [employeeFilter, setEmployeeFilter] = useState<string>('all');
    const [syncing, setSyncing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [syncDays, setSyncDays] = useState<10 | 31>(10);
    const [lastSyncDays, setLastSyncDays] = useState<number>(10);
    const [unmatched, setUnmatched] = useState<InvuUnmatchedCustomer[]>([]);
    const [needsReview, setNeedsReview] = useState<InvuCreditNoteReview[]>([]);
    const [assigningCustomer, setAssigningCustomer] = useState<string | null>(null);
    const [pendingAssignment, setPendingAssignment] = useState<PendingInvuAssignment | null>(null);

    const [accountModalOpen, setAccountModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<PersonalAccount | null>(null);
    const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
    const [editingAdvance, setEditingAdvance] = useState<Advance | null>(null);
    const requestRef = useRef(0);
    const loadedOnceRef = useRef(false);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        const requestId = ++requestRef.current;
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!loadedOnceRef.current && !options?.silent) setLoading(true);
        try {
            const [employeeRows, accountRows, advanceRows] = await Promise.all([
                getEmployees(clientId),
                getPersonalAccounts(clientId),
                getAdvances(clientId),
            ]);
            if (requestId !== requestRef.current) return;
            setEmployees(employeeRows);
            setAccounts(accountRows);
            setAdvances(advanceRows);
            loadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== requestRef.current) return;
            console.error(error);
            message.error(t('accounts.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(() => {
        setUnmatched([]);
        setNeedsReview([]);
    }, [clientId]);

    const employeesById = useMemo(() => {
        const map: Record<string, Employee> = {};
        employees.forEach(employee => {
            map[employee.id] = employee;
        });
        return map;
    }, [employees]);

    const employeeName = useCallback((employeeId: string): string => {
        const employee = employeesById[employeeId];
        return employee ? employeeDisplayName(employee) : employeeId;
    }, [employeesById]);

    const filteredAccounts = useMemo(
        () => accounts.filter(account =>
            (statusFilter === 'all' || account.estado === statusFilter)
            && (employeeFilter === 'all' || account.employee_id === employeeFilter)
        ),
        [accounts, statusFilter, employeeFilter]
    );

    const filteredAdvances = useMemo(
        () => advances.filter(advance =>
            employeeFilter === 'all' || advance.employee_id === employeeFilter
        ),
        [advances, employeeFilter]
    );

    const handleSaveAccount = async (input: PersonalAccountInput): Promise<void> => {
        if (!clientId || saving || !canManage) return;
        setSaving(true);
        try {
            if (editingAccount) {
                await updatePersonalAccount(editingAccount.id, input);
            } else {
                await createPersonalAccount(clientId, input);
            }
            message.success(t('accounts.saved'));
            setAccountModalOpen(false);
            setEditingAccount(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('accounts.saveFail')}${detail}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteAccount = async (id: string): Promise<void> => {
        if (!canManage) return;
        const account = accounts.find(item => item.id === id);
        if (!account) return;
        if (!personalAccountCanBeDeleted(account)) {
            message.error(t('accounts.invuDeleteBlocked'));
            return;
        }
        try {
            await deletePersonalAccount(id);
            message.success(t('accounts.deleted'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('accounts.deleteFail')}${detail}`);
        }
    };

    const handleSaveAdvance = async (input: AdvanceInput): Promise<void> => {
        if (!clientId || saving || !canManage) return;
        setSaving(true);
        try {
            if (editingAdvance) {
                await updateAdvance(editingAdvance.id, input);
            } else {
                await createAdvance(clientId, input);
            }
            message.success(t('advances.saved'));
            setAdvanceModalOpen(false);
            setEditingAdvance(null);
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('advances.saveFail')}${detail}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteAdvance = async (id: string): Promise<void> => {
        if (!canManage) return;
        try {
            await deleteAdvance(id);
            message.success(t('advances.deleted'));
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
            message.error(`${t('advances.deleteFail')}${detail}`);
        }
    };

    const runSync = async (daysToUse: number, options?: { quietSuccess?: boolean }): Promise<void> => {
        if (!clientId) return;
        setSyncing(true);
        try {
            const result = await syncInvuService(clientId, daysToUse);
            let imported = 0;
            const nextUnmatched: InvuUnmatchedCustomer[] = [];
            const nextNeedsReview: InvuCreditNoteReview[] = [];
            for (const row of result.results ?? []) {
                const accounts = row.personal_accounts;
                if (!accounts) continue;
                imported += accounts.imported ?? 0;
                nextUnmatched.push(...(accounts.unmatched ?? []));
                nextNeedsReview.push(...(accounts.needs_review ?? []));
            }
            setUnmatched(nextUnmatched);
            setNeedsReview(nextNeedsReview);
            setLastSyncDays(daysToUse);
            if (!options?.quietSuccess) {
                message.success(formatTranslation(t('accounts.syncSuccess'), { count: imported }));
            }
            await load({ silent: true });
        } catch (error) {
            console.error(error);
            const detail = error instanceof Error && error.message
                ? error.message
                : t('accounts.syncFail');
            message.error(formatTranslation(t('accounts.syncFailDetail'), { message: detail }));
        } finally {
            setSyncing(false);
        }
    };

    const handleSync = async (): Promise<void> => {
        if (!clientId || syncing || !canManage) return;
        await runSync(syncDays);
    };

    const handleAssignCustomer = async (customerId: string, employeeId: string): Promise<void> => {
        if (!clientId || !canAssignInvu || assigningCustomer) return;
        setAssigningCustomer(customerId);
        try {
            await updateEmployee(employeeId, { invu_customer_id: customerId });
            message.success(t('accounts.unmatched.assigned'));
            await load({ silent: true });
            // Misma cantidad de días con la que se mostraron los pendientes.
            await runSync(lastSyncDays, { quietSuccess: true });
        } catch (error) {
            console.error(error);
            if (isInvuCustomerDuplicateError(error)) {
                message.error(t('personal.invuCustomerDuplicate'));
            } else {
                const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
                message.error(`${t('accounts.unmatched.assignFail')}${detail}`);
            }
        } finally {
            setAssigningCustomer(null);
        }
    };

    const openNewAccount = (): void => {
        setEditingAccount(null);
        setAccountModalOpen(true);
    };

    const openEditAccount = (account: PersonalAccount): void => {
        setEditingAccount(account);
        setAccountModalOpen(true);
    };

    const openNewAdvance = (): void => {
        setEditingAdvance(null);
        setAdvanceModalOpen(true);
    };

    const openEditAdvance = (advance: Advance): void => {
        setEditingAdvance(advance);
        setAdvanceModalOpen(true);
    };

    const accountColumns: ColumnsType<PersonalAccount> = [
        {
            title: t('accounts.col.date'),
            dataIndex: 'fecha',
            key: 'fecha',
            width: 112,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('accounts.col.employee'),
            key: 'employee',
            width: 116,
            render: (_, row) => employeeName(row.employee_id),
        },
        {
            title: t('accounts.col.description'),
            dataIndex: 'descripcion',
            key: 'descripcion',
            width: 170,
        },
        {
            title: t('accounts.col.amount'),
            dataIndex: 'monto',
            key: 'monto',
            width: 122,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('accounts.col.status'),
            dataIndex: 'estado',
            key: 'estado',
            width: 112,
            render: (status: PersonalAccountStatus) => (
                <Tag color={accountStatusColor(status)}>{accountStatusLabel(status, t)}</Tag>
            ),
        },
        {
            title: t('accounts.col.source'),
            dataIndex: 'source',
            key: 'source',
            width: 100,
            render: (source: 'manual' | 'invu') => (
                <Tag color={source === 'invu' ? 'cyan' : 'default'}>
                    {t(source === 'invu' ? 'accounts.source.invu' : 'accounts.source.manual')}
                </Tag>
            ),
        },
    ];

    if (canManage) {
        accountColumns.push({
            title: t('accounts.col.actions'),
            key: 'actions',
            fixed: 'right',
            width: 104,
            render: (_, row) => {
                const locked = accountLocked(row);
                const canDelete = personalAccountCanBeDeleted(row);
                const deleteControl = (
                    <Popconfirm
                        title={t('accounts.deleteConfirm')}
                        onConfirm={() => void handleDeleteAccount(row.id)}
                        okText={t('payroll.config.delete')}
                        cancelText={t('payroll.cancel')}
                        disabled={locked || !canDelete}
                    >
                        <Button
                            size="small"
                            danger
                            icon={<DeleteOutlined />}
                            disabled={locked || !canDelete}
                            aria-label={`${t('accounts.deleteConfirm')} ${employeeName(row.employee_id)}`}
                        />
                    </Popconfirm>
                );
                return (
                    <Space size={4}>
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            disabled={locked}
                            onClick={() => openEditAccount(row)}
                            aria-label={`${t('accounts.edit')} ${employeeName(row.employee_id)}`}
                        />
                        {canDelete ? (
                            deleteControl
                        ) : (
                            <Tooltip title={t('accounts.invuDeleteBlocked')}>
                                <span>{deleteControl}</span>
                            </Tooltip>
                        )}
                    </Space>
                );
            },
        });
    }

    const advanceColumns: ColumnsType<Advance> = [
        {
            title: t('accounts.col.date'),
            dataIndex: 'fecha',
            key: 'fecha',
            width: 112,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('accounts.col.employee'),
            key: 'employee',
            width: 116,
            render: (_, row) => employeeName(row.employee_id),
        },
        {
            title: t('accounts.col.description'),
            dataIndex: 'descripcion',
            key: 'descripcion',
            width: 170,
        },
        {
            title: t('accounts.col.amount'),
            dataIndex: 'monto',
            key: 'monto',
            width: 122,
            align: 'right',
            render: (value: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(value, currency, language)}
                </Text>
            ),
        },
        {
            title: t('accounts.col.status'),
            dataIndex: 'estado',
            key: 'estado',
            width: 112,
            render: (status: 'pendiente' | 'rebajado') => (
                <Tag color={advanceStatusColor(status)}>{advanceStatusLabel(status, t)}</Tag>
            ),
        },
    ];

    if (canManage) {
        advanceColumns.push({
            title: t('accounts.col.actions'),
            key: 'actions',
            fixed: 'right',
            width: 104,
            render: (_, row) => {
                const locked = advanceLocked(row);
                return (
                    <Space size={4}>
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            disabled={locked}
                            onClick={() => openEditAdvance(row)}
                            aria-label={`${t('advances.edit')} ${employeeName(row.employee_id)}`}
                        />
                        <Popconfirm
                            title={t('advances.deleteConfirm')}
                            onConfirm={() => void handleDeleteAdvance(row.id)}
                            okText={t('payroll.config.delete')}
                            cancelText={t('payroll.cancel')}
                            disabled={locked}
                        >
                            <Button
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                                disabled={locked}
                                aria-label={`${t('advances.deleteConfirm')} ${employeeName(row.employee_id)}`}
                            />
                        </Popconfirm>
                    </Space>
                );
            },
        });
    }

    const unmatchedColumns: ColumnsType<InvuUnmatchedCustomer> = [
        {
            title: t('accounts.unmatched.customer'),
            key: 'customer',
            render: (_, row) => {
                if (!row.customer_id) {
                    return (
                        <div>
                            <Tag color="orange">{t('accounts.unmatched.noCustomer')}</Tag>
                            {row.num_cita && (
                                <div>
                                    <Text>{t('accounts.unmatched.order')}: {row.num_cita}</Text>
                                </div>
                            )}
                            <Text type="secondary">{t('accounts.unmatched.noCustomerHint')}</Text>
                        </div>
                    );
                }
                return (
                    <div>
                        <Text strong>{row.customer_name || row.customer_id}</Text>
                        <div>
                            <Text type="secondary">
                                {t('accounts.unmatched.customerId')}: {row.customer_id}
                            </Text>
                        </div>
                    </div>
                );
            },
        },
        {
            title: t('accounts.unmatched.count'),
            dataIndex: 'count',
            key: 'count',
            width: 90,
            align: 'right',
        },
        {
            title: t('accounts.unmatched.amount'),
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
            title: t('accounts.unmatched.assign'),
            key: 'assign',
            width: 240,
            render: (_, row) => {
                const customerId = row.customer_id;
                if (!customerId) return '—';
                if (!canAssignInvu) {
                    return <Text type="secondary">{t('accounts.unmatched.assignRestricted')}</Text>;
                }
                const options = employees
                    .filter(employee =>
                        !employee.invu_customer_id || employee.invu_customer_id === customerId
                    )
                    .map(employee => ({
                        value: employee.id,
                        label: employeeDisplayName(employee),
                    }));
                return (
                    <Select<string>
                        value={undefined}
                        showSearch
                        optionFilterProp="label"
                        placeholder={t('accounts.unmatched.assign')}
                        style={{ width: '100%' }}
                        loading={assigningCustomer === customerId}
                        disabled={Boolean(assigningCustomer) || syncing || Boolean(pendingAssignment)}
                        onChange={employeeId => {
                            const employee = employeesById[employeeId];
                            setPendingAssignment({
                                customerId,
                                customerName: row.customer_name || customerId,
                                employeeId,
                                employeeName: employee ? employeeDisplayName(employee) : employeeId,
                            });
                        }}
                        options={options}
                        aria-label={`${t('accounts.unmatched.assign')} ${row.customer_name || customerId}`}
                    />
                );
            },
        },
    ];

    const needsReviewColumns: ColumnsType<InvuCreditNoteReview> = [
        {
            title: t('accounts.needsReview.order'),
            key: 'order',
            render: (_, row) => {
                const original = row.original_num_cita || row.num_cita || row.raw_num_cita || '—';
                return (
                    <div>
                        <Text strong>{original}</Text>
                        {row.raw_num_cita && row.raw_num_cita !== original && (
                            <div>
                                <Text type="secondary">{row.raw_num_cita}</Text>
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            title: t('accounts.needsReview.customer'),
            key: 'customer',
            render: (_, row) => {
                if (!row.customer_id) {
                    return <Tag color="orange">{t('accounts.unmatched.noCustomer')}</Tag>;
                }
                return (
                    <div>
                        <Text>{row.customer_name || row.customer_id}</Text>
                        <div>
                            <Text type="secondary">
                                {t('accounts.unmatched.customerId')}: {row.customer_id}
                            </Text>
                        </div>
                    </div>
                );
            },
        },
        {
            title: t('accounts.needsReview.date'),
            dataIndex: 'fecha',
            key: 'fecha',
            width: 130,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('accounts.needsReview.amount'),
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
    ];

    const employeeFilterOptions = [
        { value: 'all', label: t('accounts.filter.allEmployees') },
        ...employees.map(employee => ({
            value: employee.id,
            label: employeeDisplayName(employee),
        })),
    ];

    return (
        <div data-testid="accounts-page">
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
                        <WalletOutlined style={{ marginRight: 8 }} />
                        {t('accounts.title')}
                    </Title>
                    <Text type="secondary">{t('accounts.subtitle')}</Text>
                </div>
                <Space wrap>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load({ silent: true })}
                        loading={loading}
                    >
                        {t('payslips.refresh')}
                    </Button>
                    {canManage && (
                        <Select<10 | 31>
                            value={syncDays}
                            onChange={value => setSyncDays(value)}
                            style={{ width: 150 }}
                            options={[
                                { value: 10, label: t('accounts.days10') },
                                { value: 31, label: t('accounts.days31') },
                            ]}
                            disabled={syncing || Boolean(assigningCustomer)}
                            aria-label={t('accounts.syncDays')}
                        />
                    )}
                    {canManage && (
                        <Button
                            icon={<SyncOutlined />}
                            loading={syncing}
                            onClick={() => void handleSync()}
                            data-testid="accounts-sync"
                        >
                            {syncing ? t('accounts.syncing') : t('accounts.sync')}
                        </Button>
                    )}
                    {canManage && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={activeTab === 'accounts' ? openNewAccount : openNewAdvance}
                            data-testid="accounts-new"
                        >
                            {activeTab === 'accounts' ? t('accounts.new') : t('advances.new')}
                        </Button>
                    )}
                </Space>
            </div>

            <Alert
                type="info"
                showIcon
                message={t('accounts.hint')}
                style={{ marginBottom: 16 }}
            />

            {canManage && accounts.some(account => !personalAccountCanBeDeleted(account)) && (
                <Alert
                    type="info"
                    showIcon
                    message={t('accounts.invuDeleteHint')}
                    style={{ marginBottom: 16 }}
                />
            )}

            {(unmatched.length > 0 || needsReview.length > 0) && (
                <Space direction="vertical" size={12} style={{ width: '100%', marginBottom: 16 }}>
                    {unmatched.length > 0 && (
                        <Card
                            size="small"
                            title={t('accounts.unmatched.title')}
                            style={{ borderRadius: 16 }}
                            data-testid="accounts-unmatched"
                        >
                            <Alert
                                type="warning"
                                showIcon
                                message={t('accounts.unmatched.hint')}
                                style={{ marginBottom: 12 }}
                            />
                            <Table<InvuUnmatchedCustomer>
                                rowKey={(row, index) =>
                                    row.customer_id ? `customer:${row.customer_id}` : `order:${row.num_cita ?? index}`
                                }
                                size="small"
                                columns={unmatchedColumns}
                                dataSource={unmatched}
                                pagination={false}
                                scroll={{ x: 760 }}
                            />
                        </Card>
                    )}
                    {needsReview.length > 0 && (
                        <Card
                            size="small"
                            title={t('accounts.needsReview.title')}
                            style={{ borderRadius: 16 }}
                            data-testid="accounts-needs-review"
                        >
                            <Alert
                                type="warning"
                                showIcon
                                message={t('accounts.needsReview.hint')}
                                style={{ marginBottom: 12 }}
                            />
                            <Table<InvuCreditNoteReview>
                                rowKey={(row, index) =>
                                    row.external_id ?? `${row.num_cita}-${row.fecha}-${index}`
                                }
                                size="small"
                                columns={needsReviewColumns}
                                dataSource={needsReview}
                                pagination={false}
                                scroll={{ x: 640 }}
                            />
                        </Card>
                    )}
                </Space>
            )}

            {loading ? (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                    loading
                />
            ) : (
            <Card
                variant="borderless"
                style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
            >
                <Space wrap size={[12, 12]} style={{ marginBottom: 12 }}>
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('accounts.filter.employee')}
                        </Text>
                        <Select<string>
                            value={employeeFilter}
                            onChange={setEmployeeFilter}
                            style={{ width: 220 }}
                            options={employeeFilterOptions}
                            aria-label={t('accounts.filter.employee')}
                        />
                    </div>
                    {activeTab === 'accounts' && (
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('accounts.filter.status')}
                            </Text>
                            <Select<PersonalAccountStatus | 'all'>
                                value={statusFilter}
                                onChange={setStatusFilter}
                                style={{ width: 180 }}
                                options={[
                                    { value: 'all', label: t('accounts.filter.allStatuses') },
                                    ...ACCOUNT_STATUSES.map(status => ({
                                        value: status,
                                        label: accountStatusLabel(status, t),
                                    })),
                                ]}
                                aria-label={t('accounts.filter.status')}
                            />
                        </div>
                    )}
                </Space>

                <Tabs
                    activeKey={activeTab}
                    onChange={key => setActiveTab(key as 'accounts' | 'advances')}
                    items={[
                        {
                            key: 'accounts',
                            label: t('accounts.tab.accounts'),
                            children: (
                                <Table<PersonalAccount>
                                    rowKey="id"
                                    size="small"
                                    loading={loading}
                                    columns={accountColumns}
                                    dataSource={filteredAccounts}
                                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                                    scroll={{ x: 830 }}
                                    locale={{
                                        emptyText: (
                                            <Empty
                                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                description={t('accounts.empty')}
                                            />
                                        ),
                                    }}
                                />
                            ),
                        },
                        {
                            key: 'advances',
                            label: t('accounts.tab.advances'),
                            children: (
                                <Table<Advance>
                                    rowKey="id"
                                    size="small"
                                    loading={loading}
                                    columns={advanceColumns}
                                    dataSource={filteredAdvances}
                                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                                    scroll={{ x: 736 }}
                                    locale={{
                                        emptyText: (
                                            <Empty
                                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                description={t('advances.empty')}
                                            />
                                        ),
                                    }}
                                />
                            ),
                        },
                    ]}
                />
            </Card>
            )}

            {accountModalOpen && (
                <AccountModal
                    key={editingAccount?.id ?? 'new-account'}
                    open
                    account={editingAccount}
                    employees={employees}
                    saving={saving}
                    onCancel={() => {
                        setAccountModalOpen(false);
                        setEditingAccount(null);
                    }}
                    onSubmit={input => void handleSaveAccount(input)}
                />
            )}

            {advanceModalOpen && (
                <AdvanceModal
                    key={editingAdvance?.id ?? 'new-advance'}
                    open
                    advance={editingAdvance}
                    employees={employees}
                    saving={saving}
                    onCancel={() => {
                        setAdvanceModalOpen(false);
                        setEditingAdvance(null);
                    }}
                    onSubmit={input => void handleSaveAdvance(input)}
                />
            )}

            <Modal
                maskClosable={false}
                open={Boolean(pendingAssignment)}
                title={t('accounts.unmatched.confirmTitle')}
                onCancel={() => {
                    if (!assigningCustomer) setPendingAssignment(null);
                }}
                onOk={() => {
                    if (!pendingAssignment || assigningCustomer) return;
                    const current = pendingAssignment;
                    setPendingAssignment(null);
                    void handleAssignCustomer(current.customerId, current.employeeId);
                }}
                okText={t('accounts.unmatched.assign')}
                cancelText={t('payroll.cancel')}
                confirmLoading={Boolean(assigningCustomer)}
                destroyOnHidden
            >
                {pendingAssignment && (
                    <Text>
                        {formatTranslation(t('accounts.unmatched.confirmBody'), {
                            customer: pendingAssignment.customerName,
                            employee: pendingAssignment.employeeName,
                        })}
                    </Text>
                )}
            </Modal>
        </div>
    );
};

export default PersonalAccounts;
