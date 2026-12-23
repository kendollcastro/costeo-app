import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import MainLayout from './layouts/MainLayout';
import { LanguageProvider } from './contexts/LanguageContext';
import { ClientProvider, useClient } from './contexts/ClientContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { useCan } from './hooks/useCan';
import { useModules } from './hooks/useModules';
import { MODULE_PERMISSIONS, type Permission } from './domain/auth/roles';
import type { ModuleKey } from './types';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Recipes = lazy(() => import('./pages/Recipes'));
const RecipeDetail = lazy(() => import('./pages/RecipeDetail'));
const Profitability = lazy(() => import('./pages/Profitability'));
const Settings = lazy(() => import('./pages/Settings'));
const Clients = lazy(() => import('./pages/Clients'));
const Login = lazy(() => import('./pages/Login'));
const Pos = lazy(() => import('./pages/Pos'));
const Operation = lazy(() => import('./pages/Operation'));
const Personal = lazy(() => import('./pages/Personal'));
const Schedules = lazy(() => import('./pages/Schedules'));
const MySchedule = lazy(() => import('./pages/MySchedule'));
const Clock = lazy(() => import('./pages/Clock'));
const Service = lazy(() => import('./pages/Service'));
const Payroll = lazy(() => import('./pages/Payroll'));
const Aguinaldo = lazy(() => import('./pages/Aguinaldo'));
const Settlements = lazy(() => import('./pages/Settlements'));
const PersonalAccounts = lazy(() => import('./pages/PersonalAccounts'));
const CcssReport = lazy(() => import('./pages/CcssReport'));
const MyPayslips = lazy(() => import('./pages/MyPayslips'));

const PageLoading: React.FC = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300 }}>
    <Spin size="large" />
  </div>
);

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <>{children}</>;
};

const PublicOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading, role } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={role === 'consultant' ? '/clients' : '/dashboard'} replace />;
  }

  return <>{children}</>;
};

const HomeRedirect: React.FC = () => {
  const { role } = useAuth();
  return <Navigate to={role === 'consultant' ? '/clients' : '/dashboard'} replace />;
};

const PermissionGuard: React.FC<{ permission: Permission; children: React.ReactNode }> = ({ permission, children }) => {
  const { can } = useCan();
  if (!can(permission)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const ModuleGuard: React.FC<{ module: ModuleKey; children: React.ReactNode }> = ({ module, children }) => {
  const { can } = useCan();
  const { isEnabled } = useModules();
  const { loading } = useClient();

  if (loading) {
    return <PageLoading />;
  }

  if (!can(MODULE_PERMISSIONS[module]) || !isEnabled(module)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const App: React.FC = () => {
  return (
    <LanguageProvider>
      <AuthProvider>
        <ClientProvider>
          <ConfigProvider
            theme={{
              token: {
                colorPrimary: '#2563EB',
                fontFamily: 'Inter, sans-serif',
                borderRadius: 6,
              },
              components: {
                Layout: {
                  siderBg: '#001529', // Dark Sider
                  headerBg: '#ffffff',
                  bodyBg: '#f0f2f5',
                }
              }
            }}
          >
            <Router>
              <Suspense fallback={<PageLoading />}>
                <Routes>
                  <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
                  <Route path="/" element={<RequireAuth><MainLayout /></RequireAuth>}>
                    <Route index element={<HomeRedirect />} />
                    <Route path="clients" element={<PermissionGuard permission="clients.manage"><Clients /></PermissionGuard>} />
                    <Route path="dashboard" element={<ModuleGuard module="dashboard"><Dashboard /></ModuleGuard>} />
                    <Route path="pos" element={<ModuleGuard module="pos"><Pos /></ModuleGuard>} />
                    <Route path="inventory" element={<ModuleGuard module="inventory"><Inventory /></ModuleGuard>} />
                    <Route path="recipes" element={<ModuleGuard module="recipes"><Recipes /></ModuleGuard>} />
                    <Route path="recipes/new" element={<ModuleGuard module="recipes"><RecipeDetail /></ModuleGuard>} />
                    <Route path="recipes/:id" element={<ModuleGuard module="recipes"><RecipeDetail /></ModuleGuard>} />
                    <Route path="profitability" element={<ModuleGuard module="profitability"><Profitability /></ModuleGuard>} />
                    <Route path="operation" element={<ModuleGuard module="operation"><Operation /></ModuleGuard>} />
                    <Route path="personal" element={<ModuleGuard module="operation"><PermissionGuard permission="personal.view"><Personal /></PermissionGuard></ModuleGuard>} />
                    <Route path="horarios" element={<ModuleGuard module="operation"><PermissionGuard permission="schedules.edit"><Schedules /></PermissionGuard></ModuleGuard>} />
                    <Route path="mi-horario" element={<ModuleGuard module="operation"><PermissionGuard permission="schedules.view"><MySchedule /></PermissionGuard></ModuleGuard>} />
                    <Route path="reloj" element={<ModuleGuard module="operation"><PermissionGuard permission="clock.view"><Clock /></PermissionGuard></ModuleGuard>} />
                    <Route path="servicio" element={<ModuleGuard module="operation"><PermissionGuard permission="service.view"><Service /></PermissionGuard></ModuleGuard>} />
                    <Route path="planilla" element={<ModuleGuard module="operation"><PermissionGuard permission="payroll.view"><Payroll /></PermissionGuard></ModuleGuard>} />
                    <Route path="aguinaldo" element={<ModuleGuard module="operation"><PermissionGuard permission="aguinaldo.view"><Aguinaldo /></PermissionGuard></ModuleGuard>} />
                    <Route path="liquidaciones" element={<ModuleGuard module="operation"><PermissionGuard permission="settlements.view"><Settlements /></PermissionGuard></ModuleGuard>} />
                    <Route path="cuentas-personales" element={<ModuleGuard module="operation"><PermissionGuard permission="personalAccounts.view"><PersonalAccounts /></PermissionGuard></ModuleGuard>} />
                    <Route path="ccss" element={<ModuleGuard module="operation"><PermissionGuard permission="ccss.view"><CcssReport /></PermissionGuard></ModuleGuard>} />
                    <Route path="mis-boletas" element={<ModuleGuard module="operation"><PermissionGuard permission="payslips.view"><MyPayslips /></PermissionGuard></ModuleGuard>} />
                    <Route path="settings" element={<PermissionGuard permission="settings.manage"><Settings /></PermissionGuard>} />
                    <Route path="*" element={<HomeRedirect />} />
                  </Route>
                </Routes>
              </Suspense>
            </Router>
          </ConfigProvider>
        </ClientProvider>
      </AuthProvider>
    </LanguageProvider>
  );
};

export default App;
