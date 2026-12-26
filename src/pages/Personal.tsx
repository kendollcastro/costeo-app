import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Descriptions,
    Empty,
    Grid,
    Input,
    Modal,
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
    EditOutlined,
    PlusOutlined,
    SearchOutlined,
    TeamOutlined,
    UploadOutlined,
    UserOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import type { Employee, EmployeeSalary } from '../types';
import {
    createEmployee,
    createSalary,
    deleteSalary,
    getEmployees,
    getSalaries,
    isInvuCustomerDuplicateError,
    setEmployeeUser,
    updateEmployee,
    updateSalary,
    type EmployeeInput,
    type SalaryInput,
} from '../services/personal';
import {
    listClientProfiles,
    type AssignUserProfile,
} from '../services/auth';
import { EMPLOYEE_AREAS } from '../domain/personal/constants';
import { resolveSalaryAt, sortSalariesByValidFrom } from '../domain/personal/salary';
import { toISODate } from '../domain/personal/week';
import {
    USER_ALREADY_LINKED_MESSAGE,
    canManageProfileLinks,
    getLinkableProfiles,
    isUserAlreadyLinkedError,
    profileOptionLabel,
    profileDisplayName,
} from '../domain/personal/profileLink';
import { formatTranslation } from '../utils/planilla';
import {
    areaLabel,
    employeeDisplayName,
    formatDateLabel,
    formatMoney,
    payTypeLabel,
} from '../utils/personal';
import EmployeeFormModal from '../components/personal/EmployeeFormModal';
import SalaryFormModal from '../components/personal/SalaryFormModal';
import EmployeeImportModal from '../components/personal/EmployeeImportModal';

const { Title, Text } = Typography;

const Personal: React.FC = () => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { t, language } = useLanguage();
    const { role, can } = useCan();
    const screens = Grid.useBreakpoint();
    const isMobile = !screens.sm;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const canEditPersonal = can('personal.edit');
    const canViewCompensation = can('compensation.view');
    const canEditCompensation = can('compensation.edit');
    const canManageLinks = canManageProfileLinks(role);

    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [areaFilter, setAreaFilter] = useState<string | undefined>();
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

    const [formOpen, setFormOpen] = useState(false);
    const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
    const [saving, setSaving] = useState(false);

    const [importOpen, setImportOpen] = useState(false);

    const [detailEmployee, setDetailEmployee] = useState<Employee | null>(null);
    const [salaries, setSalaries] = useState<EmployeeSalary[]>([]);
    const [salariesLoading, setSalariesLoading] = useState(false);
    const [salaryModalOpen, setSalaryModalOpen] = useState(false);
    const [editingSalary, setEditingSalary] = useState<EmployeeSalary | null>(null);
    const [savingSalary, setSavingSalary] = useState(false);

    const [profiles, setProfiles] = useState<AssignUserProfile[]>([]);
    const [profilesLoading, setProfilesLoading] = useState(false);
    const [profilesError, setProfilesError] = useState(false);
    const [selectedProfileId, setSelectedProfileId] = useState<string | undefined>();
    const [linkConfirmProfile, setLinkConfirmProfile] = useState<AssignUserProfile | null>(null);
    const [unlinkConfirmOpen, setUnlinkConfirmOpen] = useState(false);
    const [linkSaving, setLinkSaving] = useState(false);

    const loadEmployees = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const data = await getEmployees(clientId);
            setEmployees(data);
        } catch (error) {
            console.error(error);
            message.error(t('personal.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        loadEmployees();
    }, [loadEmployees]);

    const canSeeEmployeeSalaries = useCallback(
        (employee: Employee | null): boolean => {
            if (!employee) return false;
            if (canViewCompensation) return true;
            return Boolean(session?.user.id && employee.user_id === session.user.id);
        },
        [canViewCompensation, session?.user.id]
    );

    const loadSalaries = useCallback(async (employeeId: string) => {
        setSalariesLoading(true);
        try {
            const data = await getSalaries(employeeId);
            setSalaries(data);
        } catch (error) {
            console.error(error);
            message.error(t('personal.salary.loadFail'));
        } finally {
            setSalariesLoading(false);
        }
    }, [t]);

    const loadProfiles = useCallback(async (employee: Employee) => {
        setProfiles([]);
        setProfilesError(false);
        setSelectedProfileId(employee.user_id ?? undefined);
        if (!canManageLinks) return;
        setProfilesLoading(true);
        try {
            const data = await listClientProfiles(employee.client_id);
            setProfiles(data);
        } catch (error) {
            console.error(error);
            setProfilesError(true);
        } finally {
            setProfilesLoading(false);
        }
    }, [canManageLinks]);

    const openDetail = (employee: Employee) => {
        setDetailEmployee(employee);
        setSalaries([]);
        if (canSeeEmployeeSalaries(employee)) {
            loadSalaries(employee.id);
        }
        void loadProfiles(employee);
    };

    const closeDetail = () => {
        setDetailEmployee(null);
        setProfiles([]);
        setProfilesError(false);
        setSelectedProfileId(undefined);
        setLinkConfirmProfile(null);
        setUnlinkConfirmOpen(false);
    };

    const replaceEmployee = (updated: Employee) => {
        setEmployees(prev => prev.map(employee => (employee.id === updated.id ? updated : employee)));
        setDetailEmployee(prev => (prev && prev.id === updated.id ? updated : prev));
    };

    const handleLinkUser = async () => {
        if (!detailEmployee || !linkConfirmProfile) return;
        setLinkSaving(true);
        try {
            const updated = await setEmployeeUser(detailEmployee.id, linkConfirmProfile.id);
            replaceEmployee(updated);
            setSelectedProfileId(updated.user_id ?? undefined);
            setLinkConfirmProfile(null);
            message.success(t('profileLink.linkSuccess'));
        } catch (error) {
            console.error(error);
            message.error(
                isUserAlreadyLinkedError(error)
                    ? USER_ALREADY_LINKED_MESSAGE
                    : t('profileLink.linkFail')
            );
        } finally {
            setLinkSaving(false);
        }
    };

    const handleUnlinkUser = async () => {
        if (!detailEmployee) return;
        setLinkSaving(true);
        try {
            const updated = await setEmployeeUser(detailEmployee.id, null);
            replaceEmployee(updated);
            setSelectedProfileId(undefined);
            setUnlinkConfirmOpen(false);
            message.success(t('profileLink.unlinkSuccess'));
        } catch (error) {
            console.error(error);
            message.error(t('profileLink.unlinkFail'));
        } finally {
            setLinkSaving(false);
        }
    };

    const openCreate = () => {
        setEditingEmployee(null);
        setFormOpen(true);
    };

    const openEdit = (employee: Employee) => {
        setEditingEmployee(employee);
        setFormOpen(true);
    };

    const handleEmployeeSubmit = async (values: EmployeeInput) => {
        if (!clientId) return;
        setSaving(true);
        try {
            if (editingEmployee) {
                const updated = await updateEmployee(editingEmployee.id, values);
                setDetailEmployee(prev => (prev && prev.id === updated.id ? updated : prev));
            } else {
                await createEmployee(clientId, values);
            }
            message.success(t('personal.saved'));
            setFormOpen(false);
            setEditingEmployee(null);
            await loadEmployees();
        } catch (error) {
            console.error(error);
            message.error(
                isInvuCustomerDuplicateError(error)
                    ? t('personal.invuCustomerDuplicate')
                    : t('personal.saveFail')
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSalarySubmit = async (values: SalaryInput) => {
        if (!detailEmployee) return;
        setSavingSalary(true);
        try {
            if (editingSalary) {
                await updateSalary(editingSalary.id, values);
            } else {
                await createSalary(detailEmployee.id, values);
            }
            message.success(t('personal.salary.saved'));
            setSalaryModalOpen(false);
            setEditingSalary(null);
            await loadSalaries(detailEmployee.id);
        } catch (error) {
            console.error(error);
            message.error(t('personal.salary.saveFail'));
        } finally {
            setSavingSalary(false);
        }
    };

    const handleDeleteSalary = async (salary: EmployeeSalary) => {
        try {
            await deleteSalary(salary.id);
            message.success(t('personal.salary.deleted'));
            if (detailEmployee) await loadSalaries(detailEmployee.id);
        } catch (error) {
            console.error(error);
            message.error(t('personal.salary.saveFail'));
        }
    };

    const filteredEmployees = useMemo(() => {
        const term = search.trim().toLowerCase();
        return employees.filter(employee => {
            if (areaFilter && employee.area !== areaFilter) return false;
            if (statusFilter === 'active' && !employee.active) return false;
            if (statusFilter === 'inactive' && employee.active) return false;
            if (!term) return true;
            return [
                employee.full_name,
                employee.display_name,
                employee.position,
                employee.area,
                employee.clock_user_id,
                employee.invu_customer_id,
            ]
                .filter(Boolean)
                .some(value => String(value).toLowerCase().includes(term));
        });
    }, [employees, search, areaFilter, statusFilter]);

    const todayISO = toISODate(new Date());
    const currentSalary = resolveSalaryAt(salaries, todayISO);
    const sortedSalaries = useMemo(() => sortSalariesByValidFrom(salaries), [salaries]);

    const employeeColumns: ColumnsType<Employee> = [
        {
            title: t('personal.col.name'),
            key: 'name',
            render: (_, employee) => (
                <div>
                    <Text strong>{employeeDisplayName(employee)}</Text>
                    {employee.display_name && employee.full_name !== employee.display_name && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>{employee.full_name}</Text>
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: t('personal.col.position'),
            dataIndex: 'position',
            key: 'position',
            render: (value: string | null) => value || '—',
        },
        {
            title: t('personal.col.area'),
            dataIndex: 'area',
            key: 'area',
            render: (value: string | null) =>
                value ? <Tag color="blue">{areaLabel(value, t)}</Tag> : '—',
        },
        {
            title: t('personal.col.payType'),
            dataIndex: 'pay_type',
            key: 'pay_type',
            render: (value: Employee['pay_type']) => payTypeLabel(value, t),
        },
        {
            title: t('personal.col.clock'),
            dataIndex: 'clock_user_id',
            key: 'clock_user_id',
            render: (value: string | null) => value || '—',
        },
        {
            title: t('personal.col.status'),
            dataIndex: 'active',
            key: 'active',
            render: (active: boolean) => (
                <Tag color={active ? 'green' : 'default'}>
                    {active ? t('personal.active') : t('personal.inactive')}
                </Tag>
            ),
        },
        {
            title: t('personal.col.actions'),
            key: 'actions',
            fixed: 'right',
            width: 170,
            render: (_, employee) => (
                <Space size={4} wrap>
                    <Button size="small" icon={<UserOutlined />} onClick={() => openDetail(employee)}>
                        {t('personal.view')}
                    </Button>
                    {canEditPersonal && (
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => openEdit(employee)}
                        />
                    )}
                </Space>
            ),
        },
    ];

    const hasActiveFilters = Boolean(search.trim() || areaFilter || statusFilter !== 'all');

    const detailItems = detailEmployee
        ? [
            { key: 'full_name', label: t('personal.fullName'), children: detailEmployee.full_name },
            {
                key: 'display_name',
                label: t('personal.displayName'),
                children: detailEmployee.display_name || '—',
            },
            { key: 'position', label: t('personal.position'), children: detailEmployee.position || '—' },
            {
                key: 'area',
                label: t('personal.area'),
                children: detailEmployee.area ? areaLabel(detailEmployee.area, t) : '—',
            },
            {
                key: 'pay_type',
                label: t('personal.payType'),
                children: payTypeLabel(detailEmployee.pay_type, t),
            },
            {
                key: 'hire_date',
                label: t('personal.hireDate'),
                children: formatDateLabel(detailEmployee.hire_date, language),
            },
            {
                key: 'end_date',
                label: t('personal.endDate'),
                children: formatDateLabel(detailEmployee.end_date, language),
            },
            {
                key: 'end_reason',
                label: t('personal.endReason'),
                children: detailEmployee.end_reason || '—',
            },
            {
                key: 'receives10',
                label: t('personal.receives10'),
                children: detailEmployee.receives_service_charge
                    ? t('personal.active')
                    : t('personal.inactive'),
            },
            {
                key: 'meal',
                label: t('personal.mealDeduction'),
                children: detailEmployee.meal_deduction
                    ? t('personal.active')
                    : t('personal.inactive'),
            },
            {
                key: 'clock',
                label: t('personal.clockUserId'),
                children: detailEmployee.clock_user_id || '—',
            },
            {
                key: 'invu_customer',
                label: t('personal.invuCustomerId'),
                children: detailEmployee.invu_customer_id || '—',
            },
            {
                key: 'notes',
                label: t('personal.notes'),
                children: detailEmployee.notes || '—',
                span: 2,
            },
        ]
        : [];

    const salaryColumns: ColumnsType<EmployeeSalary> = [
        {
            title: t('personal.salary.validFrom'),
            dataIndex: 'valid_from',
            key: 'valid_from',
            render: (value: string, record) => (
                <Space size={6}>
                    <span>{formatDateLabel(value, language)}</span>
                    {record.id === currentSalary?.id && (
                        <Tag color="green">{t('personal.salary.current')}</Tag>
                    )}
                </Space>
            ),
        },
        {
            title: t('personal.salary.validTo'),
            dataIndex: 'valid_to',
            key: 'valid_to',
            render: (value: string | null) =>
                value ? formatDateLabel(value, language) : t('personal.salary.openEnded'),
        },
        {
            title: t('personal.salary.monthly'),
            dataIndex: 'monthly_salary',
            key: 'monthly_salary',
            render: (value: number) => formatMoney(value, currency, language),
        },
        {
            title: t('personal.salary.ccss'),
            dataIndex: 'ccss_reported_monthly',
            key: 'ccss_reported_monthly',
            render: (value: number) => formatMoney(value, currency, language),
        },
    ];

    if (canEditCompensation) {
        salaryColumns.push({
            title: t('personal.col.actions'),
            key: 'actions',
            width: 130,
            render: (_, salary) => (
                <Space size={4}>
                    <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => {
                            setEditingSalary(salary);
                            setSalaryModalOpen(true);
                        }}
                    />
                    <Popconfirm
                        title={t('personal.salary.deleteConfirm')}
                        okText={t('personal.salary.delete')}
                        cancelText={t('personal.cancel')}
                        onConfirm={() => handleDeleteSalary(salary)}
                    >
                        <Button size="small" danger>
                            {t('personal.salary.delete')}
                        </Button>
                    </Popconfirm>
                </Space>
            ),
        });
    }

    const canSeeDetailSalaries = canSeeEmployeeSalaries(detailEmployee);
    const linkedProfile = detailEmployee?.user_id
        ? profiles.find(profile => profile.id === detailEmployee.user_id) ?? null
        : null;
    const linkableProfiles = detailEmployee
        ? getLinkableProfiles(profiles, employees, detailEmployee.id)
        : [];
    const selectedProfile = linkableProfiles.find(profile => profile.id === selectedProfileId) ?? null;
    const hasLinkedUser = Boolean(detailEmployee?.user_id);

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
                        <TeamOutlined style={{ marginRight: 8 }} />
                        {t('personal.title')}
                    </Title>
                    <Text type="secondary">{t('personal.subtitle')}</Text>
                </div>
                {canEditPersonal && (
                    <Space wrap>
                        <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
                            {t('personal.import')}
                        </Button>
                        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                            {t('personal.new')}
                        </Button>
                    </Space>
                )}
            </div>

            <Card
                variant="borderless"
                style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
                styles={{ body: { padding: 16 } }}
            >
                <div
                    style={{
                        display: 'flex',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginBottom: 16,
                    }}
                >
                    <Input
                        allowClear
                        prefix={<SearchOutlined />}
                        placeholder={t('personal.search')}
                        value={search}
                        onChange={event => setSearch(event.target.value)}
                        style={{ maxWidth: 320, minWidth: 200, flex: 1 }}
                    />
                    <Select
                        allowClear
                        placeholder={t('personal.filter.allAreas')}
                        value={areaFilter}
                        onChange={setAreaFilter}
                        style={{ minWidth: 170 }}
                        options={EMPLOYEE_AREAS.map(area => ({
                            value: area,
                            label: areaLabel(area, t),
                        }))}
                    />
                    <Select
                        value={statusFilter}
                        onChange={setStatusFilter}
                        style={{ minWidth: 140 }}
                        options={[
                            { value: 'all', label: t('personal.filter.allStatuses') },
                            { value: 'active', label: t('personal.filter.active') },
                            { value: 'inactive', label: t('personal.filter.inactive') },
                        ]}
                    />
                </div>

                <Table<Employee>
                    rowKey="id"
                    columns={employeeColumns}
                    dataSource={filteredEmployees}
                    loading={loading}
                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                    scroll={{ x: 860 }}
                    locale={{
                        emptyText: (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    <div>
                                        <Text strong style={{ display: 'block' }}>
                                            {hasActiveFilters ? t('personal.noResults') : t('personal.empty')}
                                        </Text>
                                        <Text type="secondary">{t('personal.emptyHint')}</Text>
                                    </div>
                                }
                            >
                                {canEditPersonal && !hasActiveFilters && (
                                    <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                                        {t('personal.new')}
                                    </Button>
                                )}
                            </Empty>
                        ),
                    }}
                />
            </Card>

            <EmployeeFormModal
                open={formOpen}
                employee={editingEmployee}
                saving={saving}
                onCancel={() => {
                    setFormOpen(false);
                    setEditingEmployee(null);
                }}
                onSubmit={handleEmployeeSubmit}
            />

            <EmployeeImportModal
                open={importOpen}
                clientId={clientId}
                currency={currency}
                onCancel={() => setImportOpen(false)}
                onImported={loadEmployees}
            />

            <Modal
                maskClosable={false}
                open={Boolean(detailEmployee)}
                title={detailEmployee ? employeeDisplayName(detailEmployee) : t('personal.detail.title')}
                onCancel={closeDetail}
                width={860}
                footer={[
                    <Button key="close" onClick={closeDetail}>
                        {t('personal.cancel')}
                    </Button>,
                    canEditPersonal && detailEmployee ? (
                        <Button
                            key="edit"
                            type="primary"
                            icon={<EditOutlined />}
                            onClick={() => openEdit(detailEmployee)}
                        >
                            {t('personal.edit')}
                        </Button>
                    ) : null,
                ]}
                destroyOnHidden
            >
                {detailEmployee && (
                    <>
                        <Space wrap style={{ marginBottom: 12 }}>
                            <Tag color="blue">
                                {detailEmployee.area ? areaLabel(detailEmployee.area, t) : t('personal.area')}
                            </Tag>
                            <Tag>{payTypeLabel(detailEmployee.pay_type, t)}</Tag>
                            <Tag color={detailEmployee.active ? 'green' : 'default'}>
                                {detailEmployee.active ? t('personal.active') : t('personal.inactive')}
                            </Tag>
                        </Space>

                        <Descriptions
                            bordered
                            size="small"
                            column={isMobile ? 1 : 2}
                            items={detailItems}
                        />

                        <div style={{ marginTop: 20 }} data-testid="profile-link-section">
                            <Title level={5} style={{ margin: '0 0 8px' }}>
                                {t('personal.userSection')}
                            </Title>
                            {canManageLinks ? (
                                <>
                                    {profilesError && (
                                        <Alert
                                            type="error"
                                            showIcon
                                            message={t('profileLink.loadProfilesFail')}
                                            style={{ marginBottom: 12 }}
                                        />
                                    )}
                                    <Space wrap align="center" size={8}>
                                        <Text type="secondary">
                                            {hasLinkedUser
                                                ? (linkedProfile
                                                    ? profileOptionLabel(linkedProfile)
                                                    : t('personal.userLinked'))
                                                : t('personal.userNotLinked')}
                                        </Text>
                                        <Select<string>
                                            showSearch
                                            allowClear
                                            optionFilterProp="label"
                                            loading={profilesLoading}
                                            disabled={profilesLoading || linkSaving || profilesError}
                                            placeholder={t('profileLink.selectPlaceholder')}
                                            value={selectedProfileId}
                                            onChange={value => setSelectedProfileId(value)}
                                            style={{ minWidth: 280, maxWidth: '100%' }}
                                            options={linkableProfiles.map(profile => ({
                                                value: profile.id,
                                                label: profileOptionLabel(profile),
                                            }))}
                                        />
                                        <Button
                                            type="primary"
                                            disabled={!selectedProfile || linkSaving}
                                            loading={linkSaving}
                                            onClick={() => {
                                                if (selectedProfile) setLinkConfirmProfile(selectedProfile);
                                            }}
                                        >
                                            {hasLinkedUser ? t('profileLink.change') : t('profileLink.link')}
                                        </Button>
                                        {hasLinkedUser && (
                                            <Button
                                                danger
                                                disabled={linkSaving}
                                                onClick={() => setUnlinkConfirmOpen(true)}
                                            >
                                                {t('profileLink.unlink')}
                                            </Button>
                                        )}
                                    </Space>
                                </>
                            ) : (
                                <Text type="secondary">
                                    {hasLinkedUser
                                        ? t('personal.userLinked')
                                        : t('personal.userNotLinked')}
                                </Text>
                            )}
                        </div>

                        <div style={{ marginTop: 20 }}>
                            <div
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 12,
                                    marginBottom: 8,
                                    flexWrap: 'wrap',
                                }}
                            >
                                <Title level={5} style={{ margin: 0 }}>
                                    {t('personal.salary.title')}
                                </Title>
                                {canSeeDetailSalaries && canEditCompensation && (
                                    <Button
                                        size="small"
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={() => {
                                            setEditingSalary(null);
                                            setSalaryModalOpen(true);
                                        }}
                                    >
                                        {t('personal.salary.add')}
                                    </Button>
                                )}
                            </div>

                            {canSeeDetailSalaries ? (
                                <Table<EmployeeSalary>
                                    rowKey="id"
                                    size="small"
                                    columns={salaryColumns}
                                    dataSource={sortedSalaries}
                                    loading={salariesLoading}
                                    pagination={false}
                                    scroll={{ x: 620 }}
                                    locale={{ emptyText: t('personal.salary.empty') }}
                                />
                            ) : (
                                <Alert type="info" showIcon message={t('personal.salary.hidden')} />
                            )}
                        </div>
                    </>
                )}
            </Modal>

            <Modal
                maskClosable={false}
                open={Boolean(detailEmployee && linkConfirmProfile)}
                title={t('profileLink.linkTitle')}
                onCancel={() => setLinkConfirmProfile(null)}
                okText={t('profileLink.link')}
                cancelText={t('personal.cancel')}
                confirmLoading={linkSaving}
                onOk={() => void handleLinkUser()}
                destroyOnHidden
            >
                {detailEmployee && linkConfirmProfile && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <Text>
                            {formatTranslation(t('profileLink.linkConfirm'), {
                                employee: employeeDisplayName(detailEmployee),
                                profile: profileOptionLabel(linkConfirmProfile),
                            })}
                        </Text>
                        <Text type="secondary">{profileDisplayName(linkConfirmProfile)}</Text>
                    </div>
                )}
            </Modal>

            <Modal
                maskClosable={false}
                open={unlinkConfirmOpen}
                title={t('profileLink.unlinkTitle')}
                onCancel={() => setUnlinkConfirmOpen(false)}
                okText={t('profileLink.unlink')}
                okButtonProps={{ danger: true }}
                cancelText={t('personal.cancel')}
                confirmLoading={linkSaving}
                onOk={() => void handleUnlinkUser()}
                destroyOnHidden
            >
                {detailEmployee && (
                    <Text>
                        {formatTranslation(t('profileLink.unlinkConfirm'), {
                            employee: employeeDisplayName(detailEmployee),
                            profile: linkedProfile
                                ? profileOptionLabel(linkedProfile)
                                : t('personal.userLinked'),
                        })}
                    </Text>
                )}
            </Modal>

            <SalaryFormModal
                open={salaryModalOpen}
                salary={editingSalary}
                saving={savingSalary}
                onCancel={() => {
                    setSalaryModalOpen(false);
                    setEditingSalary(null);
                }}
                onSubmit={handleSalarySubmit}
            />
        </div>
    );
};

export default Personal;
