import React, { useState } from 'react';
import { Layout, Menu, Button, Avatar, Typography, theme as antTheme, Grid, Dropdown, List, Badge, Spin } from 'antd';
import MobileNav from '../components/mobile/MobileNav';
import ChangePasswordModal from '../components/auth/ChangePasswordModal';
import AccountNoAccess from '../components/auth/AccountNoAccess';
import ConnectionError from '../components/auth/ConnectionError';
import type { MenuProps } from 'antd';
import {
    MenuFoldOutlined,
    MenuUnfoldOutlined,
    UserOutlined,
    BellOutlined,
    BankOutlined,
    LockOutlined,
    LogoutOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { useNavigationState } from '../hooks/useNavigationState';
import type { TranslationKey } from '../i18n/translations';
import {
    findActiveNavOption,
    getNavHeaderLabelKeys,
    groupNavOptions,
} from '../config/navigation';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useTouchScreen } from '../hooks/useTouchScreen';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;
const { useBreakpoint } = Grid;

const MainLayout: React.FC = () => {
    // En tableta el menú arranca angosto: con 260 px las tablas no caben acostadas.
    const touch = useTouchScreen();
    const [collapsed, setCollapsed] = useState(touch);
    const { guardLeave, leaveHolder } = useLeaveGuard();
    const navigate = useNavigate();
    const location = useLocation();
    const { token } = antTheme.useToken();
    const { t, language, setLanguage } = useLanguage();
    const { activeClient, clients, selectClient, loading: clientLoading, error: clientError, refresh: refreshClients } = useClient();
    const { session, signOut, isConsultant } = useAuth();
    const { isInvu, visibleOptions, accessLoading } = useNavigationState();
    const screens = useBreakpoint();
    const isMobile = !screens.lg;

    const currentUser = session?.user ?? null;
    const userDisplayName = currentUser?.full_name?.trim() || currentUser?.email || '';
    const roleLabel = currentUser
        ? t(`auth.role.${currentUser.role}` as TranslationKey)
        : '';

    const activeOption = findActiveNavOption(location.pathname, visibleOptions);
    const selectedKeys = activeOption ? [activeOption.path] : [location.pathname];
    const { groupLabelKey, sectionLabelKey } = getNavHeaderLabelKeys(location.pathname, visibleOptions);

    // Settings State
    const [appSettings, setAppSettings] = useState({
        chef_name: 'Chef',
        restaurant_name: 'SiwaFood'
    });
    const [lowStockItems, setLowStockItems] = useState<{ name: string; stock: number; min_stock: number; unit: string }[]>([]);
    const lowStockCount = lowStockItems.length;
    React.useEffect(() => {
        if (isInvu) {
            setLowStockItems([]);
            return;
        }
        const loadLowStock = async () => {
            try {
                const { getIngredients } = await import('../services/ingredients');
                const ings = await getIngredients();
                setLowStockItems(ings
                    .filter(ing => (ing.min_stock || 0) > 0 && (ing.stock || 0) <= (ing.min_stock || 0))
                    .map(ing => ({ name: ing.name, stock: ing.stock || 0, min_stock: ing.min_stock || 0, unit: ing.unit })));
            } catch (e) {
                console.error(e);
            }
        };
        loadLowStock();
    }, [activeClient?.id, isInvu]);

    React.useEffect(() => {
        const loadSettings = async () => {
            try {
                const { getSettings } = await import('../services/settings');
                const data = await getSettings();
                setAppSettings({
                    chef_name: data.chef_name,
                    restaurant_name: data.restaurant_name
                });
            } catch (e) {
                console.error(e);
            }
        };
        loadSettings();
    }, [activeClient?.id]);

    // Keep the UI language in sync with the active client
    React.useEffect(() => {
        if (activeClient?.language && activeClient.language !== language) {
            setLanguage(activeClient.language);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeClient?.language]);

    const [changePasswordOpen, setChangePasswordOpen] = useState(false);

    // /nueva-contrasena con una sesión normal manda acá pidiendo la actual.
    React.useEffect(() => {
        const state = location.state as { openChangePassword?: boolean } | null;
        if (state?.openChangePassword) {
            setChangePasswordOpen(true);
            navigate(location.pathname, { replace: true, state: {} });
        }
    }, [location, navigate]);

    if (clientLoading || accessLoading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
                <Spin size="large" />
            </div>
        );
    }

    // No se pudo conectar y no hay restaurante: aviso con Reintentar y Salir,
    // ANTES de "sin acceso" y para todos los roles.
    if (clientError && !activeClient) {
        return (
            <ConnectionError
                onRetry={async () => {
                    await refreshClients();
                }}
                onSignOut={async () => {
                    await signOut();
                    navigate('/login');
                }}
            />
        );
    }

    // Cuenta sin rol válido o sin restaurante asignado (no consultor).
    if (session && (!session.user.role || (session.user.role !== 'consultant' && !activeClient))) {
        return (
            <AccountNoAccess
                onSignOut={async () => {
                    await signOut();
                    navigate('/login');
                }}
            />
        );
    }

    const menuItems: MenuProps['items'] = [];
    const sections = groupNavOptions(visibleOptions);
    for (const section of sections) {
        if (section.group === 'main') {
            for (const option of section.options) {
                menuItems.push({
                    key: option.path,
                    icon: option.icon,
                    label: t(option.labelKey),
                });
                if (option.path === '/clients') {
                    menuItems.push({ type: 'divider' });
                }
            }
            continue;
        }

        const optionItems: MenuProps['items'] = section.options.map(option => ({
            key: option.path,
            icon: option.icon,
            label: t(option.labelKey),
        }));
        if (section.labelKey) {
            menuItems.push({
                key: `group-${section.group}`,
                type: 'group',
                label: t(section.labelKey),
                children: optionItems,
            });
        } else {
            menuItems.push(...optionItems);
        }
    }

    const userMenuItems: MenuProps['items'] = [
        {
            key: 'role',
            label: (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <Text style={{ fontSize: 13, fontWeight: 600, color: '#111827' }}>{userDisplayName}</Text>
                    <Text style={{ fontSize: 13, color: '#6B7280' }}>{currentUser?.email}</Text>
                </div>
            ),
            disabled: true,
        },
        { type: 'divider' },
        {
            key: 'changePassword',
            icon: <LockOutlined />,
            label: t('auth.password.changeTitle'),
            onClick: () => setChangePasswordOpen(true),
        },
        {
            key: 'logout',
            icon: <LogoutOutlined />,
            label: t('auth.signOut'),
            onClick: async () => {
                await signOut();
                navigate('/login');
            },
        },
    ];

    return (
        <Layout style={{ minHeight: '100vh', paddingBottom: isMobile ? 64 : 0 }}>
            {!isMobile && (
                <Sider
                    trigger={null}
                    collapsible
                    collapsed={collapsed}
                    width={260}
                    theme="dark"
                    style={{
                        background: '#001529', // Force dark navy background separate from theme token 
                        boxShadow: '1px 0 0 0 rgba(0, 0, 0, 0.1)',
                        zIndex: 10,
                        position: 'fixed',
                        height: '100vh',
                        left: 0,
                        top: 0,
                        overflow: 'hidden',
                    }}
                    className="shadow-lg"
                >
                    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                        <div style={{ padding: '24px 24px', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                            <div style={{
                                width: 32,
                                height: 32,
                                background: token.colorPrimary,
                                borderRadius: 8,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'white',
                                fontWeight: 'bold'
                            }}>
                                S
                            </div>
                            {!collapsed && (
                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    <Text style={{ color: 'white', fontSize: 18, fontWeight: 700, fontFamily: 'Inter', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                        SiwaFood
                                    </Text>
                                    <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, lineHeight: 1.2 }}>
                                        {t('brand.tagline')}
                                    </Text>
                                </div>
                            )}
                        </div>
                        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
                            <Menu
                                theme="dark"
                                mode="inline"
                                selectedKeys={selectedKeys}
                                items={menuItems}
                                onClick={({ key }) => guardLeave(() => navigate(key))}
                                style={{ background: 'transparent', borderRight: 0, padding: '0 12px' }}
                            />
                        </div>

                        {/* User Profile at Bottom of Sider */}
                        <div style={{ flexShrink: 0, padding: '12px 24px 24px' }}>
                            {!collapsed ? (
                                <Dropdown
                                    trigger={['click']}
                                    placement="topLeft"
                                    menu={{ items: userMenuItems }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'rgba(255,255,255,0.65)', cursor: 'pointer', padding: 8, borderRadius: 10 }}>
                                        <Avatar style={{ backgroundColor: token.colorPrimary }}>
                                            {userDisplayName.charAt(0).toUpperCase() || <UserOutlined />}
                                        </Avatar>
                                        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                                            <Text style={{ color: 'white', fontWeight: 500, fontSize: 13 }} ellipsis>
                                                {userDisplayName || '—'}
                                            </Text>
                                            <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13 }}>
                                                {roleLabel}
                                            </Text>
                                        </div>
                                        <LogoutOutlined style={{ color: 'rgba(255,255,255,0.45)' }} />
                                    </div>
                                </Dropdown>
                            ) : (
                                <Dropdown
                                    trigger={['click']}
                                    placement="topLeft"
                                    menu={{ items: userMenuItems }}
                                >
                                    <div style={{ textAlign: 'center', cursor: 'pointer' }}>
                                        <Avatar style={{ backgroundColor: token.colorPrimary }}>
                                            {userDisplayName.charAt(0).toUpperCase() || <UserOutlined />}
                                        </Avatar>
                                    </div>
                                </Dropdown>
                            )}
                        </div>
                    </div>
                </Sider>
            )}

            <Layout style={{ marginLeft: !isMobile ? (collapsed ? 80 : 260) : 0, transition: 'margin-left 0.2s' }}>
                <Header style={{
                    padding: '0 24px',
                    background: isMobile ? 'white' : token.colorBgContainer,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.03)',
                    height: 64
                }}>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                        {!isMobile && (
                            <Button
                                type="text"
                                aria-label={collapsed ? t('a11y.expandMenu') : t('a11y.collapseMenu')}
                                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                                onClick={() => setCollapsed(!collapsed)}
                                style={{
                                    fontSize: '16px',
                                    width: 48,
                                    height: 48,
                                }}
                            />
                        )}
                        {isMobile && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <div style={{
                                    width: 32,
                                    height: 32,
                                    background: token.colorPrimary,
                                    borderRadius: 6,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'white',
                                    fontWeight: 'bold',
                                    fontSize: 16
                                }}>
                                    S
                                </div>
                                <Text strong style={{ fontSize: 18, letterSpacing: '-0.02em', color: '#111827' }}>
                                    SiwaFood
                                </Text>
                            </div>
                        )}

                        {!isMobile && (
                            <Text style={{ marginLeft: 16, color: token.colorTextSecondary }}>
                                {groupLabelKey && <>{t(groupLabelKey)}  /  </>}
                                <Text strong style={{ color: token.colorText }}>{t(sectionLabelKey)}</Text>
                            </Text>
                        )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                        {!isMobile && isConsultant && (
                            <Dropdown
                                trigger={['click']}
                                placement="bottomRight"
                                menu={{
                                    items: clients.map(c => ({
                                        key: c.id,
                                        icon: <BankOutlined />,
                                        label: c.name,
                                        disabled: c.id === activeClient?.id,
                                    })),
                                    onClick: ({ key }) => selectClient(key),
                                    style: { maxHeight: 400, overflow: 'auto' }
                                }}
                            >
                                <Button
                                    icon={<BankOutlined />}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8,
                                        height: 36,
                                        borderRadius: 10,
                                        fontWeight: 600,
                                        borderColor: '#E5E7EB',
                                        background: '#F9FAFB',
                                        color: '#111827',
                                        maxWidth: 220
                                    }}
                                >
                                    <Text ellipsis style={{ maxWidth: 150, fontSize: 14, fontWeight: 600 }}>
                                        {activeClient?.name || appSettings.restaurant_name}
                                    </Text>
                                </Button>
                            </Dropdown>
                        )}
                        {!isInvu && (
                            <Dropdown
                                trigger={['click']}
                                placement="bottomRight"
                                dropdownRender={() => (
                                    <div style={{ background: 'white', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', width: 320, padding: 0, overflow: 'hidden' }}>
                                        <div style={{ padding: '12px 16px', borderBottom: '1px solid #f0f0f0', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span>{t('notif.title')}</span>
                                            <Badge count={lowStockCount} style={{ backgroundColor: '#EF4444' }} />
                                        </div>
                                        <List
                                            itemLayout="horizontal"
                                            dataSource={[
                                                ...lowStockItems.slice(0, 5).map(ing => ({
                                                    title: ing.name,
                                                    desc: `${t('dash.stock_alert')} ${ing.stock} ${ing.unit}`,
                                                    time: ing.min_stock > 0 ? `${t('dash.min')} ${ing.min_stock}` : '',
                                                    color: '#EF4444'
                                                })),
                                                { title: t('notif.feature.title'), desc: t('notif.feature.desc'), time: '1 hr', color: '#10B981' }
                                            ]}
                                            renderItem={(item, index) => (
                                                <List.Item style={{ padding: '12px 16px', cursor: 'pointer', borderBottom: index === 0 ? '1px solid #f9fafb' : 'none' }}>
                                                    <List.Item.Meta
                                                        avatar={<div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: item.color, marginTop: 6 }} />}
                                                        title={<span style={{ fontSize: 13, fontWeight: 600 }}>{item.title}</span>}
                                                        description={
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                                                <span style={{ fontSize: 13, lineHeight: 1.3 }}>{item.desc}</span>
                                                                <span style={{ fontSize: 12, color: '#9CA3AF' }}>{item.time} {t('notif.ago')}</span>
                                                            </div>
                                                        }
                                                    />
                                                </List.Item>
                                            )}
                                        />
                                        <div style={{ padding: '12px 16px', borderTop: '1px solid #f0f0f0', textAlign: 'center', color: token.colorPrimary, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                                            {t('notif.viewAll')}
                                        </div>
                                    </div>
                                )}
                            >
                                <Button type="text" aria-label={t('a11y.notifications')} style={{ position: 'relative', cursor: 'pointer', height: 48, width: 48 }}>
                                    <BellOutlined style={{ fontSize: 20, color: '#4B5563' }} />
                                    {lowStockCount > 0 && (
                                        <div data-testid="low-stock-dot" style={{ position: 'absolute', top: 8, right: 10, width: 8, height: 8, background: '#EF4444', borderRadius: '50%', border: '2px solid white' }}></div>
                                    )}
                                </Button>
                            </Dropdown>
                        )}
                    </div>
                </Header>
                <Content
                    style={{
                        margin: isMobile ? '16px 16px' : '24px 24px',
                        minHeight: 280,
                    }}
                >
                    <div key={activeClient?.id || 'no-client'}>
                        <Outlet />
                    </div>
                </Content>
            </Layout>

            {isMobile && <MobileNav />}
            {leaveHolder}

            <ChangePasswordModal
                open={changePasswordOpen}
                onClose={() => setChangePasswordOpen(false)}
            />


        </Layout>
    );
};

export default MainLayout;
