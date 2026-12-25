import React, { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, Spin, Typography, message } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { getCurrentSession, updateMyPassword } from '../services/auth';
import { validateNewPassword, type PasswordValidationError } from '../domain/auth/password';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;

const ERROR_KEYS: Record<Exclude<PasswordValidationError, 'emptyCurrent'>, TranslationKey> = {
    tooShort: 'auth.password.tooShort',
    mismatch: 'auth.password.mismatch',
};

/**
 * Ruta pública para el enlace de recuperación (/nueva-contrasena).
 * Si el enlace venció se muestra un mensaje claro; si hay sesión de
 * recuperación, permite crear la contraseña nueva.
 */
const NewPassword: React.FC = () => {
    const { t } = useLanguage();
    const navigate = useNavigate();
    const [form] = Form.useForm();
    const [checking, setChecking] = useState(true);
    const [hasSession, setHasSession] = useState(false);
    const [expired, setExpired] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        const hash = window.location.hash;
        if (/otp_expired|error_code=/i.test(hash)) {
            setExpired(true);
            setChecking(false);
            return;
        }
        void (async () => {
            // Supabase procesa el token del enlace de forma asíncrona.
            for (let attempt = 0; attempt < 10 && active; attempt += 1) {
                const session = await getCurrentSession().catch(() => null);
                if (session) {
                    if (active) setHasSession(true);
                    break;
                }
                await new Promise(resolve => setTimeout(resolve, 200));
            }
            if (active) setChecking(false);
        })();
        return () => {
            active = false;
        };
    }, []);

    const onFinish = async (values: { next: string; repeat: string }) => {
        const validationError = validateNewPassword({ next: values.next, repeat: values.repeat });
        if (validationError && validationError !== 'emptyCurrent') {
            setError(t(ERROR_KEYS[validationError]));
            return;
        }
        setError(null);
        setSaving(true);
        try {
            await updateMyPassword(values.next);
            message.success(t('auth.newPassword.done'));
            navigate('/', { replace: true });
        } catch (cause) {
            console.error(cause);
            setError(t('auth.password.changeFail'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)',
            padding: 24,
        }}>
            <div style={{
                width: '100%',
                maxWidth: 400,
                background: 'white',
                borderRadius: 24,
                padding: '40px 32px',
                boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
            }}>
                <Title level={3} style={{ margin: '0 0 4px', letterSpacing: '-0.02em' }}>
                    {t('auth.newPassword.title')}
                </Title>
                <Text type="secondary" style={{ display: 'block', marginBottom: 24 }}>
                    {t('auth.password.hint')}
                </Text>

                {checking ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '32px 0' }}>
                        <Spin size="large" />
                    </div>
                ) : expired || !hasSession ? (
                    <div>
                        <Alert type="error" showIcon message={t('auth.newPassword.expired')} style={{ marginBottom: 20 }} />
                        <Button
                            type="primary"
                            block
                            size="large"
                            style={{ minHeight: 48 }}
                            onClick={() => navigate('/login', { replace: true })}
                        >
                            {t('auth.newPassword.backToLogin')}
                        </Button>
                    </div>
                ) : (
                    <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
                        {error && (
                            <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
                        )}
                        <Form.Item
                            name="next"
                            label={t('auth.password.new')}
                            rules={[{ required: true, message: t('auth.password.tooShort') }]}
                        >
                            <Input.Password
                                prefix={<LockOutlined style={{ color: '#9CA3AF' }} />}
                                size="large"
                                autoComplete="new-password"
                                style={{ borderRadius: 10, height: 44 }}
                            />
                        </Form.Item>
                        <Form.Item
                            name="repeat"
                            label={t('auth.password.repeat')}
                            rules={[{ required: true, message: t('auth.password.mismatch') }]}
                        >
                            <Input.Password
                                prefix={<LockOutlined style={{ color: '#9CA3AF' }} />}
                                size="large"
                                autoComplete="new-password"
                                style={{ borderRadius: 10, height: 44 }}
                            />
                        </Form.Item>
                        <Button
                            type="primary"
                            htmlType="submit"
                            size="large"
                            loading={saving}
                            block
                            style={{ borderRadius: 10, height: 48, fontWeight: 600 }}
                        >
                            {t('auth.newPassword.create')}
                        </Button>
                    </Form>
                )}
            </div>
        </div>
    );
};

export default NewPassword;
