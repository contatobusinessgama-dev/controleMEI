import React, { createContext, useContext, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  timestampToIso,
} from '../lib/firebase';
import type {
  BusinessProfile,
  BusinessProfileUpdate,
  ThemeMode,
} from '../types/database';
import { DEFAULT_NFSE_TEMPLATE, DEFAULT_NFSE_WHATSAPP } from '../utils/br';
import { useAuth } from './AuthContext';

interface BusinessProfileContextValue {
  profile: BusinessProfile | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  updateProfile: (patch: BusinessProfileUpdate) => Promise<BusinessProfile>;
  isUpdating: boolean;
  refetchProfile: () => Promise<void>;
}

const BusinessProfileContext = createContext<BusinessProfileContextValue | undefined>(
  undefined
);

const THEME_STORAGE_KEY = 'gestor_mei_theme';

function applyThemeToDocument(theme: ThemeMode) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

function normalizeProfileSnapshot(
  userId: string,
  raw: Record<string, unknown>
): BusinessProfile {
  return {
    user_id: String(raw.user_id ?? userId),
    app_title: String(raw.app_title ?? 'Gestor MEI'),
    nome_fantasia: String(raw.nome_fantasia ?? ''),
    razao_social: String(raw.razao_social ?? ''),
    cnpj: String(raw.cnpj ?? ''),
    inscricao_municipal: String(raw.inscricao_municipal ?? ''),
    telefone: String(raw.telefone ?? ''),
    email: String(raw.email ?? ''),
    cep: String(raw.cep ?? ''),
    rua: String(raw.rua ?? ''),
    numero: String(raw.numero ?? ''),
    complemento: String(raw.complemento ?? ''),
    bairro: String(raw.bairro ?? ''),
    cidade: String(raw.cidade ?? ''),
    uf: String(raw.uf ?? ''),
    logo_path: (raw.logo_path as string | null) ?? null,
    logo_url: (raw.logo_url as string | null) ?? null,
    nfse_whatsapp_target: String(
      raw.nfse_whatsapp_target || DEFAULT_NFSE_WHATSAPP
    ),
    nfse_message_template: String(
      raw.nfse_message_template || DEFAULT_NFSE_TEMPLATE
    ),
    whatsapp_webhook_url: (raw.whatsapp_webhook_url as string | null) ?? null,
    default_das_amount:
      raw.default_das_amount !== null && raw.default_das_amount !== undefined
        ? Number(raw.default_das_amount)
        : null,
    default_das_due_day: Number(raw.default_das_due_day ?? 20),
    theme: raw.theme === 'light' ? 'light' : 'dark',
    updated_at: timestampToIso(raw.updated_at),
  };
}

export function BusinessProfileProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        applyThemeToDocument(saved);
      } else {
        applyThemeToDocument('dark');
      }
    } catch {
      applyThemeToDocument('dark');
    }
  }, []);

  const queryKey = ['businessProfile', user?.uid ?? 'anon'] as const;

  const { data, isLoading, isError, error, refetch } = useQuery<
    BusinessProfile | null,
    Error
  >({
    queryKey,
    enabled: authReady && Boolean(user),
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      if (!user) return null;
      const path = `users/${user.uid}/profile/main`;
      const ref = doc(db, 'users', user.uid, 'profile', 'main');

      let snap;
      try {
        snap = await getDoc(ref);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, path);
      }

      if (snap.exists()) {
        return normalizeProfileSnapshot(
          user.uid,
          snap.data() as Record<string, unknown>
        );
      }

      const initialPayload = {
        user_id: user.uid,
        app_title: 'Gestor MEI',
        nome_fantasia: '',
        razao_social: '',
        cnpj: '',
        inscricao_municipal: '',
        telefone: '',
        email: user.email ?? '',
        cep: '',
        rua: '',
        numero: '',
        complemento: '',
        bairro: '',
        cidade: '',
        uf: '',
        logo_path: null,
        logo_url: null,
        nfse_whatsapp_target: DEFAULT_NFSE_WHATSAPP,
        nfse_message_template: DEFAULT_NFSE_TEMPLATE,
        whatsapp_webhook_url: null,
        default_das_amount: null,
        default_das_due_day: 20,
        theme: 'dark' as ThemeMode,
        updated_at: serverTimestamp(),
      };

      try {
        await setDoc(ref, initialPayload);
        const created = await getDoc(ref);
        return normalizeProfileSnapshot(
          user.uid,
          (created.data() ?? initialPayload) as Record<string, unknown>
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
  });

  useEffect(() => {
    if (!data) {
      document.title = 'Gestor MEI — Gestão Simplificada';
      return;
    }
    applyThemeToDocument(data.theme === 'light' ? 'light' : 'dark');
    const titleBrand =
      data.app_title?.trim() || data.nome_fantasia?.trim() || 'Gestor MEI';
    document.title = `${titleBrand} — Gestão MEI`;
  }, [data]);

  const mutation = useMutation<BusinessProfile, Error, BusinessProfileUpdate>({
    mutationFn: async (patch) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const path = `users/${user.uid}/profile/main`;
      const ref = doc(db, 'users', user.uid, 'profile', 'main');

      const updatePayload: Record<string, unknown> = {
        ...patch,
        updated_at: serverTimestamp(),
      };

      try {
        await updateDoc(ref, updatePayload);
        const updatedSnap = await getDoc(ref);
        if (updatedSnap.exists()) {
          return normalizeProfileSnapshot(
            user.uid,
            updatedSnap.data() as Record<string, unknown>
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      const fallback = {
        ...(data ?? {}),
        ...patch,
        user_id: user.uid,
        updated_at: new Date().toISOString(),
      } as BusinessProfile;
      return fallback;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      applyThemeToDocument(updated.theme === 'light' ? 'light' : 'dark');
      const titleBrand =
        updated.app_title?.trim() || updated.nome_fantasia?.trim() || 'Gestor MEI';
      document.title = `${titleBrand} — Gestão MEI`;
    },
  });

  const updateProfile = async (patch: BusinessProfileUpdate) => {
    return mutation.mutateAsync(patch);
  };

  const refetchProfile = async () => {
    await refetch();
  };

  return (
    <BusinessProfileContext.Provider
      value={{
        profile: data ?? null,
        isLoading,
        isError,
        error: error ?? null,
        updateProfile,
        isUpdating: mutation.isPending,
        refetchProfile,
      }}
    >
      {children}
    </BusinessProfileContext.Provider>
  );
}

export function useBusinessProfile() {
  const ctx = useContext(BusinessProfileContext);
  if (!ctx) {
    throw new Error(
      'useBusinessProfile deve ser usado dentro de BusinessProfileProvider'
    );
  }
  return ctx;
}
