import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../../contexts/LanguageContext';
import {
    AppstoreOutlined,
    ContainerOutlined,
    ExperimentOutlined,
    LineChartOutlined,
    UserOutlined,
    TeamOutlined,
    ShopOutlined
} from '@ant-design/icons';
import { theme } from 'antd';

const MobileNav: React.FC = () => {
    const location = useLocation();
    const { token } = theme.useToken();
    const { t } = useLanguage();

    const navItems = [
        { key: '/clients', icon: <TeamOutlined />, label: t('nav.clients') },
        { key: '/dashboard', icon: <AppstoreOutlined />, label: t('nav.dashboard') },
        { key: '/pos', icon: <ShopOutlined />, label: t('nav.pos') },
        { key: '/inventory', icon: <ContainerOutlined />, label: t('nav.inventory') },
        { key: '/recipes', icon: <ExperimentOutlined />, label: t('nav.recipes') },
        { key: '/profitability', icon: <LineChartOutlined />, label: t('nav.profitability') },
        { key: '/settings', icon: <UserOutlined />, label: t('nav.settings') }
    ];

    return (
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
            alignItems: 'center',
            zIndex: 1000,
            boxShadow: '0 -1px 3px rgba(0,0,0,0.05)'
        }}>
            {navItems.map(item => {
                const isActive = location.pathname === item.key;
                return (
                    <Link
                        key={item.key}
                        to={item.key}
                        aria-current={isActive ? 'page' : undefined}
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isActive ? token.colorPrimary : '#9CA3AF',
                            textDecoration: 'none',
                            width: '14.28%'
                        }}
                    >
                        <div style={{ fontSize: 20, marginBottom: 2 }}>{item.icon}</div>
                        <div style={{ fontSize: 10, fontWeight: isActive ? 600 : 400 }}>{item.label}</div>
                    </Link>
                );
            })}
        </nav>
    );
};

export default MobileNav;
