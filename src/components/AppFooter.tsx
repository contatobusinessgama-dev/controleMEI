import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { AdminLoginModal } from './AdminLoginModal';

export function AppFooter({ className = '' }: { className?: string }) {
  const [adminOpen, setAdminOpen] = useState(false);

  return (
    <>
      <footer
        className={`w-full border-t border-slate-200/70 dark:border-slate-800/60 bg-slate-50/70 dark:bg-[#0B0F14]/70 py-3 px-4 ${className}`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
            Gestor MEI ·{' '}
            <span className="font-medium text-slate-500 dark:text-slate-400">
              Serviços Gama
            </span>
          </p>

          <button
            type="button"
            onClick={() => setAdminOpen(true)}
            aria-label="Abrir acesso ao Painel Adm"
            className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="h-3 w-3" />
            <span>Painel Adm</span>
          </button>
        </div>
      </footer>

      <AdminLoginModal open={adminOpen} onClose={() => setAdminOpen(false)} />
    </>
  );
}
