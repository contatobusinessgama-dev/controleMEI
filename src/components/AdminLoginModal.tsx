import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { isBootstrappedAdminEmail } from '../contexts/BusinessProfileContext';

const ADMIN_EMAIL =
  import.meta.env.VITE_ADMIN_EMAIL || 'daniel.gama2356@icloud.com';

interface AdminLoginModalProps {
  open: boolean;
  onClose: () => void;
}

export function AdminLoginModal({ open, onClose }: AdminLoginModalProps) {
  const { signInWithPassword, signOut } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setPassword('');
      setErrorMsg(null);
      setShowPassword(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !password) return;

    setErrorMsg(null);
    setSubmitting(true);

    try {
      const { user: loggedUser, error } = await signInWithPassword(
        ADMIN_EMAIL,
        password
      );

      if (error || !loggedUser) {
        setPassword('');
        setErrorMsg('Senha incorreta. Tente novamente.');
        return;
      }

      let isRoleAdmin = isBootstrappedAdminEmail(loggedUser.email);
      try {
        const snap = await getDoc(doc(db, 'users', loggedUser.uid, 'profile', 'main'));
        if (snap.exists() && snap.data().role === 'admin') {
          isRoleAdmin = true;
        }
      } catch {
        // Ignore read check fallback
      }

      if (!isRoleAdmin) {
        await signOut();
        setPassword('');
        setErrorMsg('Acesso não autorizado.');
        return;
      }

      onClose();
      navigate('/admin', { replace: true });
    } catch {
      setPassword('');
      setErrorMsg('Senha incorreta. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Lock className="h-4 w-4" />
            </div>
            <h2
              id="admin-modal-title"
              className="font-display text-base font-semibold text-slate-900 dark:text-white"
            >
              Acesso Administrativo
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="admin-password-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Senha de acesso
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="admin-password-input"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite a senha"
                className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <p className="text-xs font-medium text-rose-500">{errorMsg}</p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !password}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Verificando...</span>
              </>
            ) : (
              <span>Entrar</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
