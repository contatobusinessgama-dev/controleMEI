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
  AppSettings,
  BusinessProfile,
  BusinessProfileUpdate,
  PlanStatus,
  ThemeMode,
  UserRole,
} from '../types/database';
import { DEFAULT_NFSE_TEMPLATE, DEFAULT_NFSE_WHATSAPP } from '../utils/br';
import { useAuth } from './AuthContext';

const ADMIN_EMAILS = new Set([
  'daniel.gama2356@icloud.com',
  'contato.businessgama@gmail.com',
]);

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.has(email.trim().toLowerCase());
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  id: '1',
  plan_name: 'MEI Pro',
  plan_price: 89,
  default_monthly_nfse_limit: 8,
  pix_key: '(31) 98427-9865',
  pix_key_type: 'Telefone',
  support_whatsapp: '5531984279865',
  support_email: 'daniel.gama2356@icloud.com',
  global_notice: null,
  updated_at: new Date().toISOString(),
};

export function checkAccountActive(profile: BusinessProfile | null): boolean {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  if (profile.plan_status !== 'active') return false;
  if (!profile.plan_expires_at) return true;
  const expiresMs = new Date(profile.plan_expires_at).getTime();
  if (Number.isNaN(expiresMs)) return true;
  return expiresMs > Date.now();
}

export function getEffectivePlanStatus(profile: BusinessProfile | null): PlanStatus {
  if (!profile) return 'pending_payment';
  if (profile.role === 'admin') return 'active';
  if (profile.plan_status === 'active' && profile.plan_expires_at) {
    const expiresMs = new Date(profile.plan_expires_at).getTime();
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      return 'expired';
    }
  }
  return profile.plan_status;
}

interface BusinessProfileContextValue {
  profile: BusinessProfile | null;
  appSettings: AppSettings;
  isAccountActive: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  updateProfile: (patch: BusinessProfileUpdate) => Promise<BusinessProfile>;
  markAwaitingReview: () => Promise<void>;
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

export function normalizeProfileSnapshot(
  userId: string,
  raw: Record<string, unknown>,
  fallbackEmail?: string | null
): BusinessProfile {
  const resolvedEmail = String(raw.email ?? fallbackEmail ?? '');
  const isAdminByEmail = isBootstrappedAdminEmail(resolvedEmail) || isBootstrappedAdminEmail(fallbackEmail);
  const rawRole = raw.role === 'admin' || raw.role === 'client' ? raw.role : null;
  const role: UserRole = rawRole ?? (isAdminByEmail ? 'admin' : 'client');

  const validStatuses: PlanStatus[] = [
    'active',
    'pending_payment',
    'awaiting_review',
    'expired',
    'blocked',
  ];
  const rawStatus = validStatuses.includes(raw.plan_status as PlanStatus)
    ? (raw.plan_status as PlanStatus)
    : null;
  const planStatus: PlanStatus =
    role === 'admin' ? 'active' : rawStatus ?? 'pending_payment';

  return {
    user_id: String(raw.user_id ?? userId),
    app_title: String(raw.app_title ?? 'Gestor MEI'),
    nome_fantasia: String(raw.nome_fantasia ?? ''),
    razao_social: String(raw.razao_social ?? ''),
    cnpj: String(raw.cnpj ?? ''),
    inscricao_municipal: String(raw.inscricao_municipal ?? ''),
    telefone: String(raw.telefone ?? ''),
    email: resolvedEmail,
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
    role,
    plan_status: planStatus,
    plan_expires_at: (raw.plan_expires_at as string | null) ?? null,
    monthly_nfse_limit:
      raw.monthly_nfse_limit !== undefined && raw.monthly_nfse_limit !== null
        ? Number(raw.monthly_nfse_limit)
        : 8,
    admin_notes: (raw.admin_notes as string | null) ?? null,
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

  const { data: appSettings = DEFAULT_APP_SETTINGS } = useQuery<AppSettings>({
    queryKey: ['appSettings'],
    enabled: authReady && Boolean(user),
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      try {
        const snap = await getDoc(doc(db, 'app_settings', '1'));
        if (!snap.exists()) return DEFAULT_APP_SETTINGS;
        const d = snap.data();
        return {
          id: '1',
          plan_name: String(d.plan_name ?? DEFAULT_APP_SETTINGS.plan_name),
          plan_price: Number(d.plan_price ?? DEFAULT_APP_SETTINGS.plan_price),
          default_monthly_nfse_limit: Number(
            d.default_monthly_nfse_limit ?? DEFAULT_APP_SETTINGS.default_monthly_nfse_limit
          ),
          pix_key: String(d.pix_key ?? DEFAULT_APP_SETTINGS.pix_key),
          pix_key_type: String(d.pix_key_type ?? DEFAULT_APP_SETTINGS.pix_key_type),
          support_whatsapp: String(
            d.support_whatsapp ?? DEFAULT_APP_SETTINGS.support_whatsapp
          ),
          support_email: String(d.support_email ?? DEFAULT_APP_SETTINGS.support_email),
          global_notice: (d.global_notice as string | null) ?? null,
          updated_at: timestampToIso(d.updated_at),
        };
      } catch {
        return DEFAULT_APP_SETTINGS;
      }
    },
  });

  const { data, isLoading, isError, error, refetch } = useQuery<
    BusinessProfile | null,
    Error
  >({
    queryKey,
    enabled: authReady && Boolean(user),
    staleTime: 1000 * 60 * 2,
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
          snap.data() as Record<string, unknown>,
          user.email
        );
      }

      const bootstrapAdmin = isBootstrappedAdminEmail(user.email);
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
        role: (bootstrapAdmin ? 'admin' : 'client') as UserRole,
        plan_status: (bootstrapAdmin ? 'active' : 'pending_payment') as PlanStatus,
        plan_expires_at: null,
        monthly_nfse_limit: 8,
        admin_notes: null,
        updated_at: serverTimestamp(),
      };

      try {
        await setDoc(ref, initialPayload);
        const created = await getDoc(ref);
        return normalizeProfileSnapshot(
          user.uid,
          (created.data() ?? initialPayload) as Record<string, unknown>,
          user.email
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
            updatedSnap.data() as Record<string, unknown>,
            user.email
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

  const markAwaitingReview = async () => {
    if (!user) return;
    const path = `users/${user.uid}/profile/main`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'profile', 'main'), {
        plan_status: 'awaiting_review',
        updated_at: serverTimestamp(),
      });
      await refetch();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const updateProfile = async (patch: BusinessProfileUpdate) => {
    return mutation.mutateAsync(patch);
  };

  const refetchProfile = async () => {
    await refetch();
  };

  const profile = data ?? null;
  const isAdmin =
    profile?.role === 'admin' || isBootstrappedAdminEmail(user?.email);
  const isAccountActive = isAdmin || checkAccountActive(profile);

  return (
    <BusinessProfileContext.Provider
      value={{
        profile,
        appSettings,
        isAccountActive,
        isAdmin,
        isLoading,
        isError,
        error: error ?? null,
        updateProfile,
        markAwaitingReview,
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
