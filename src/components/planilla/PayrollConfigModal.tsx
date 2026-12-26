import React, { useEffect, useState } from 'react';
import {
    Button,
    Divider,
    Input,
    Modal,
    Popconfirm,
    Space,
    Table,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import type { PayrollConfig } from '../../types';
import {
    createPayrollConfig,
    deletePayrollConfig,
    getPayrollConfigs,
} from '../../services/payroll';
import { formatDateLabel } from '../../utils/personal';
import { formatRatePercent, parseRatePercent } from '../../utils/planilla';

const { Text } = Typography;

interface Props {
    open: boolean;
    clientId: string;
    configs: PayrollConfig[];
    canManage: boolean;
    onClose: () => void;
    onChanged: (configs: PayrollConfig[]) => void;
}

const todayISO = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const PayrollConfigModal: React.FC<Props> = ({
    open,
    clientId,
    configs,
    canManage,
    onClose,
    onChanged,
}) => {
    const { t, language } = useLanguage();
    const [employeeRatePct, setEmployeeRatePct] = useState<number>(10.83);
    const [employerRatePct, setEmployerRatePct] = useState<number>(26.83);
    const [mealAmount, setMealAmount] = useState<number>(5000);
    const [validFrom, setValidFrom] = useState<string>(todayISO());
    const [validTo, setValidTo] = useState<string>('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (open) {
            setEmployeeRatePct(10.83);
            setEmployerRatePct(26.83);
            setMealAmount(5000);
            setValidFrom(todayISO());
            setValidTo('');
        }
    }, [open]);

    const reload = async (): Promise<void> => {
        const updated = await getPayrollConfigs(clientId);
        onChanged(updated);
    };

    const handleAdd = async (): Promise<void> => {
        const emp = Number(employeeRatePct);
        const empr = Number(employerRatePct);
        const meal = Number(mealAmount);
        if (
            !Number.isFinite(emp) || emp < 0 || emp > 100
            || !Number.isFinite(empr) || empr < 0 || empr > 100
            || !Number.isFinite(meal) || meal < 0
            || !validFrom
            || (validTo && validTo < validFrom)
        ) {
            message.error(t('payroll.config.invalid'));
            return;
        }
        setSaving(true);
        try {
            await createPayrollConfig(clientId, {
                ccss_employee_rate: parseRatePercent(emp),
                ccss_employer_rate: parseRatePercent(empr),
                meal_amount: meal,
                valid_from: validFrom,
                valid_to: validTo || null,
            });
            await reload();
            message.success(t('payroll.config.saved'));
            setValidFrom(todayISO());
            setValidTo('');
        } catch (error) {
            console.error(error);
            message.error(t('payroll.config.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string): Promise<void> => {
        try {
            await deletePayrollConfig(id);
            await reload();
            message.success(t('payroll.config.deleted'));
        } catch (error) {
            console.error(error);
            message.error(t('payroll.config.deleteFail'));
        }
    };

    const columns: ColumnsType<PayrollConfig> = [
        {
            title: t('payroll.config.validFrom'),
            key: 'validFrom',
            render: (_, row) => formatDateLabel(row.valid_from, language),
        },
        {
            title: t('payroll.config.validTo'),
            key: 'validTo',
            render: (_, row) => (row.valid_to ? formatDateLabel(row.valid_to, language) : '—'),
        },
        {
            title: t('payroll.config.employeeRate'),
            key: 'employeeRate',
            align: 'right',
            render: (_, row) => formatRatePercent(row.ccss_employee_rate, language),
        },
        {
            title: t('payroll.config.employerRate'),
            key: 'employerRate',
            align: 'right',
            render: (_, row) => formatRatePercent(row.ccss_employer_rate, language),
        },
        {
            title: t('payroll.config.meal'),
            key: 'meal',
            align: 'right',
            render: (_, row) => row.meal_amount,
        },
    ];

    if (canManage) {
        columns.push({
            title: t('payroll.col.actions'),
            key: 'actions',
            width: 80,
            render: (_, row) => (
                <Popconfirm
                    title={t('payroll.config.deleteConfirm')}
                    onConfirm={() => void handleDelete(row.id)}
                    okText={t('payroll.config.delete')}
                    cancelText={t('payroll.cancel')}
                >
                    <Button size="small" danger icon={<DeleteOutlined />} aria-label={t('payroll.config.delete')} />
                </Popconfirm>
            ),
        });
    }

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('payroll.configTitle')}
            onCancel={onClose}
            footer={null}
            width={720}
            destroyOnHidden
        >
            <Text type="secondary">{t('payroll.configHint')}</Text>
            <Table<PayrollConfig>
                rowKey="id"
                size="small"
                style={{ marginTop: 12 }}
                columns={columns}
                dataSource={configs}
                pagination={false}
                locale={{ emptyText: t('payroll.config.empty') }}
            />

            {canManage && (
                <>
                    <Divider titlePlacement="start">{t('payroll.config.add')}</Divider>
                    <Space wrap size={[12, 12]} align="end">
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('payroll.config.employeeRate')} (%)
                            </Text>
                            <InputNumber
                                min={0}
                                max={100}
                                step={0.01}
                                value={employeeRatePct}
                                onChange={value => setEmployeeRatePct(Number(value ?? 0))}
                                style={{ width: 130 }}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('payroll.config.employerRate')} (%)
                            </Text>
                            <InputNumber
                                min={0}
                                max={100}
                                step={0.01}
                                value={employerRatePct}
                                onChange={value => setEmployerRatePct(Number(value ?? 0))}
                                style={{ width: 130 }}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('payroll.config.meal')}
                            </Text>
                            <InputNumber
                                min={0}
                                step={500}
                                value={mealAmount}
                                onChange={value => setMealAmount(Number(value ?? 0))}
                                style={{ width: 120 }}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('payroll.config.validFrom')}
                            </Text>
                            <Input
                                type="date"
                                value={validFrom}
                                onChange={event => setValidFrom(event.target.value)}
                                style={{ width: 150 }}
                            />
                        </div>
                        <div>
                            <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                {t('payroll.config.validTo')}
                            </Text>
                            <Input
                                type="date"
                                value={validTo}
                                onChange={event => setValidTo(event.target.value)}
                                style={{ width: 150 }}
                            />
                        </div>
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            loading={saving}
                            onClick={() => void handleAdd()}
                        >
                            {t('payroll.config.add')}
                        </Button>
                    </Space>
                </>
            )}
        </Modal>
    );
};

export default PayrollConfigModal;
