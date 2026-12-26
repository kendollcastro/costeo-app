import React, { useState } from 'react';
import { Alert, Form, Input, Modal, message } from 'antd';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { updateMyPassword, verifyCurrentPassword } from '../../services/auth';
import { validateNewPassword, type PasswordValidationError } from '../../domain/auth/password';
import type { TranslationKey } from '../../i18n/translations';

interface ChangePasswordModalProps {
    open: boolean;
    onClose: () => void;
}

const ERROR_KEYS: Record<PasswordValidationError, TranslationKey> = {
    emptyCurrent: 'auth.password.currentRequired',
    tooShort: 'auth.password.tooShort',
    mismatch: 'auth.password.mismatch',
};

/** Cambiar mi contraseña: verifica la actual antes de cambiarla. Mínimo 10 caracteres. */
const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ open, onClose }) => {
    const { t } = useLanguage();
    const { session } = useAuth();
    const [form] = Form.useForm();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const email = session?.user.email ?? '';

    const handleClose = () => {
        form.resetFields();
        setError(null);
        onClose();
    };

    const onFinish = async (values: { current: string; next: string; repeat: string }) => {
        setError(null);
        const validationError = validateNewPassword({
            current: values.current,
            next: values.next,
            repeat: values.repeat,
        });
        if (validationError) {
            setError(t(ERROR_KEYS[validationError]));
            return;
        }
        setSaving(true);
        try {
            const currentOk = await verifyCurrentPassword(email, values.current);
            if (!currentOk) {
                setError(t('auth.password.currentWrong'));
                return;
            }
            await updateMyPassword(values.next);
            message.success(t('auth.password.changed'));
            handleClose();
        } catch (cause) {
            console.error(cause);
            setError(t('auth.password.changeFail'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('auth.password.changeTitle')}
            onCancel={handleClose}
            onOk={() => form.submit()}
            okText={t('auth.password.change')}
            cancelText={t('sales.history.close')}
            confirmLoading={saving}
            destroyOnHidden
        >
            <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
                {error && (
                    <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
                )}
                <Form.Item
                    name="current"
                    label={t('auth.password.current')}
                    rules={[{ required: true, message: t('auth.password.currentRequired') }]}
                >
                    <Input.Password autoComplete="current-password" size="large" />
                </Form.Item>
                <Form.Item
                    name="next"
                    label={t('auth.password.new')}
                    rules={[{ required: true, message: t('auth.password.tooShort') }]}
                    help={t('auth.password.hint')}
                >
                    <Input.Password autoComplete="new-password" size="large" />
                </Form.Item>
                <Form.Item
                    name="repeat"
                    label={t('auth.password.repeat')}
                    rules={[{ required: true, message: t('auth.password.mismatch') }]}
                >
                    <Input.Password autoComplete="new-password" size="large" />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default ChangePasswordModal;
