import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../../contexts/LanguageContext';
import { useCan } from '../../hooks/useCan';
import { useModules } from '../../hooks/useModules';
import {
    AppstoreOutlined,
    ContainerOutlined,
    ExperimentOutlined,
    LineChartOutlined,
    UserOutlined,
    TeamOutlined,
    ShopOutlined,
    ThunderboltOutlined,
    CalendarOutlined,
    ClockCircleOutlined,
    IdcardOutlined,
    PercentageOutlined,
    AccountBookOutlined,
    GiftOutlined,
    SolutionOutlined,
    WalletOutlined,
    FileDoneOutlined,
    FileTextOutlined
} from '@ant-design/icons';
import { theme } from 'antd';

const MobileNav: React.FC = () => {
    const location = useLocation();
    const { token } = theme.useToken();
    const { t } = useLanguage();
    const { can } = useCan();
    const { isEnabled } = useModules();

    const navItems = [
        ...(can('clients.manage')
            ? [{ key: '/clients', icon: <TeamOutlined />, label: t('nav.clients') }]
            : []),
        ...(can('dashboard.view')
            ? [{ key: '/dashboard', icon: <AppstoreOutlined />, label: t('nav.dashboard') }]
            : []),
        ...(isEnabled('pos') && can('pos.use')
            ? [{ key: '/pos', icon: <ShopOutlined />, label: t('nav.pos') }]
            : []),
        ...(isEnabled('inventory') && can('inventory.view')
            ? [{ key: '/inventory', icon: <ContainerOutlined />, label: t('nav.inventory') }]
            : []),
        ...(isEnabled('recipes') && can('recipes.view')
            ? [{ key: '/recipes', icon: <ExperimentOutlined />, label: t('nav.recipes') }]
            : []),
        ...(isEnabled('profitability') && can('profitability.view')
            ? [{ key: '/profitability', icon: <LineChartOutlined />, label: t('nav.profitability') }]
            : []),
        ...(isEnabled('operation') && can('operation.view')
            ? [{ key: '/operation', icon: <ThunderboltOutlined />, label: t('nav.operation') }]
            : []),
        ...(isEnabled('operation') && can('personal.view')
            ? [{ key: '/personal', icon: <IdcardOutlined />, label: t('nav.personal') }]
            : []),
        ...(isEnabled('operation') && can('schedules.edit')
            ? [{ key: '/horarios', icon: <CalendarOutlined />, label: t('nav.schedules') }]
            : []),
        ...(isEnabled('operation') && can('schedules.view') && !can('schedules.edit')
            ? [{ key: '/mi-horario', icon: <CalendarOutlined />, label: t('nav.mySchedule') }]
            : []),
        ...(isEnabled('operation') && can('clock.view')
            ? [{ key: '/reloj', icon: <ClockCircleOutlined />, label: t('nav.clock') }]
            : []),
        ...(isEnabled('operation') && can('service.view')
            ? [{ key: '/servicio', icon: <PercentageOutlined />, label: t('nav.service') }]
            : []),
        ...(isEnabled('operation') && can('payroll.view')
            ? [{ key: '/planilla', icon: <AccountBookOutlined />, label: t('nav.payroll') }]
            : []),
        ...(isEnabled('operation') && can('aguinaldo.view')
            ? [{ key: '/aguinaldo', icon: <GiftOutlined />, label: t('nav.aguinaldo') }]
            : []),
        ...(isEnabled('operation') && can('settlements.view')
            ? [{ key: '/liquidaciones', icon: <SolutionOutlined />, label: t('nav.settlements') }]
            : []),
        ...(isEnabled('operation') && can('personalAccounts.view')
            ? [{ key: '/cuentas-personales', icon: <WalletOutlined />, label: t('nav.personalAccounts') }]
            : []),
        ...(isEnabled('operation') && can('ccss.view')
            ? [{ key: '/ccss', icon: <FileDoneOutlined />, label: t('nav.ccss') }]
            : []),
        ...(isEnabled('operation') && can('payslips.view') && !can('payroll.view')
            ? [{ key: '/mis-boletas', icon: <FileTextOutlined />, label: t('nav.myPayslips') }]
            : []),
        ...(can('settings.manage')
            ? [{ key: '/settings', icon: <UserOutlined />, label: t('nav.settings') }]
            : []),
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
            overflowX: 'auto',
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
                            flex: '1 0 58px',
                            minWidth: 58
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
