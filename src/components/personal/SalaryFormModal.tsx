import React, { useEffect } from 'react';
import { Col, Form, Input, Modal, Row } from 'antd';
import { InputNumber } from '../common/NumberField';
import type { EmployeeSalary } from '../../types';
import type { SalaryInput } from '../../services/personal';
import { useLanguage } from '../../contexts/LanguageContext';

interface Props {
    open: boolean;
    salary: EmployeeSalary | null;
    saving?: boolean;
    onCancel: () => void;
    onSubmit: (values: SalaryInput) => Promise<void> | void;
}

interface SalaryFormValues {
    valid_from: string;
    valid_to?: string;
    monthly_salary: number;
    ccss_reported_monthly?: number;
}

const SalaryFormModal: React.FC<Props> = ({
    open,
    salary,
    saving = false,
    onCancel,
    onSubmit,
}) => {
    const { t } = useLanguage();
    const [form] = Form.useForm<SalaryFormValues>();

    useEffect(() => {
        if (!open) return;
        if (salary) {
            form.setFieldsValue({
                valid_from: salary.valid_from,
                valid_to: salary.valid_to ?? undefined,
                monthly_salary: salary.monthly_salary,
                ccss_reported_monthly: salary.ccss_reported_monthly,
            });
        } else {
            form.resetFields();
            form.setFieldsValue({ ccss_reported_monthly: 0 });
        }
    }, [open, salary, form]);

    const handleFinish = async (values: SalaryFormValues) => {
        await onSubmit({
            valid_from: values.valid_from,
            valid_to: values.valid_to || null,
            monthly_salary: Number(values.monthly_salary) || 0,
            ccss_reported_monthly: Number(values.ccss_reported_monthly) || 0,
        });
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={salary ? t('personal.salary.edit') : t('personal.salary.add')}
            onCancel={onCancel}
            onOk={() => form.submit()}
            okText={t('personal.save')}
            cancelText={t('personal.cancel')}
            confirmLoading={saving}
            width={520}
            destroyOnHidden
        >
            <Form form={form} layout="vertical" onFinish={handleFinish} requiredMark={false}>
                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item
                            name="valid_from"
                            label={t('personal.salary.validFrom')}
                            rules={[{ required: true, message: t('personal.salary.validFrom') }]}
                        >
                            <Input type="date" />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                        <Form.Item
                            name="valid_to"
                            label={`${t('personal.salary.validTo')} (${t('personal.salary.openEnded')})`}
                        >
                            <Input type="date" />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item
                            name="monthly_salary"
                            label={t('personal.salary.monthly')}
                            rules={[{ required: true, message: t('personal.salary.monthly') }]}
                        >
                            <InputNumber
                                min={0}
                                precision={2}
                                step={1000}
                                style={{ width: '100%' }}
                                placeholder="350000"
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                        <Form.Item
                            name="ccss_reported_monthly"
                            label={t('personal.salary.ccss')}
                        >
                            <InputNumber
                                min={0}
                                precision={2}
                                step={1000}
                                style={{ width: '100%' }}
                                placeholder="0"
                            />
                        </Form.Item>
                    </Col>
                </Row>
            </Form>
        </Modal>
    );
};

export default SalaryFormModal;
