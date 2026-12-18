import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import {
  BusinessProfileProvider,
  useBusinessProfile,
} from './contexts/BusinessProfileContext';
import { AppShell } from './components/AppShell';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { NfsePage } from './pages/NfsePage';
import { DasPage } from './pages/DasPage';
import { QuotesPage } from './pages/QuotesPage';
import { ProfilePage } from './pages/ProfilePage';
import { PaymentPage } from './pages/PaymentPage';
import { AdminPage } from './pages/AdminPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function FullScreenLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0F14]">
      <div className="space-y-3 text-center">
        <div className="h-10 w-10 mx-auto rounded-xl border-2 border-emerald-500 border-t-transparent animate-spin" />
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Carregando painel MEI...
        </p>
      </div>
    </div>
  );
}

function AuthenticatedRoutes() {
  const { isLoading, isAccountActive, isAdmin } = useBusinessProfile();

  if (isLoading) {
    return <FullScreenLoader />;
  }

  return (
    <Routes>
      <Route
        path="/admin"
        element={isAdmin ? <AdminPage /> : <Navigate to="/" replace />}
      />
      <Route
        path="/pagamento"
        element={isAccountActive ? <Navigate to="/" replace /> : <PaymentPage />}
      />
      <Route
        element={
          isAccountActive || isAdmin ? (
            <AppShell />
          ) : (
            <Navigate to="/pagamento" replace />
          )
        }
      >
        <Route path="/" element={<HomePage />} />
        <Route path="/nfse" element={<NfsePage />} />
        <Route path="/das" element={<DasPage />} />
        <Route path="/orcamentos" element={<QuotesPage />} />
        <Route path="/perfil" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function ProtectedRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <BusinessProfileProvider>
      <AuthenticatedRoutes />
    </BusinessProfileProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <ProtectedRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
