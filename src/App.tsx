import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import MainLayout from './layouts/MainLayout';
import { LanguageProvider } from './contexts/LanguageContext';
import { ClientProvider } from './contexts/ClientContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Recipes = lazy(() => import('./pages/Recipes'));
const RecipeDetail = lazy(() => import('./pages/RecipeDetail'));
const Profitability = lazy(() => import('./pages/Profitability'));
const Settings = lazy(() => import('./pages/Settings'));
const Clients = lazy(() => import('./pages/Clients'));
const Login = lazy(() => import('./pages/Login'));
const Pos = lazy(() => import('./pages/Pos'));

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
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/clients" replace />;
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
                    <Route index element={<Clients />} />
                    <Route path="clients" element={<Clients />} />
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="pos" element={<Pos />} />
                    <Route path="inventory" element={<Inventory />} />
                    <Route path="recipes" element={<Recipes />} />
                    <Route path="recipes/new" element={<RecipeDetail />} />
                    <Route path="recipes/:id" element={<RecipeDetail />} />
                    <Route path="profitability" element={<Profitability />} />
                    <Route path="settings" element={<Settings />} />
                    <Route path="*" element={<Navigate to="/clients" replace />} />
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
