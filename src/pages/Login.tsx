import React, { useState } from 'react';
import { Checkbox, Form, Input, Button, Typography, message } from 'antd';
import { MailOutlined, LockOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { requestPasswordReset } from '../services/auth';
import { isRemembered, rememberedEmail, saveEmail, setRemembered } from '../services/sessionStore';

const { Title, Text } = Typography;

const Login: React.FC = () => {
    const { t } = useLanguage();
    const { signIn } = useAuth();
    const navigate = useNavigate();
    const [form] = Form.useForm();
    const [loading, setLoading] = useState(false);
    const [resetting, setResetting] = useState(false);

    const handleForgot = async () => {
        const email = String(form.getFieldValue('email') ?? '').trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            form.setFields([{ name: 'email', errors: [t('auth.required')] }]);
            return;
        }
        setResetting(true);
        try {
            await requestPasswordReset(email);
        } catch (cause) {
            // Mismo mensaje exista o no la cuenta: no se revela si el correo tiene cuenta.
            console.error('[Login] reset error:', cause);
        } finally {
            setResetting(false);
        }
        message.success(t('auth.forgotSent'));
    };

    const onFinish = async (values: { email: string; password: string; remember: boolean }) => {
        setLoading(true);
        try {
            setRemembered(values.remember);
            await signIn(values.email, values.password);
            saveEmail(values.email);
            navigate('/', { replace: true });
        } catch (e) {
            console.error('[Login] error:', e);
            if (e instanceof Error && e.message === 'REQUEST_TIMEOUT') {
                message.error(t('auth.timeout'));
            } else {
                message.error(t('auth.error'));
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)',
            padding: 24
        }}>
            <div style={{
                width: '100%',
                maxWidth: 400,
                background: 'white',
                borderRadius: 24,
                padding: '40px 32px',
                boxShadow: '0 20px 60px rgba(0,0,0,0.35)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                    <div style={{
                        width: 44,
                        height: 44,
                        background: '#2563EB',
                        borderRadius: 12,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'white',
                        fontWeight: 'bold',
                        fontSize: 22
                    }}>
                        S
                    </div>
                    <div>
                        <Text strong style={{ fontSize: 20, letterSpacing: '-0.02em', color: '#111827', display: 'block', lineHeight: 1.1 }}>
                            SiwaFood
                        </Text>
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('brand.tagline')}</Text>
                    </div>
                </div>

                <Title level={3} style={{ margin: '24px 0 4px', letterSpacing: '-0.02em' }}>{t('auth.welcome')}</Title>
                <Text type="secondary" style={{ display: 'block', marginBottom: 24 }}>{t('auth.subtitle')}</Text>

                <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false} initialValues={{ email: rememberedEmail(), remember: isRemembered() }}>
                    <Form.Item
                        name="email"
                        label={t('auth.email')}
                        rules={[{ required: true, type: 'email', message: t('auth.required') }]}
                    >
                        <Input
                            prefix={<MailOutlined style={{ color: '#9CA3AF' }} />}
                            size="large"
                            autoComplete="username"
                            inputMode="email"
                            style={{ borderRadius: 10, height: 44 }}
                        />
                    </Form.Item>

                    <Form.Item
                        name="password"
                        label={t('auth.password')}
                        rules={[{ required: true, message: t('auth.required') }]}
                    >
                        <Input.Password
                            prefix={<LockOutlined style={{ color: '#9CA3AF' }} />}
                            size="large"
                            autoComplete="current-password"
                            style={{ borderRadius: 10, height: 44 }}
                        />
                    </Form.Item>

                    <Form.Item name="remember" valuePropName="checked" extra={t('auth.rememberHint')} style={{ marginBottom: 12 }}>
                        <Checkbox style={{ minHeight: 44, alignItems: 'center', fontSize: 16 }}>{t('auth.remember')}</Checkbox>
                    </Form.Item>

                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        loading={loading}
                        block
                        style={{ borderRadius: 10, height: 44, fontWeight: 600, marginTop: 8 }}
                    >
                        {t('auth.signIn')}
                    </Button>

                    <div style={{ textAlign: 'center', marginTop: 12 }}>
                        <Button
                            type="link"
                            loading={resetting}
                            onClick={() => void handleForgot()}
                        >
                            {t('auth.forgot')}
                        </Button>
                    </div>
                </Form>
            </div>
        </div>
    );
};

export default Login;
