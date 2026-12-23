import React, { useState, useEffect, useCallback } from 'react';
import { Typography, Row, Col, Card, Tabs, Form, Input, Select, Button, Avatar, Divider, message, theme } from 'antd';
import { UserOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { getSettings, updateSettings } from '../services/settings';
import type { AppSettings } from '../types';

const { Title, Text } = Typography;
const { Option } = Select;

const Settings: React.FC = () => {
    const { language, setLanguage, t } = useLanguage();
    const { can } = useCan();
    const canEdit = can('settings.manage');
    const { token } = theme.useToken();
    const [form] = Form.useForm();
    const [loading, setLoading] = useState(false);
    const [settings, setSettingsData] = useState<AppSettings | null>(null);

    const loadSettings = useCallback(async () => {
        try {
            const data = await getSettings();
            setSettingsData(data);
            form.setFieldsValue({
                restaurantName: data.restaurant_name,
                location: data.location,
                chefName: data.chef_name,
                currency: data.currency
            });
            // Sync language if database has different one? 
            // Optional: for now we respect local storage over DB for immediate UI, 
            // but we could sync them.
            if (data.language && data.language !== language) {
                // Decide if we want to auto-switch or just stick to local
                // setLanguage(data.language); 
            }
        } catch (error) {
            console.error(error);
            // Don't show error immediately (fail silently for initial empty state)
        }
    }, [form, language]);

    // Load settings on mount
    useEffect(() => {
        loadSettings();
    }, [loadSettings]);

    const handleSave = async (values: {
        restaurantName?: string;
        location?: string;
        chefName?: string;
        currency?: 'usd' | 'crc';
    }) => {
        setLoading(true);
        try {
            const updates: Partial<AppSettings> = {
                restaurant_name: values.restaurantName,
                location: values.location,
                chef_name: values.chefName,
                currency: values.currency,
                language: language // save current language preference
            };

            await updateSettings(updates);
            message.success(t('settings.saveSuccess'));

            // Refresh local data
            const updated = await getSettings();
            setSettingsData(updated);

        } catch (error) {
            console.error(error);
            message.error(t('settings.saveFail'));
        } finally {
            setLoading(false);
        }
    };

    const handleLanguageChange = (lang: 'en' | 'es') => {
        setLanguage(lang);
        // Auto-save language preference?
        // updateSettings({ language: lang }); // Optional auto-save
    };

    return (
        <div style={{ padding: '0px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                <Title level={2} style={{ margin: 0 }}>{t('settings.title')}</Title>
            </div>

            <Row gutter={[24, 24]}>
                <Col span={24}>
                    <Card variant="borderless" style={{ borderRadius: 16 }} className="shadow-sm">
                        <Tabs
                            defaultActiveKey="1"
                            items={[
                                {
                                    key: '1',
                                    label: (<span><UserOutlined /> {t('settings.general')}</span>),
                                    children: (
                                        <div style={{ padding: '24px 0' }}>
                                            <Row gutter={48}>
                                                <Col xs={24} md={8} style={{ textAlign: 'center', marginBottom: 24 }}>
                                                    <Avatar size={120} icon={<UserOutlined />} style={{ backgroundColor: token.colorPrimary, marginBottom: 16 }} />
                                                    <br />
                                                    <Button>{settings?.chef_name || t('settings.chefName')}</Button>
                                                </Col>
                                                <Col xs={24} md={16}>
                                                    <Form
                                                        form={form}
                                                        layout="vertical"
                                                        onFinish={handleSave}
                                                        disabled={!canEdit}
                                                    >
                                                        <Row gutter={16}>
                                                            <Col span={12}>
                                                                <Form.Item name="restaurantName" label={t('settings.restaurantName')}>
                                                                    <Input />
                                                                </Form.Item>
                                                            </Col>
                                                            <Col span={12}>
                                                                <Form.Item name="location" label={t('settings.location')}>
                                                                    <Input />
                                                                </Form.Item>
                                                            </Col>
                                                        </Row>
                                                        <Form.Item name="chefName" label={t('settings.chefName')}>
                                                            <Input prefix={<UserOutlined />} />
                                                        </Form.Item>

                                                        <Divider />
                                                        <Title level={5}>{t('settings.language')}</Title>

                                                        <div style={{ display: 'flex', gap: 16, marginBottom: 24 }}>
                                                            <Card
                                                                hoverable
                                                                variant="borderless"
                                                                style={{
                                                                    width: 140,
                                                                    textAlign: 'center',
                                                                    border: language === 'en' ? `2px solid ${token.colorPrimary}` : '1px solid #f0f0f0',
                                                                    background: language === 'en' ? '#f0f5ff' : 'white'
                                                                }}
                                                                onClick={() => handleLanguageChange('en')}
                                                            >
                                                                <div style={{
                                                                    width: 40,
                                                                    height: 40,
                                                                    borderRadius: '50%',
                                                                    background: language === 'en' ? token.colorPrimary : '#F3F4F6',
                                                                    color: language === 'en' ? 'white' : '#374151',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    justifyContent: 'center',
                                                                    fontWeight: 700,
                                                                    fontSize: 14,
                                                                    margin: '0 auto 12px'
                                                                }}>EN</div>
                                                                <Text strong>English</Text>
                                                            </Card>
                                                            <Card
                                                                hoverable
                                                                variant="borderless"
                                                                style={{
                                                                    width: 140,
                                                                    textAlign: 'center',
                                                                    border: language === 'es' ? `2px solid ${token.colorPrimary}` : '1px solid #f0f0f0',
                                                                    background: language === 'es' ? '#f0f5ff' : 'white'
                                                                }}
                                                                onClick={() => handleLanguageChange('es')}
                                                            >
                                                                <div style={{
                                                                    width: 40,
                                                                    height: 40,
                                                                    borderRadius: '50%',
                                                                    background: language === 'es' ? token.colorPrimary : '#F3F4F6',
                                                                    color: language === 'es' ? 'white' : '#374151',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    justifyContent: 'center',
                                                                    fontWeight: 700,
                                                                    fontSize: 14,
                                                                    margin: '0 auto 12px'
                                                                }}>ES</div>
                                                                <Text strong>Español</Text>
                                                            </Card>
                                                        </div>

                                                        {canEdit && (
                                                            <Button type="primary" htmlType="submit" loading={loading}>
                                                                {t('settings.save')}
                                                            </Button>
                                                        )}
                                                    </Form>
                                                </Col>
                                            </Row>
                                        </div>
                                    )
                                },
                                {
                                    key: '2',
                                    label: (<span><SafetyCertificateOutlined /> {t('settings.system')}</span>),
                                    children: (
                                        <div style={{ padding: '24px 0' }}>
                                            <Form
                                                form={form} // Use same form instance or separate? Shared for simplicity in this demo
                                                layout="horizontal"
                                                labelCol={{ span: 8 }}
                                                wrapperCol={{ span: 16 }}
                                                onFinish={handleSave}
                                                disabled={!canEdit}
                                            >
                                                <Form.Item name="currency" label={t('settings.currency')}>
                                                    <Select defaultValue="crc">
                                                        <Option value="crc">CRC (₡)</Option>
                                                        <Option value="usd">USD ($)</Option>
                                                    </Select>
                                                </Form.Item>
                                                {canEdit && (
                                                    <Form.Item wrapperCol={{ offset: 8, span: 16 }}>
                                                        <Button type="primary" htmlType="submit" loading={loading}>
                                                            {t('settings.save')}
                                                        </Button>
                                                    </Form.Item>
                                                )}
                                            </Form>
                                        </div>
                                    )
                                }

                            ]}
                        />
                    </Card>
                </Col>
            </Row>
        </div>
    );
};

export default Settings;
