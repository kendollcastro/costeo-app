import React, { useEffect } from 'react';
import { Form, Input, Modal, Select, Switch, Row, Col } from 'antd';
import type { Employee } from '../../types';
import type { EmployeeInput } from '../../services/personal';
import { useLanguage } from '../../contexts/LanguageContext';
import { EMPLOYEE_AREAS, PAY_TYPES } from '../../domain/personal/constants';
import { areaLabel, payTypeLabel } from '../../utils/personal';

interface Props {
    open: boolean;
    employee: Employee | null;
    saving?: boolean;
    onCancel: () => void;
    onSubmit: (values: EmployeeInput) => Promise<void> | void;
}

const EmployeeFormModal: React.FC<Props> = ({
    open,
    employee,
    saving = false,
    onCancel,
    onSubmit,
}) => {
    const { t } = useLanguage();
    const [form] = Form.useForm<EmployeeInput>();

    useEffect(() => {
        if (!open) return;
        if (employee) {
            form.setFieldsValue({
                full_name: employee.full_name,
                display_name: employee.display_name ?? undefined,
                position: employee.position ?? undefined,
                area: employee.area ?? undefined,
                hire_date: employee.hire_date ?? undefined,
                end_date: employee.end_date ?? undefined,
                end_reason: employee.end_reason ?? undefined,
                pay_type: employee.pay_type,
                receives_service_charge: employee.receives_service_charge,
                meal_deduction: employee.meal_deduction,
                clock_user_id: employee.clock_user_id ?? undefined,
                invu_customer_id: employee.invu_customer_id ?? undefined,
                active: employee.active,
                notes: employee.notes ?? undefined,
            });
        } else {
            form.resetFields();
            form.setFieldsValue({
                pay_type: 'monthly',
                receives_service_charge: false,
                meal_deduction: false,
                active: true,
            });
        }
    }, [open, employee, form]);

    const handleFinish = async (values: EmployeeInput) => {
        await onSubmit(values);
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={employee ? `${t('personal.edit')} · ${employee.full_name}` : t('personal.new')}
            onCancel={onCancel}
            onOk={() => form.submit()}
            okText={t('personal.save')}
            cancelText={t('personal.cancel')}
            confirmLoading={saving}
            width={760}
            destroyOnHidden
        >
            <Form
                form={form}
                layout="vertical"
                onFinish={handleFinish}
                requiredMark={false}
            >
                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item
                            name="full_name"
                            label={t('personal.fullName')}
                            rules={[{ required: true, message: t('personal.nameRequired') }]}
                        >
                            <Input placeholder="María Ficticia Ejemplo" />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                        <Form.Item name="display_name" label={t('personal.displayName')}>
                            <Input />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item name="position" label={t('personal.position')}>
                            <Input />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                        <Form.Item name="area" label={t('personal.area')}>
                            <Select
                                allowClear
                                options={EMPLOYEE_AREAS.map(area => ({
                                    value: area,
                                    label: areaLabel(area, t),
                                }))}
                            />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item name="pay_type" label={t('personal.payType')}>
                            <Select
                                options={PAY_TYPES.map(payType => ({
                                    value: payType,
                                    label: payTypeLabel(payType, t),
                                }))}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                        <Form.Item name="clock_user_id" label={t('personal.clockUserId')}>
                            <Input placeholder="901" />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item name="invu_customer_id" label={t('personal.invuCustomerId')}>
                            <Input placeholder="9" />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={8}>
                        <Form.Item name="hire_date" label={t('personal.hireDate')}>
                            <Input type="date" />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                        <Form.Item name="end_date" label={t('personal.endDate')}>
                            <Input type="date" />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                        <Form.Item name="end_reason" label={t('personal.endReason')}>
                            <Input />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={12}>
                    <Col xs={24} md={8}>
                        <Form.Item
                            name="receives_service_charge"
                            label={t('personal.receives10')}
                            valuePropName="checked"
                        >
                            <Switch />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                        <Form.Item
                            name="meal_deduction"
                            label={t('personal.mealDeduction')}
                            valuePropName="checked"
                        >
                            <Switch />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                        <Form.Item name="active" label={t('personal.active')} valuePropName="checked">
                            <Switch />
                        </Form.Item>
                    </Col>
                </Row>

                <Form.Item name="notes" label={t('personal.notes')}>
                    <Input.TextArea rows={2} />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default EmployeeFormModal;
