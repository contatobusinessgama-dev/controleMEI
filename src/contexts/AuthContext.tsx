import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { useQueryClient } from '@tanstack/react-query';
import { auth, googleProvider } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  loading: boolean;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  signInWithPassword: (
    email: string,
    password: string
  ) => Promise<{ user: User | null; error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function translateFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'A janela de login foi fechada antes da conclusão.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login. Permita pop-ups para continuar.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Solicitação de login cancelada.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Falha de conexão. Verifique sua internet e tente novamente.';
  }
  return error instanceof Error ? error.message : 'Não foi possível entrar.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        queryClient.clear();
      }
    });
    return unsubscribe;
  }, [queryClient]);

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      return { error: null };
    } catch (error) {
      return { error: translateFirebaseAuthError(error) };
    }
  };

  const signInWithPassword = async (email: string, password: string) => {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      return { user: cred.user, error: null };
    } catch (error) {
      return { user: null, error: translateFirebaseAuthError(error) };
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    queryClient.clear();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        loading: !authReady,
        signInWithGoogle,
        signInWithPassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
