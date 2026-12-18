import React from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  FileText,
  CalendarCheck2,
  FileSpreadsheet,
  Building2,
  LogOut,
  Briefcase,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useBusinessProfile } from '../contexts/BusinessProfileContext';
import { getCompanyDisplayName } from '../utils/br';
import { AppFooter } from './AppFooter';

const NAV_ITEMS = [
  {
    to: '/',
    label: 'Início',
    mobileLabel: 'Início',
    icon: Home,
    end: true,
  },
  {
    to: '/nfse',
    label: 'Emissão de NFS-e',
    mobileLabel: 'NFS-e',
    icon: FileText,
    end: false,
  },
  {
    to: '/das',
    label: 'Gestão de DAS',
    mobileLabel: 'DAS',
    icon: CalendarCheck2,
    end: false,
  },
  {
    to: '/orcamentos',
    label: 'Orçamentos Inteligentes',
    mobileLabel: 'Orçam.',
    icon: FileSpreadsheet,
    end: false,
  },
  {
    to: '/perfil',
    label: 'Perfil',
    mobileLabel: 'Perfil',
    icon: Building2,
    end: false,
  },
] as const;

const PAGE_TITLES: Record<string, string> = {
  '/': 'Início',
  '/nfse': 'Emissão de NFS-e',
  '/das': 'Gestão de DAS',
  '/orcamentos': 'Orçamentos Inteligentes',
  '/perfil': 'Perfil da Empresa',
};

export function AppShell() {
  const { user, signOut } = useAuth();
  const { profile, isAdmin, isLoading } = useBusinessProfile();
  const location = useLocation();
  const navigate = useNavigate();

  const brandName = profile?.app_title?.trim() || 'Gestor MEI';
  const companySub = getCompanyDisplayName(profile);
  const currentTitle = PAGE_TITLES[location.pathname] ?? brandName;
  const isSubPage = location.pathname !== '/';

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row overflow-x-hidden">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0F151D] z-30">
        <Link
          to="/"
          className="px-5 py-5 border-b border-slate-200 dark:border-slate-800/80 flex items-center gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
        >
          {isLoading ? (
            <div className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse shrink-0" />
          ) : profile?.logo_url ? (
            <img
              src={profile.logo_url}
              alt={brandName}
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-xl object-contain bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 shrink-0"
            />
          ) : (
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Briefcase className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            {isLoading ? (
              <div className="space-y-1.5">
                <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              </div>
            ) : (
              <>
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {brandName}
                </p>
                {companySub !== brandName ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {companySub}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Painel MEI
                  </p>
                )}
              </>
            )}
          </div>
        </Link>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`
                }
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}

          {isAdmin ? (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `mt-3 flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 border border-transparent'
                }`
              }
            >
              <ShieldCheck className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">Painel Adm</span>
            </NavLink>
          ) : null}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800/80 space-y-2.5">
          <div className="px-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 border border-slate-200 dark:border-slate-800 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Top Header (<= 56px to respect 15% mobile sticky cap) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-3.5 bg-white/95 dark:bg-[#0F151D]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {isSubPage ? (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Retornar"
              className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#131B24] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar</span>
            </button>
          ) : (
            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              {profile?.logo_url ? (
                <img
                  src={profile.logo_url}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-lg object-contain bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-0.5 shrink-0"
                />
              ) : (
                <div className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Briefcase className="h-4 w-4" />
                </div>
              )}
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate whitespace-nowrap">
                {brandName}
              </span>
            </Link>
          )}
        </div>

        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate whitespace-nowrap">
          {currentTitle}
        </span>
      </header>

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-24 lg:pb-0">
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-8 space-y-5">
          {isSubPage ? (
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#131B24] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4 text-emerald-500" />
                <span>Retornar</span>
              </button>

              <nav
                aria-label="Breadcrumb"
                className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate"
              >
                <Link
                  to="/"
                  className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                >
                  Início
                </Link>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                  {currentTitle}
                </span>
              </nav>
            </div>
          ) : null}

          <Outlet />
        </main>

        <AppFooter className="mt-auto" />
      </div>

      {/* Mobile Bottom Tab Bar (5 items, >= 44px touch targets) */}
      <nav
        aria-label="Navegação inferior"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0F151D]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800/80 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `min-h-[44px] flex flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-5 w-5 transition-transform ${
                        isActive ? 'scale-105' : ''
                      }`}
                    />
                    <span className="truncate max-w-full">{item.mobileLabel}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
