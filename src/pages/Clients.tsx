import React, { useState } from 'react';
import { Alert, Typography, Button, Card, Row, Col, Grid, Modal, Form, Input, Select, Space, Tag, message, Empty, Skeleton } from 'antd';
import { PlusOutlined, BankOutlined, GlobalOutlined, WarningOutlined, StockOutlined, ExperimentOutlined, RightOutlined, FileSearchOutlined, PrinterOutlined, UserAddOutlined, MailOutlined, ShopOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { getClientSummary } from '../services/clientAnalytics';
import { buildDiagnosticReport } from '../services/diagnostics';
import { clientsAreRemote } from '../services/clients';
import DiagnosticPrintView from '../components/diagnostics/DiagnosticPrintView';
import {
    formatClientMoney,
    isInvuClient,
    showsCostDiagnostics,
} from '../domain/clients/display';
import { formatTranslation } from '../utils/planilla';
import { assignUser, findProfileByEmail } from '../services/auth';
import {
    ASSIGNABLE_USER_ROLES,
    CONSULTANT_REASSIGN_ERROR,
    assignUserBlockedReason,
    assignmentRequiresClientConfirmation,
    warnsAllSalaries,
    type AssignableUserRole,
    type UserRole,
} from '../domain/auth/roles';
import type { TranslationKey } from '../i18n/translations';
import type { Client } from '../types';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;
const { Option } = Select;

const DiagnosticModal: React.FC<{ client: Client; onClose: () => void }> = ({ client, onClose }) => {
    const { t, language } = useLanguage();
    const report = buildDiagnosticReport(client.id, client.name);
    const showCostStats = showsCostDiagnostics(client);

    const renderPrint = () => createPortal(
        <div id="print-area">
            <DiagnosticPrintView report={report} currency={client.currency} />
        </div>,
        document.body
    );

    return (
        <>
            <Modal
                maskClosable={false}
                title={`${t('clients.diagnose')} — ${client.name}`}
                open
                onCancel={onClose}
                width={520}
                footer={[
                    <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={() => window.print()} style={{ borderRadius: 10, fontWeight: 600 }}>
                        {t('clients.print')}
                    </Button>
                ]}
            >
                <Row gutter={[12, 12]}>
                    {showCostStats && (
                        <Col span={12}>
                            <div style={{ background: '#F9FAFB', borderRadius: 10, padding: 12 }}>
                                <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', display: 'block' }}>{t('clients.foodCost')}</Text>
                                <Text strong style={{ fontSize: 20, color: report.avgFoodCost > 35 ? '#EF4444' : '#10B981' }}>{report.avgFoodCost}%</Text>
                            </div>
                        </Col>
                    )}
                    <Col span={12}>
                        <div style={{ background: '#F9FAFB', borderRadius: 10, padding: 12 }}>
                            <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', display: 'block' }}>{t('clients.avgMargin')}</Text>
                            <Text strong style={{ fontSize: 20, color: '#10B981' }}>{report.avgMargin}%</Text>
                        </div>
                    </Col>
                    {showCostStats && (
                        <>
                            <Col span={12}>
                                <div style={{ background: '#F9FAFB', borderRadius: 10, padding: 12 }}>
                                    <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', display: 'block' }}>{t('clients.lowStock')}</Text>
                                    <Text strong style={{ fontSize: 20, color: report.lowStockCount > 0 ? '#EF4444' : '#111827' }}>{report.lowStockCount}</Text>
                                </div>
                            </Col>
                            <Col span={12}>
                                <div style={{ background: '#F9FAFB', borderRadius: 10, padding: 12 }}>
                                    <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', display: 'block' }}>{t('clients.inventoryValue')}</Text>
                                    <Text strong style={{ fontSize: 20 }}>{formatClientMoney(client, report.inventoryValue, language)}</Text>
                                </div>
                            </Col>
                        </>
                    )}
                </Row>
                <Text type="secondary" style={{ display: 'block', marginTop: 16, fontSize: 13 }}>
                    {t('clients.diagnoseHint')}
                </Text>
            </Modal>
            {renderPrint()}
        </>
    );
};

const ClientCard: React.FC<{
    client: Client;
    onClick: () => void;
    onDiagnose: () => void;
    onOpenOperation: () => void;
}> = ({ client, onClick, onDiagnose, onOpenOperation }) => {
    const { t, language } = useLanguage();
    const summary = getClientSummary(client.id);
    const showCostStats = showsCostDiagnostics(client);
    const invu = isInvuClient(client);

    return (
        <Card
            hoverable
            variant="borderless"
            onClick={onClick}
            style={{
                borderRadius: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                cursor: 'pointer',
                height: '100%'
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'white',
                        fontSize: 18,
                        fontWeight: 700
                    }}>
                        {client.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                        <Title level={5} style={{ margin: 0, fontWeight: 700 }}>{client.name}</Title>
                        <Space size={6} style={{ fontSize: 13, color: '#6B7280' }}>
                            {client.location && <span><GlobalOutlined style={{ marginRight: 4 }} />{client.location}</span>}
                            <span>{client.currency.toUpperCase()}</span>
                        </Space>
                    </div>
                </div>
                <RightOutlined style={{ color: '#9CA3AF' }} />
            </div>

            {showCostStats && (
                <Row gutter={[8, 8]} style={{ marginBottom: 16 }}>
                    <Col span={12}>
                        <div style={{ background: '#F9FAFB', borderRadius: 10, padding: '10px 12px' }}>
                            <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', letterSpacing: '0.5px', display: 'block' }}>
                                {t('clients.foodCost')}
                            </Text>
                            <Text strong style={{ fontSize: 18, color: summary.avgFoodCost > 35 ? '#EF4444' : '#10B981' }}>
                                {summary.avgFoodCost || '—'}%
                            </Text>
                        </div>
                    </Col>
                    <Col span={12}>
                        <div style={{ background: '#F9FAFB', borderRadius: 10, padding: '10px 12px' }}>
                            <Text style={{ fontSize: 12, textTransform: 'uppercase', color: '#6B7280', letterSpacing: '0.5px', display: 'block' }}>
                                {t('clients.inventoryValue')}
                            </Text>
                            <Text strong style={{ fontSize: 18 }}>{formatClientMoney(client, summary.inventoryValue, language)}</Text>
                        </div>
                    </Col>
                </Row>
            )}

            {!invu && (
                <>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                        <Tag icon={<ExperimentOutlined />} style={{ borderRadius: 8, background: '#EFF6FF', border: 'none', color: '#2563EB' }}>
                            {summary.recipeCount} {t('nav.recipes')}
                        </Tag>
                        <Tag icon={<StockOutlined />} style={{ borderRadius: 8, background: '#F9FAFB', border: 'none', color: '#6B7280' }}>
                            {summary.ingredientCount} {t('nav.inventory')}
                        </Tag>
                        {summary.lowStockCount > 0 && (
                            <Tag icon={<WarningOutlined />} style={{ borderRadius: 8, background: '#FEF2F2', border: 'none', color: '#EF4444' }}>
                                {summary.lowStockCount} {t('clients.lowStock')}
                            </Tag>
                        )}
                    </div>

                    <Button
                        type="primary"
                        block
                        ghost
                        icon={<FileSearchOutlined />}
                        onClick={e => { e.stopPropagation(); onDiagnose(); }}
                        style={{ borderRadius: 10, fontWeight: 600, height: 38, borderColor: '#BFDBFE' }}
                    >
                        {t('clients.diagnose')}
                    </Button>
                </>
            )}

            {invu && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                        <Tag style={{ borderRadius: 8, background: '#ECFDF5', border: 'none', color: '#047857', fontWeight: 600 }}>
                            {t('clients.invuConnected')}
                        </Tag>
                    </div>
                    <Button
                        type="primary"
                        block
                        ghost
                        icon={<ThunderboltOutlined />}
                        onClick={e => { e.stopPropagation(); onOpenOperation(); }}
                        style={{ borderRadius: 10, fontWeight: 600, height: 38, borderColor: '#BFDBFE' }}
                    >
                        {t('clients.openOperation')}
                    </Button>
                </div>
            )}
        </Card>
    );
};

interface AssignmentPayload {
    email: string;
    name: string;
    clientId: string;
    role: AssignableUserRole;
}

interface PendingAssignment extends AssignmentPayload {
    currentClientName: string;
    nextClientName: string;
}

const AssignUserModal: React.FC<{
    clients: Client[];
    onClose: () => void;
    onAssigned: () => void;
}> = ({ clients, onClose, onAssigned }) => {
    const { t } = useLanguage();
    const { session } = useAuth();
    const [form] = Form.useForm();
    const [loading, setLoading] = useState(false);
    const [selectedRole, setSelectedRole] = useState<UserRole | undefined>(undefined);
    const [pending, setPending] = useState<PendingAssignment | null>(null);

    const clientLabel = (clientId: string | null): string => {
        if (!clientId) return '—';
        return clients.find(client => client.id === clientId)?.name ?? clientId;
    };

    const handleAssignError = (error: unknown): void => {
        const detail = error instanceof Error ? error.message : '';
        if (detail === 'NO_ACCOUNT') {
            message.error(t('auth.assign.noAccount'));
        } else if (detail === CONSULTANT_REASSIGN_ERROR) {
            message.error(t('auth.assign.consultantBlocked'));
        } else {
            message.error(t('auth.assign.fail'));
        }
    };

    const assignNow = async (payload: AssignmentPayload): Promise<void> => {
        await assignUser(payload.email, payload.name, payload.clientId, payload.role);
        message.success(t('auth.assign.success'));
        form.resetFields();
        setSelectedRole(undefined);
        setPending(null);
        onAssigned();
        onClose();
    };

    const handleAssign = async () => {
        let values: { name: string; email: string; client_id: string; role: AssignableUserRole };
        try {
            values = await form.validateFields();
        } catch (error) {
            if (error && typeof error === 'object' && 'errorFields' in error) return;
            return;
        }
        setLoading(true);
        try {
            const profile = await findProfileByEmail(values.email);
            if (!profile) {
                message.error(t('auth.assign.noAccount'));
                return;
            }
            const currentUser = session?.user
                ? { id: session.user.id, email: session.user.email }
                : null;
            if (assignUserBlockedReason(profile, currentUser)) {
                message.error(t('auth.assign.consultantBlocked'));
                return;
            }
            const payload: AssignmentPayload = {
                email: values.email.toLowerCase().trim(),
                name: values.name.trim(),
                clientId: values.client_id,
                role: values.role,
            };
            if (assignmentRequiresClientConfirmation(profile.client_id, payload.clientId)) {
                setPending({
                    ...payload,
                    currentClientName: clientLabel(profile.client_id),
                    nextClientName: clientLabel(payload.clientId),
                });
                return;
            }
            await assignNow(payload);
        } catch (error) {
            handleAssignError(error);
        } finally {
            setLoading(false);
        }
    };

    const handleConfirmChange = async (): Promise<void> => {
        if (!pending || loading) return;
        setLoading(true);
        try {
            await assignNow(pending);
        } catch (error) {
            handleAssignError(error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <Modal
                maskClosable={false}
                title={<span><UserAddOutlined style={{ marginRight: 8 }} />{t('auth.assign.title')}</span>}
                open
                onCancel={() => {
                    if (!loading) onClose();
                }}
                onOk={() => void handleAssign()}
                okText={t('auth.assign.send')}
                okButtonProps={{ loading }}
                cancelText={t('ing.modal.cancel')}
                destroyOnClose
            >
                <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
                    <Form.Item name="name" label={t('auth.assign.name')} rules={[{ required: true, message: t('msg.required') }]}>
                        <Input placeholder={t('auth.assign.name')} style={{ height: 40, borderRadius: 10 }} />
                    </Form.Item>
                    <Form.Item name="email" label={t('auth.assign.email')} rules={[{ required: true, type: 'email', message: t('msg.required') }]}>
                        <Input placeholder="name@restaurant.com" prefix={<MailOutlined style={{ color: '#9CA3AF' }} />} style={{ height: 40, borderRadius: 10 }} />
                    </Form.Item>
                    <Form.Item name="client_id" label={t('auth.assign.client')} rules={[{ required: true, message: t('msg.required') }]}>
                        <Select
                            placeholder={t('auth.assign.selectClient')}
                            style={{ height: 40 }}
                            options={clients.map(c => ({ value: c.id, label: c.name, icon: <ShopOutlined /> }))}
                        />
                    </Form.Item>
                    <Form.Item name="role" label={t('auth.assign.role')} rules={[{ required: true, message: t('msg.required') }]}>
                        <Select
                            placeholder={t('auth.assign.selectRole')}
                            style={{ height: 40 }}
                            onChange={(value: AssignableUserRole) => setSelectedRole(value)}
                            options={ASSIGNABLE_USER_ROLES.map(role => ({
                                value: role,
                                label: t(`auth.role.${role}` as TranslationKey),
                            }))}
                        />
                    </Form.Item>
                    {warnsAllSalaries(selectedRole) && (
                        <Alert
                            type="warning"
                            showIcon
                            message={t('auth.assign.salaryWarning')}
                            style={{ marginTop: -8 }}
                        />
                    )}
                </Form>
            </Modal>
            <Modal
                maskClosable={false}
                open={Boolean(pending)}
                title={t('auth.assign.confirmTitle')}
                onCancel={() => {
                    if (!loading) setPending(null);
                }}
                onOk={() => void handleConfirmChange()}
                okText={t('auth.assign.send')}
                cancelText={t('ing.modal.cancel')}
                okButtonProps={{ loading }}
                destroyOnClose
            >
                {pending && (
                    <Text>
                        {formatTranslation(t('auth.assign.confirmBody'), {
                            current: pending.currentClientName,
                            next: pending.nextClientName,
                        })}
                    </Text>
                )}
            </Modal>
        </>
    );
};

const Clients: React.FC = () => {
    const { t } = useLanguage();
    const { clients, loading, error, refresh, selectClient, addClient } = useClient();
    const { isConsultant } = useAuth();
    const navigate = useNavigate();
    const screens = useBreakpoint();
    const isMobile = !screens.md;
    // Con Supabase configurado la lista es la remota: no se crean clientes locales.
    const remote = clientsAreRemote();

    const [modalVisible, setModalVisible] = useState(false);
    const [assignVisible, setAssignVisible] = useState(false);
    const [diagnoseClient, setDiagnoseClient] = useState<Client | null>(null);
    const [form] = Form.useForm();

    const handleOpen = async (client: Client) => {
        await selectClient(client.id);
        navigate(isInvuClient(client) ? '/operation' : '/dashboard');
    };

    const handleOpenOperation = async (client: Client) => {
        await selectClient(client.id);
        navigate('/operation');
    };

    const handleDiagnose = (client: Client) => {
        setDiagnoseClient(client);
    };

    const handleCreate = async () => {
        try {
            const values = await form.validateFields();
            await addClient({
                name: values.name,
                location: values.location || '',
                currency: values.currency,
                language: values.language,
                chef_name: values.chef_name || '',
            });
            message.success(t('clients.created'));
            setModalVisible(false);
            form.resetFields();
        } catch (error) {
            if (error && typeof error === 'object' && 'errorFields' in error) return;
            console.error(error);
            message.error(t('prod.msg.fail'));
        }
    };

    return (
        <div style={{ padding: isMobile ? 0 : '0px', paddingBottom: isMobile ? 80 : 0 }}>
            <div className="glass-toolbar" style={{
                marginBottom: 24,
                padding: isMobile ? '20px' : '24px 32px',
                borderRadius: 24,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: isMobile ? 'stretch' : 'center',
                flexDirection: isMobile ? 'column' : 'row',
                gap: isMobile ? 16 : 0
            }}>
                <div>
                    <Title level={2} style={{ margin: 0, color: '#111827', letterSpacing: '-0.03em' }}>{t('nav.clients')}</Title>
                    <Text type="secondary" style={{ fontSize: 16 }}>{t('clients.subtitle')}</Text>
                </div>
                <Space size={12} wrap>
                    {isConsultant && (
                        <Button
                            type="default"
                            icon={<UserAddOutlined />}
                            onClick={() => setAssignVisible(true)}
                            size="large"
                            style={{ borderRadius: 12, height: 44, fontWeight: 600 }}
                        >
                            {t('auth.assign')}
                        </Button>
                    )}
                    {isConsultant && !remote && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setModalVisible(true)}
                            size="large"
                            style={{ borderRadius: 12, height: 44, fontWeight: 600, boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.2)' }}
                        >
                            {t('clients.new')}
                        </Button>
                    )}
                </Space>
            </div>

            {error && clients.length === 0 && (
                <Alert
                    type="error"
                    showIcon
                    style={{ marginBottom: 16, borderRadius: 12 }}
                    message={t('clients.loadFail')}
                    action={(
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => void refresh()}>
                            {t('payment.retry')}
                        </Button>
                    )}
                />
            )}

            {loading ? (
                <Row gutter={[24, 24]}>
                    {[1, 2, 3].map(i => (
                        <Col key={i} xs={24} md={12} lg={8}>
                            <Card variant="borderless" style={{ borderRadius: 16 }}>
                                <Skeleton active paragraph={{ rows: 4 }} />
                            </Card>
                        </Col>
                    ))}
                </Row>
            ) : clients.length === 0 ? (
                <Empty
                    style={{ marginTop: 80 }}
                    description={<Text type="secondary" style={{ fontSize: 15 }}>{t('clients.empty')}</Text>}
                >
                    {isConsultant && !remote && <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>
                        {t('clients.new')}
                    </Button>}
                </Empty>
            ) : (
                <Row gutter={[24, 24]}>
                    {clients.map(client => (
                        <Col key={client.id} xs={24} md={12} lg={8}>
                            <ClientCard
                                client={client}
                                onClick={() => handleOpen(client)}
                                onDiagnose={() => handleDiagnose(client)}
                                onOpenOperation={() => handleOpenOperation(client)}
                            />
                        </Col>
                    ))}
                </Row>
            )}

            <Modal
                maskClosable={false}
                title={t('clients.newTitle')}
                open={modalVisible}
                onCancel={() => setModalVisible(false)}
                onOk={handleCreate}
                okText={t('clients.create')}
                cancelText={t('ing.modal.cancel')}
                destroyOnClose
            >
                <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
                    <Form.Item name="name" label={t('clients.name')} rules={[{ required: true, message: t('msg.required') }]}>
                        <Input placeholder={t('clients.namePlaceholder')} prefix={<BankOutlined style={{ color: '#9CA3AF' }} />} style={{ height: 40, borderRadius: 10 }} />
                    </Form.Item>
                    <Form.Item name="location" label={t('clients.location')}>
                        <Input placeholder={t('clients.locationPlaceholder')} prefix={<GlobalOutlined style={{ color: '#9CA3AF' }} />} style={{ height: 40, borderRadius: 10 }} />
                    </Form.Item>
                    <Space size={16} style={{ display: 'flex', width: '100%' }}>
                        <Form.Item name="currency" label={t('clients.currency')} initialValue="usd" style={{ flex: 1 }}>
                            <Select style={{ height: 40 }}>
                                <Option value="usd">USD — $</Option>
                                <Option value="crc">CRC — ₡</Option>
                            </Select>
                        </Form.Item>
                        <Form.Item name="language" label={t('clients.language')} initialValue="es" style={{ flex: 1 }}>
                            <Select style={{ height: 40 }}>
                                <Option value="en">{t('clients.langEn')}</Option>
                                <Option value="es">{t('clients.langEs')}</Option>
                            </Select>
                        </Form.Item>
                    </Space>
                    <Form.Item name="chef_name" label={t('clients.chef')}>
                        <Input placeholder={t('clients.chefPlaceholder')} style={{ height: 40, borderRadius: 10 }} />
                    </Form.Item>
                </Form>
            </Modal>

            {assignVisible && (
                <AssignUserModal
                    clients={clients}
                    onClose={() => setAssignVisible(false)}
                    onAssigned={() => undefined}
                />
            )}

            {diagnoseClient && (
                <DiagnosticModal
                    client={diagnoseClient}
                    onClose={() => setDiagnoseClient(null)}
                />
            )}
        </div>
    );
};

export default Clients;
