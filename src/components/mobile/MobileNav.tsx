import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button, Drawer, Select, theme } from 'antd';
import {
    AppstoreOutlined,
    CloseOutlined,
    LockOutlined,
    LogoutOutlined,
} from '@ant-design/icons';
import ChangePasswordModal from '../auth/ChangePasswordModal';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { useClient } from '../../contexts/ClientContext';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useNavigationState } from '../../hooks/useNavigationState';
import {
    findActiveNavOption,
    getMobileShortcuts,
    getOverflowNavOptions,
    groupNavOptions,
    isNavActive,
} from '../../config/navigation';

const { Option } = Select;

const MobileNav: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { token } = theme.useToken();
    const { t } = useLanguage();
    const { role, visibleOptions, accessLoading } = useNavigationState();
    const { signOut } = useAuth();
    const { clients, activeClient, selectClient, loading: clientLoading } = useClient();
    const { guardLeave, leaveHolder } = useLeaveGuard();
    const [moreOpen, setMoreOpen] = useState(false);
    const [changePasswordOpen, setChangePasswordOpen] = useState(false);

    const shortcuts = useMemo(
        () => getMobileShortcuts(visibleOptions, role),
        [visibleOptions, role]
    );
    const overflow = useMemo(
        () => getOverflowNavOptions(visibleOptions, shortcuts),
        [visibleOptions, shortcuts]
    );
    const overflowSections = useMemo(() => groupNavOptions(overflow), [overflow]);
    const overflowActive = Boolean(findActiveNavOption(location.pathname, overflow));

    const closeDrawer = () => setMoreOpen(false);

    const handleSignOut = async () => {
        await signOut();
        closeDrawer();
        navigate('/login');
    };

    // Espera restaurantes y accesos: evita mostrar un menú provisional o
    // que parpadee al cambiar de restaurante.
    if (clientLoading || accessLoading) return null;

    return (
        <>
            {leaveHolder}
            <nav style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                height: 64,
                background: 'white',
                borderTop: '1px solid #E5E7EB',
                display: 'flex',
                justifyContent: 'space-around',
                alignItems: 'stretch',
                zIndex: 1000,
                boxShadow: '0 -1px 3px rgba(0,0,0,0.05)'
            }}>
                {shortcuts.map(item => {
                    const isActive = isNavActive(location.pathname, item.path);
                    return (
                        <Link
                            key={item.path}
                            to={item.path}
                            onClick={event => {
                                event.preventDefault();
                                guardLeave(() => navigate(item.path));
                            }}
                            aria-current={isActive ? 'page' : undefined}
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 2,
                                color: isActive ? token.colorPrimary : '#6B7280',
                                textDecoration: 'none',
                                flex: '1 1 0',
                                minWidth: 0,
                                minHeight: 48,
                                padding: '4px 2px',
                            }}
                        >
                            <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>{item.icon}</span>
                            <span style={{
                                fontSize: 11,
                                lineHeight: 1.1,
                                fontWeight: isActive ? 600 : 400,
                                textAlign: 'center',
                            }}>
                                {t(item.labelKey)}
                            </span>
                        </Link>
                    );
                })}
                {overflow.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setMoreOpen(true)}
                        aria-current={overflowActive ? 'page' : undefined}
                        aria-haspopup="dialog"
                        aria-expanded={moreOpen}
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 2,
                            flex: '1 1 0',
                            minWidth: 0,
                            minHeight: 48,
                            padding: '4px 2px',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: overflowActive ? token.colorPrimary : '#6B7280',
                            fontFamily: 'inherit',
                        }}
                    >
                        <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>
                            <AppstoreOutlined />
                        </span>
                        <span style={{
                            fontSize: 11,
                            lineHeight: 1.1,
                            fontWeight: overflowActive ? 600 : 400,
                        }}>
                            {t('nav.more')}
                        </span>
                    </button>
                )}
            </nav>

            <Drawer
                open={moreOpen}
                onClose={closeDrawer}
                placement="right"
                size={300}
                closable={false}
                title={(
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>{t('nav.mobile.menu')}</span>
                        <Button
                            type="text"
                            aria-label={t('nav.mobile.close')}
                            icon={<CloseOutlined />}
                            onClick={closeDrawer}
                            style={{ minWidth: 44, minHeight: 44, height: 44, width: 44 }}
                        />
                    </div>
                )}
                destroyOnHidden
                styles={{ body: { padding: 16, display: 'flex', flexDirection: 'column', gap: 16 } }}
                footer={(
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <Button
                            block
                            size="large"
                            icon={<LockOutlined />}
                            onClick={() => {
                                closeDrawer();
                                setChangePasswordOpen(true);
                            }}
                            style={{ minHeight: 44, height: 44, fontSize: 14 }}
                        >
                            {t('auth.password.changeTitle')}
                        </Button>
                        <Button
                            block
                            size="large"
                            icon={<LogoutOutlined />}
                            onClick={() => void handleSignOut()}
                            style={{ minHeight: 44, height: 44, fontSize: 14 }}
                        >
                            {t('auth.signOut')}
                        </Button>
                    </div>
                )}
            >
                {role === 'consultant' && clients.length > 0 && (
                    <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 }}>
                            {t('nav.mobile.restaurant')}
                        </div>
                        <Select<string>
                            value={activeClient?.id}
                            onChange={async (id: string) => {
                                await selectClient(id);
                                closeDrawer();
                            }}
                            style={{ width: '100%' }}
                            size="large"
                            aria-label={t('nav.mobile.restaurant')}
                        >
                            {clients.map(client => (
                                <Option key={client.id} value={client.id}>
                                    {client.name}
                                </Option>
                            ))}
                        </Select>
                    </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {overflowSections.map(section => (
                        <div key={section.group}>
                            {section.labelKey && (
                                <div style={{
                                    fontSize: 11,
                                    fontWeight: 700,
                                    color: '#6B7280',
                                    textTransform: 'uppercase',
                                    letterSpacing: 0.4,
                                    marginBottom: 6,
                                }}>
                                    {t(section.labelKey)}
                                </div>
                            )}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {section.options.map(option => {
                                    const isActive = isNavActive(location.pathname, option.path);
                                    return (
                                        <Link
                                            key={option.path}
                                            to={option.path}
                                            onClick={closeDrawer}
                                            aria-current={isActive ? 'page' : undefined}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 12,
                                                minHeight: 44,
                                                padding: '10px 12px',
                                                borderRadius: 10,
                                                textDecoration: 'none',
                                                fontSize: 14,
                                                fontWeight: isActive ? 600 : 500,
                                                color: isActive ? token.colorPrimary : '#111827',
                                                background: isActive ? '#EFF6FF' : 'transparent',
                                            }}
                                        >
                                            <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>{option.icon}</span>
                                            <span>{t(option.labelKey)}</span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            </Drawer>
            <ChangePasswordModal
                open={changePasswordOpen}
                onClose={() => setChangePasswordOpen(false)}
            />
        </>
    );
};

export default MobileNav;
