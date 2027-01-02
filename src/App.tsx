import React, { lazy, Suspense, useMemo } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { ConfigProvider, Result, Spin, Typography } from 'antd';
import MainLayout from './layouts/MainLayout';
import ConnectionError from './components/auth/ConnectionError';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { ClientProvider, useClient } from './contexts/ClientContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SectionAccessProvider } from './contexts/SectionAccessContext';
import { useTouchScreen } from './hooks/useTouchScreen';
import { buildAppTheme } from './theme/appTheme';
import { useNavigationState } from './hooks/useNavigationState';
import { getFirstVisibleNavPath, getHomePath } from './config/navigation';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Recipes = lazy(() => import('./pages/Recipes'));
const RecipeDetail = lazy(() => import('./pages/RecipeDetail'));
const Profitability = lazy(() => import('./pages/Profitability'));
const Settings = lazy(() => import('./pages/Settings'));
const Clients = lazy(() => import('./pages/Clients'));
const Login = lazy(() => import('./pages/Login'));
const NewPassword = lazy(() => import('./pages/NewPassword'));
const Pos = lazy(() => import('./pages/Pos'));
const Today = lazy(() => import('./pages/Today'));
const Operation = lazy(() => import('./pages/Operation'));
const Results = lazy(() => import('./pages/Results'));
const Allies = lazy(() => import('./pages/Allies'));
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
const Waste = lazy(() => import('./pages/Waste'));
const Closings = lazy(() => import('./pages/Closings'));
const Commissions = lazy(() => import('./pages/Commissions'));
const Payables = lazy(() => import('./pages/Payables'));
const StockCount = lazy(() => import('./pages/StockCount'));
const MyPayslips = lazy(() => import('./pages/MyPayslips'));

const { Text } = Typography;

const FullPageLoading: React.FC = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
    <Spin size="large" />
  </div>
);

const PageLoading: React.FC = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300 }}>
    <Spin size="large" />
  </div>
);

const NoAccess: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div style={{ padding: 24 }}>
      <Result
        status="403"
        title={t('access.noAccessTitle')}
        subTitle={<Text type="secondary">{t('access.noAccessDescription')}</Text>}
      />
    </div>
  );
};

/** Espera a que carguen clientes y accesos antes de mostrar o redirigir secciones. */
const useRouteAccessReady = () => {
  const { loading: clientLoading, error: clientError, activeClient } = useClient();
  const nav = useNavigationState();
  return {
    ...nav,
    clientError,
    hasClient: Boolean(activeClient),
    ready: !clientLoading && !nav.accessLoading,
  };
};

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <FullPageLoading />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const PublicOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading, signOut } = useAuth();
  const { refresh: refreshClients } = useClient();
  const navigate = useNavigate();
  const { ready, role, visibleOptions, isInvu, clientError, hasClient } = useRouteAccessReady();

  if (loading) {
    return <FullPageLoading />;
  }

  if (isAuthenticated) {
    // Con error de conexión no se redirige ni se muestra "sin acceso":
    // se ofrece Reintentar o Salir, igual que en el layout principal.
    if (clientError && !hasClient) {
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
    if (!ready) return <FullPageLoading />;
    const home = getHomePath(role, visibleOptions, isInvu) ?? getFirstVisibleNavPath(visibleOptions);
    if (!home) return <NoAccess />;
    return <Navigate to={home} replace />;
  }

  return <>{children}</>;
};

const HomeRedirect: React.FC = () => {
  const { ready, role, visibleOptions, isInvu, clientError, hasClient } = useRouteAccessReady();

  // Con error de conexión no se redirige ni se muestra "sin acceso".
  if (clientError && !hasClient) return <PageLoading />;
  if (!ready) return <PageLoading />;

  const home = getHomePath(role, visibleOptions, isInvu) ?? getFirstVisibleNavPath(visibleOptions);
  if (!home) return <NoAccess />;
  return <Navigate to={home} replace />;
};

const NavGuard: React.FC<{ navPath: string; children: React.ReactNode }> = ({ navPath, children }) => {
  const { ready, role, visibleOptions, isInvu, clientError, hasClient } = useRouteAccessReady();

  // Con error de conexión no se redirige ni se muestra "sin acceso".
  if (clientError && !hasClient) return <PageLoading />;
  if (!ready) return <PageLoading />;
  if (visibleOptions.length === 0) return <NoAccess />;

  const isVisible = visibleOptions.some(option => option.path === navPath);
  if (isVisible) return <>{children}</>;

  const fallback = getHomePath(role, visibleOptions, isInvu) ?? getFirstVisibleNavPath(visibleOptions);
  if (!fallback) return <NoAccess />;
  return <Navigate to={fallback} replace />;
};

const App: React.FC = () => {
  const touch = useTouchScreen();
  const theme = useMemo(() => buildAppTheme(touch), [touch]);
  return (
    <LanguageProvider>
      <AuthProvider>
        <ClientProvider>
          <SectionAccessProvider>
            <ConfigProvider
              theme={theme}
              // Sin desenfoque de fondo: en tableta es lento.
              modal={{ mask: { blur: false } }}
              drawer={{ mask: { blur: false } }}
            >
              <Router>
                <Suspense fallback={<PageLoading />}>
                  <Routes>
                    <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
                    <Route path="/nueva-contrasena" element={<NewPassword />} />
                    <Route path="/" element={<RequireAuth><MainLayout /></RequireAuth>}>
                      <Route index element={<HomeRedirect />} />
                      <Route path="clients" element={<NavGuard navPath="/clients"><Clients /></NavGuard>} />
                      <Route path="dashboard" element={<NavGuard navPath="/dashboard"><Dashboard /></NavGuard>} />
                      <Route path="pos" element={<NavGuard navPath="/pos"><Pos /></NavGuard>} />
                      <Route path="inventory" element={<NavGuard navPath="/inventory"><Inventory /></NavGuard>} />
                      <Route path="recipes" element={<NavGuard navPath="/recipes"><Recipes /></NavGuard>} />
                      <Route path="recipes/new" element={<NavGuard navPath="/recipes"><RecipeDetail /></NavGuard>} />
                      <Route path="recipes/:id" element={<NavGuard navPath="/recipes"><RecipeDetail /></NavGuard>} />
                      <Route path="profitability" element={<NavGuard navPath="/profitability"><Profitability /></NavGuard>} />
                      <Route path="hoy" element={<NavGuard navPath="/hoy"><Today /></NavGuard>} />
                      <Route path="resultados" element={<NavGuard navPath="/resultados"><Results /></NavGuard>} />
                      <Route path="aliados" element={<NavGuard navPath="/aliados"><Allies /></NavGuard>} />
                      <Route path="operation" element={<NavGuard navPath="/operation"><Operation /></NavGuard>} />
                      <Route path="personal" element={<NavGuard navPath="/personal"><Personal /></NavGuard>} />
                      <Route path="horarios" element={<NavGuard navPath="/horarios"><Schedules /></NavGuard>} />
                      <Route path="mi-horario" element={<NavGuard navPath="/mi-horario"><MySchedule /></NavGuard>} />
                      <Route path="reloj" element={<NavGuard navPath="/reloj"><Clock /></NavGuard>} />
                      <Route path="servicio" element={<NavGuard navPath="/servicio"><Service /></NavGuard>} />
                      <Route path="planilla" element={<NavGuard navPath="/planilla"><Payroll /></NavGuard>} />
                      <Route path="aguinaldo" element={<NavGuard navPath="/aguinaldo"><Aguinaldo /></NavGuard>} />
                      <Route path="liquidaciones" element={<NavGuard navPath="/liquidaciones"><Settlements /></NavGuard>} />
                      <Route path="cuentas-personales" element={<NavGuard navPath="/cuentas-personales"><PersonalAccounts /></NavGuard>} />
                      <Route path="ccss" element={<NavGuard navPath="/ccss"><CcssReport /></NavGuard>} />
                      <Route path="mermas" element={<NavGuard navPath="/mermas"><Waste /></NavGuard>} />
                      <Route path="cierres" element={<NavGuard navPath="/cierres"><Closings /></NavGuard>} />
                      <Route path="comisiones" element={<NavGuard navPath="/comisiones"><Commissions /></NavGuard>} />
                      <Route path="por-pagar" element={<NavGuard navPath="/por-pagar"><Payables /></NavGuard>} />
                      <Route path="conteo" element={<NavGuard navPath="/conteo"><StockCount /></NavGuard>} />
                      <Route path="mis-boletas" element={<NavGuard navPath="/mis-boletas"><MyPayslips /></NavGuard>} />
                      <Route path="settings" element={<NavGuard navPath="/settings"><Settings /></NavGuard>} />
                      <Route path="*" element={<HomeRedirect />} />
                    </Route>
                  </Routes>
                </Suspense>
              </Router>
            </ConfigProvider>
          </SectionAccessProvider>
        </ClientProvider>
      </AuthProvider>
    </LanguageProvider>
  );
};

export default App;
