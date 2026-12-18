import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { AdminLoginModal } from './AdminLoginModal';

export function AppFooter({ className = '' }: { className?: string }) {
  const [adminOpen, setAdminOpen] = useState(false);

  return (
    <>
      <footer
        className={`border-t border-slate-200/80 dark:border-slate-800/70 py-4 px-4 text-xs text-slate-500 dark:text-slate-400 ${className}`}
      >
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="text-center sm:text-left">
            Gestor MEI · Operado por{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Serviços Gama
            </span>
          </p>

          <button
            type="button"
            onClick={() => setAdminOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Painel Adm</span>
          </button>
        </div>
      </footer>

      <AdminLoginModal open={adminOpen} onClose={() => setAdminOpen(false)} />
    </>
  );
}
