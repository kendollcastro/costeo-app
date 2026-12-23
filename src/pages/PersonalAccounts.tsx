import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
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
import { getEmployees } from '../services/personal';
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
import { syncInvuService } from '../services/service';
import { employeeDisplayName, formatDateLabel, formatMoney } from '../utils/personal';
import {
    accountStatusColor,
    accountStatusLabel,
    advanceStatusColor,
    advanceStatusLabel,
    formatTranslation,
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                        {t('accounts.description')}
                    </Text>
                    <Input
                        value={descripcion}
                        onChange={event => setDescripcion(event.target.value)}
                        aria-label={t('accounts.description')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                        {t('accounts.description')}
                    </Text>
                    <Input
                        value={descripcion}
                        onChange={event => setDescripcion(event.target.value)}
                        aria-label={t('accounts.description')}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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

const PersonalAccounts: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const canManage = can('personalAccounts.manage');

    const [accounts, setAccounts] = useState<PersonalAccount[]>([]);
    const [advances, setAdvances] = useState<Advance[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'accounts' | 'advances'>('accounts');
    const [statusFilter, setStatusFilter] = useState<PersonalAccountStatus | 'all'>('all');
    const [employeeFilter, setEmployeeFilter] = useState<string>('all');
    const [syncing, setSyncing] = useState(false);
    const [saving, setSaving] = useState(false);

    const [accountModalOpen, setAccountModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<PersonalAccount | null>(null);
    const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
    const [editingAdvance, setEditingAdvance] = useState<Advance | null>(null);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!options?.silent) setLoading(true);
        try {
            const [employeeRows, accountRows, advanceRows] = await Promise.all([
                getEmployees(clientId),
                getPersonalAccounts(clientId),
                getAdvances(clientId),
            ]);
            setEmployees(employeeRows);
            setAccounts(accountRows);
            setAdvances(advanceRows);
        } catch (error) {
            console.error(error);
            message.error(t('accounts.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        void load();
    }, [load]);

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

    const handleSync = async (): Promise<void> => {
        if (!clientId || syncing || !canManage) return;
        setSyncing(true);
        try {
            const result = await syncInvuService(clientId, 30);
            const imported = (result.results ?? []).reduce(
                (sum, row) => sum + (row.personal_accounts?.imported ?? 0),
                0
            );
            message.success(formatTranslation(t('accounts.syncSuccess'), { count: imported }));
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
            width: 130,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('accounts.col.employee'),
            key: 'employee',
            width: 200,
            render: (_, row) => employeeName(row.employee_id),
        },
        {
            title: t('accounts.col.description'),
            dataIndex: 'descripcion',
            key: 'descripcion',
        },
        {
            title: t('accounts.col.amount'),
            dataIndex: 'monto',
            key: 'monto',
            width: 130,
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
            width: 130,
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
            width: 130,
            render: (_, row) => {
                const locked = accountLocked(row);
                return (
                    <Space size={4}>
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            disabled={locked}
                            onClick={() => openEditAccount(row)}
                            aria-label={`${t('accounts.edit')} ${employeeName(row.employee_id)}`}
                        />
                        <Popconfirm
                            title={t('accounts.deleteConfirm')}
                            onConfirm={() => void handleDeleteAccount(row.id)}
                            okText={t('payroll.config.delete')}
                            cancelText={t('payroll.cancel')}
                            disabled={locked}
                        >
                            <Button
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                                disabled={locked}
                                aria-label={`${t('accounts.deleteConfirm')} ${employeeName(row.employee_id)}`}
                            />
                        </Popconfirm>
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
            width: 130,
            render: (value: string) => formatDateLabel(value, language),
        },
        {
            title: t('accounts.col.employee'),
            key: 'employee',
            width: 200,
            render: (_, row) => employeeName(row.employee_id),
        },
        {
            title: t('accounts.col.description'),
            dataIndex: 'descripcion',
            key: 'descripcion',
        },
        {
            title: t('accounts.col.amount'),
            dataIndex: 'monto',
            key: 'monto',
            width: 130,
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
            width: 130,
            render: (status: 'pendiente' | 'rebajado') => (
                <Tag color={advanceStatusColor(status)}>{advanceStatusLabel(status, t)}</Tag>
            ),
        },
    ];

    if (canManage) {
        advanceColumns.push({
            title: t('accounts.col.actions'),
            key: 'actions',
            width: 130,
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
                        onClick={() => void load()}
                        loading={loading}
                    >
                        {t('payslips.refresh')}
                    </Button>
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

            <Card
                variant="borderless"
                style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
            >
                <Space wrap size={[12, 12]} style={{ marginBottom: 12 }}>
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                            <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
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
                                    scroll={{ x: 850 }}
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
                                    scroll={{ x: 750 }}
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
        </div>
    );
};

export default PersonalAccounts;
