import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import {
  LayoutDashboard,
  CheckSquare,
  Users,
  Layers,
  Settings,
  LogOut,
  ArrowLeft,
  Moon,
  Sun,
  Download,
  Eye,
  Check,
  X,
  MessageSquare,
  Copy,
  Search,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  Loader2,
} from 'lucide-react';
import {
  db,
  storage,
  timestampToIso,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import {
  DEFAULT_APP_SETTINGS,
  getEffectivePlanStatus,
  normalizeProfileSnapshot,
  useBusinessProfile,
} from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import type {
  AdminAuditLog,
  AppSettings,
  BusinessProfile,
  DasPayment,
  NfseRequest,
  NfseStatus,
  PaymentProof,
  PlanStatus,
  ProofStatus,
  Quote,
} from '../types/database';
import {
  buildWhatsappUrl,
  formatCompetenciaPT,
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getTodayISO,
} from '../utils/br';

type AdminTab = 'overview' | 'approvals' | 'accounts' | 'operations' | 'settings';

const PLAN_STATUS_LABELS: Record<PlanStatus, { label: string; color: string }> = {
  active: { label: 'Ativo', color: 'text-emerald-600 dark:text-emerald-400' },
  awaiting_review: { label: 'Em análise', color: 'text-sky-600 dark:text-sky-400' },
  pending_payment: { label: 'Pendente', color: 'text-amber-600 dark:text-amber-400' },
  expired: { label: 'Vencido', color: 'text-orange-600 dark:text-orange-400' },
  blocked: { label: 'Bloqueado', color: 'text-rose-600 dark:text-rose-400' },
};

const ACTION_LABELS: Record<string, string> = {
  approve_proof: 'Aprovação de comprovante',
  reject_proof: 'Rejeição de comprovante',
  update_account: 'Atualização de assinatura',
  set_account_status: 'Alteração de status da conta',
  renew_account: 'Renovação de assinatura',
  update_nfse_status: 'Atualização de status NFS-e',
  update_app_settings: 'Atualização de configurações globais',
};

function formatDateTimeSP(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

export function AdminPage() {
  const { user, signOut } = useAuth();
  const { profile, appSettings, updateProfile } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  // Tab 2: Approvals
  const [proofFilter, setProofFilter] = useState<'todos' | ProofStatus>('em_analise');
  const [previewProof, setPreviewProof] = useState<{
    proof: PaymentProof;
    url: string;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState(false);
  const [approveModal, setApproveModal] = useState<PaymentProof | null>(null);
  const [approveDays, setApproveDays] = useState<number>(30);
  const [approveLimit, setApproveLimit] = useState<number>(8);
  const [approveNote, setApproveNote] = useState('');
  const [rejectModal, setRejectModal] = useState<PaymentProof | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Tab 3: Accounts
  const [accountSearch, setAccountSearch] = useState('');
  const [accountStatusFilter, setAccountStatusFilter] = useState<
    'todos' | PlanStatus | 'expiring_soon'
  >('todos');
  const [accountRoleFilter, setAccountRoleFilter] = useState<'todos' | 'client' | 'admin'>(
    'todos'
  );
  const [drawerAccount, setDrawerAccount] = useState<BusinessProfile | null>(null);
  const [drawerSubTab, setDrawerSubTab] = useState<
    'subscription' | 'proofs' | 'nfse' | 'das_quotes'
  >('subscription');
  const [drawerDays, setDrawerDays] = useState('30');
  const [drawerLimit, setDrawerLimit] = useState('8');
  const [drawerExpires, setDrawerExpires] = useState('');
  const [drawerNotes, setDrawerNotes] = useState('');

  // Tab 4: Operations
  const [opsSection, setOpsSection] = useState<'nfse' | 'das' | 'quotes'>('nfse');
  const [nfseStatusFilter, setNfseStatusFilter] = useState<'todos' | NfseStatus>('todos');
  const [nfseCompFilter, setNfseCompFilter] = useState('');
  const [nfseSearch, setNfseSearch] = useState('');
  const [viewMaskModal, setViewMaskModal] = useState<NfseRequest | null>(null);
  const [dasYearFilter, setDasYearFilter] = useState(String(new Date().getFullYear()));
  const [dasMonthFilter, setDasMonthFilter] = useState('todos');
  const [dasStatusFilter, setDasStatusFilter] = useState<'todos' | 'pendente' | 'pago' | 'vencido'>('todos');

  // Tab 5: Settings & Audit
  const [settingsForm, setSettingsForm] = useState<AppSettings>(appSettings);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('todos');

  const logAdminAction = async (
    action: string,
    details: string,
    targetUserId?: string | null,
    targetEmail?: string | null
  ) => {
    if (!user) return;
    try {
      const logRef = doc(collection(db, 'admin_audit_logs'));
      await setDoc(logRef, {
        admin_id: user.uid,
        admin_email: user.email ?? '',
        action,
        target_user_id: targetUserId ?? null,
        target_email: targetEmail ?? null,
        details: details.slice(0, 1000),
        created_at: serverTimestamp(),
      });
      queryClient.invalidateQueries({ queryKey: ['adminAuditLogs'] });
    } catch (err) {
      console.error('Audit log error:', err);
    }
  };

  // Queries
  const {
    data: accounts = [],
    isLoading: accountsLoading,
    refetch: refetchAccounts,
  } = useQuery<BusinessProfile[]>({
    queryKey: ['adminAccounts'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collectionGroup(db, 'profile'), limit(200));
        const snap = await getDocs(q);
        return snap.docs.map((d) =>
          normalizeProfileSnapshot(
            String(d.data().user_id ?? ''),
            d.data() as Record<string, unknown>
          )
        );
      } catch {
        return [];
      }
    },
  });

  const {
    data: proofs = [],
    isLoading: proofsLoading,
    refetch: refetchProofs,
  } = useQuery<PaymentProof[]>({
    queryKey: ['adminPaymentProofs'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collection(db, 'payment_proofs'), limit(200));
        const snap = await getDocs(q);
        const list: PaymentProof[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            user_email: String(data.user_email ?? ''),
            company_name: String(data.company_name ?? ''),
            payer_name: (data.payer_name as string | null) ?? null,
            amount: Number(data.amount ?? 0),
            file_path: (data.file_path as string | null) ?? null,
            file_name: String(data.file_name ?? ''),
            mime_type: String(data.mime_type ?? ''),
            status: (data.status as ProofStatus) ?? 'em_analise',
            rejection_reason: (data.rejection_reason as string | null) ?? null,
            reviewed_by: (data.reviewed_by as string | null) ?? null,
            reviewed_at: (data.reviewed_at as string | null) ?? null,
            created_at: timestampToIso(data.created_at),
            updated_at: timestampToIso(data.updated_at),
          };
        });
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        return list;
      } catch {
        return [];
      }
    },
  });

  const { data: allNfse = [], isLoading: nfseLoading } = useQuery<NfseRequest[]>({
    queryKey: ['adminAllNfse'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collectionGroup(db, 'nfse_requests'), limit(200));
        const snap = await getDocs(q);
        const list: NfseRequest[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            protocol: String(data.protocol),
            status: (data.status as NfseStatus) ?? 'enviada',
            cliente_nome: String(data.cliente_nome ?? ''),
            documento: String(data.documento ?? ''),
            inscricao_estadual: (data.inscricao_estadual as string | null) ?? null,
            email: String(data.email ?? ''),
            whatsapp: (data.whatsapp as string | null) ?? null,
            cep: String(data.cep ?? ''),
            rua: String(data.rua ?? ''),
            numero: String(data.numero ?? ''),
            complemento: (data.complemento as string | null) ?? null,
            bairro: String(data.bairro ?? ''),
            cidade: String(data.cidade ?? ''),
            uf: String(data.uf ?? ''),
            competencia: String(data.competencia ?? ''),
            valor: Number(data.valor ?? 0),
            descricao_servico: String(data.descricao_servico ?? ''),
            observacoes: (data.observacoes as string | null) ?? null,
            formatted_message: String(data.formatted_message ?? ''),
            created_at: timestampToIso(data.created_at),
            updated_at: timestampToIso(data.updated_at),
          };
        });
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        return list;
      } catch {
        return [];
      }
    },
  });

  const { data: allDas = [] } = useQuery<DasPayment[]>({
    queryKey: ['adminAllDas'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collectionGroup(db, 'das_payments'), limit(300));
        const snap = await getDocs(q);
        return snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            ano: Number(data.ano),
            mes: Number(data.mes),
            competencia: String(data.competencia),
            vencimento: String(data.vencimento),
            valor: Number(data.valor ?? 0),
            principal: data.principal !== undefined ? Number(data.principal) : null,
            multa: data.multa !== undefined ? Number(data.multa) : null,
            juros: data.juros !== undefined ? Number(data.juros) : null,
            apurado: data.apurado !== undefined ? Boolean(data.apurado) : null,
            beneficio_inss:
              data.beneficio_inss !== undefined ? Boolean(data.beneficio_inss) : null,
            data_acolhimento: (data.data_acolhimento as string | null) ?? null,
            status: (data.status as DasPayment['status']) ?? 'pendente',
            codigo_barras_ou_pix: (data.codigo_barras_ou_pix as string | null) ?? null,
            guia_path: (data.guia_path as string | null) ?? null,
            comprovante_path: (data.comprovante_path as string | null) ?? null,
            observacoes: (data.observacoes as string | null) ?? null,
            pago_em: (data.pago_em as string | null) ?? null,
            updated_at: timestampToIso(data.updated_at),
          };
        });
      } catch {
        return [];
      }
    },
  });

  const { data: allQuotes = [] } = useQuery<Quote[]>({
    queryKey: ['adminAllQuotes'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collectionGroup(db, 'quotes'), limit(200));
        const snap = await getDocs(q);
        return snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            numero: String(data.numero),
            status: (data.status as Quote['status']) ?? 'rascunho',
            cliente_nome: String(data.cliente_nome ?? ''),
            cliente_documento: (data.cliente_documento as string | null) ?? null,
            cliente_telefone: (data.cliente_telefone as string | null) ?? null,
            cliente_email: (data.cliente_email as string | null) ?? null,
            cliente_endereco: (data.cliente_endereco as string | null) ?? null,
            descricao: String(data.descricao ?? ''),
            valor_total: Number(data.valor_total ?? 0),
            desconto: Number(data.desconto ?? 0),
            validade_dias: Number(data.validade_dias ?? 7),
            condicoes_pagamento: (data.condicoes_pagamento as string | null) ?? null,
            prazo_execucao: (data.prazo_execucao as string | null) ?? null,
            created_at: timestampToIso(data.created_at),
            updated_at: timestampToIso(data.updated_at),
          };
        });
      } catch {
        return [];
      }
    },
  });

  const { data: auditLogs = [] } = useQuery<AdminAuditLog[]>({
    queryKey: ['adminAuditLogs'],
    enabled: Boolean(user),
    queryFn: async () => {
      try {
        const q = query(collection(db, 'admin_audit_logs'), limit(200));
        const snap = await getDocs(q);
        const list: AdminAuditLog[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            admin_id: String(data.admin_id ?? ''),
            admin_email: String(data.admin_email ?? ''),
            action: String(data.action ?? ''),
            target_user_id: (data.target_user_id as string | null) ?? null,
            target_email: (data.target_email as string | null) ?? null,
            details: String(data.details ?? ''),
            created_at: timestampToIso(data.created_at),
          };
        });
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        return list;
      } catch {
        return [];
      }
    },
  });

  const todayIso = getTodayISO();
  const currentYm = todayIso.slice(0, 7);

  // Computed KPIs & Charts
  const overviewStats = useMemo(() => {
    let activeCount = 0;
    let activeClientCount = 0;
    let awaitingCount = 0;
    let pendingExpiredCount = 0;
    let blockedCount = 0;
    const expiringSoon: BusinessProfile[] = [];

    const nowMs = Date.now();
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;

    for (const acc of accounts) {
      const eff = getEffectivePlanStatus(acc);
      if (eff === 'active') {
        activeCount += 1;
        if (acc.role !== 'admin') activeClientCount += 1;
        if (acc.plan_expires_at) {
          const expMs = new Date(acc.plan_expires_at).getTime();
          if (expMs > nowMs && expMs - nowMs <= fiveDaysMs) {
            expiringSoon.push(acc);
          }
        }
      } else if (eff === 'awaiting_review') {
        awaitingCount += 1;
      } else if (eff === 'blocked') {
        blockedCount += 1;
      } else {
        pendingExpiredCount += 1;
      }
    }

    const pendingProofs = proofs.filter((p) => p.status === 'em_analise');
    const approvedThisMonth = proofs
      .filter((p) => p.status === 'aprovado' && p.created_at.startsWith(currentYm))
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    const mrr = activeClientCount * (Number(appSettings.plan_price) || 89);

    const nfseMonth = allNfse.filter((n) => n.competencia === currentYm);
    const nfsePending = allNfse.filter((n) => n.status === 'pendente' || n.status === 'enviada');
    const dasOverdue = allDas.filter((d) => d.status !== 'pago' && d.vencimento < todayIso);

    // Revenue by month (last 6 months)
    const monthBuckets = new Map<string, number>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(ym, 0);
    }
    for (const p of proofs) {
      if (p.status === 'aprovado') {
        const ym = p.created_at.slice(0, 7);
        if (monthBuckets.has(ym)) {
          monthBuckets.set(ym, (monthBuckets.get(ym) ?? 0) + (Number(p.amount) || 0));
        }
      }
    }
    const revenueChartData = Array.from(monthBuckets.entries()).map(([ym, total]) => ({
      mes: ym.slice(5) + '/' + ym.slice(2, 4),
      total,
    }));

    const statusChartData = [
      { status: 'Ativos', total: activeCount, color: '#10b981' },
      { status: 'Análise', total: awaitingCount, color: '#0ea5e9' },
      { status: 'Pend/Venc', total: pendingExpiredCount, color: '#f59e0b' },
      { status: 'Bloq.', total: blockedCount, color: '#f43f5e' },
    ];

    return {
      activeCount,
      awaitingCount,
      pendingExpiredCount,
      blockedCount,
      mrr,
      approvedThisMonth,
      pendingProofs,
      expiringSoon,
      nfseMonthCount: nfseMonth.length,
      nfsePendingCount: nfsePending.length,
      dasOverdueCount: dasOverdue.length,
      quotesCount: allQuotes.length,
      revenueChartData,
      statusChartData,
    };
  }, [accounts, proofs, allNfse, allDas, allQuotes, appSettings.plan_price, currentYm, todayIso]);

  // Actions
  const handleOpenProofPreview = async (proof: PaymentProof) => {
    try {
      let resolvedUrl = '';
      if (proof.file_path?.startsWith('firestore:')) {
        const fileId = proof.file_path.slice('firestore:'.length);
        const snap = await getDoc(doc(db, 'payment_proof_files', fileId));
        if (!snap.exists()) throw new Error('Arquivo do comprovante não encontrado.');
        resolvedUrl = String(snap.data().data_url ?? '');
      } else if (proof.file_path) {
        resolvedUrl = await getDownloadURL(storageRef(storage, proof.file_path));
      } else {
        throw new Error('Caminho do comprovante ausente.');
      }
      setPreviewZoom(false);
      setPreviewProof({ proof, url: resolvedUrl });
    } catch (err) {
      showToast({
        title: 'Não foi possível abrir o comprovante',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const approveProofMutation = useMutation({
    mutationFn: async () => {
      if (!approveModal || !user) return;
      const expiresDate = new Date();
      expiresDate.setDate(expiresDate.getDate() + approveDays);
      const expiresIso = expiresDate.toISOString();

      await updateDoc(doc(db, 'payment_proofs', approveModal.id), {
        status: 'aprovado',
        rejection_reason: null,
        reviewed_by: user.email ?? user.uid,
        reviewed_at: new Date().toISOString(),
        updated_at: serverTimestamp(),
      });

      await updateDoc(doc(db, 'users', approveModal.user_id, 'profile', 'main'), {
        plan_status: 'active',
        plan_expires_at: expiresIso,
        monthly_nfse_limit: approveLimit,
        updated_at: serverTimestamp(),
      });

      await logAdminAction(
        'approve_proof',
        `Aprovado por ${approveDays} dias (limite ${approveLimit} NFS-e/mês). ${approveNote}`.trim(),
        approveModal.user_id,
        approveModal.user_email
      );
    },
    onSuccess: () => {
      setApproveModal(null);
      setApproveNote('');
      queryClient.invalidateQueries({ queryKey: ['adminPaymentProofs'] });
      queryClient.invalidateQueries({ queryKey: ['adminAccounts'] });
      showToast({ title: 'Pagamento aprovado e conta ativada!', variant: 'success' });
    },
    onError: (err: Error) => {
      showToast({ title: 'Erro ao aprovar', description: err.message, variant: 'error' });
    },
  });

  const rejectProofMutation = useMutation({
    mutationFn: async () => {
      if (!rejectModal || !user) return;
      await updateDoc(doc(db, 'payment_proofs', rejectModal.id), {
        status: 'rejeitado',
        rejection_reason: rejectReason.trim() || 'Comprovante ilegível ou divergente.',
        reviewed_by: user.email ?? user.uid,
        reviewed_at: new Date().toISOString(),
        updated_at: serverTimestamp(),
      });

      await updateDoc(doc(db, 'users', rejectModal.user_id, 'profile', 'main'), {
        plan_status: 'pending_payment',
        updated_at: serverTimestamp(),
      });

      await logAdminAction(
        'reject_proof',
        `Comprovante rejeitado. Motivo: ${rejectReason.trim() || 'Não informado'}`,
        rejectModal.user_id,
        rejectModal.user_email
      );
    },
    onSuccess: () => {
      setRejectModal(null);
      setRejectReason('');
      queryClient.invalidateQueries({ queryKey: ['adminPaymentProofs'] });
      queryClient.invalidateQueries({ queryKey: ['adminAccounts'] });
      showToast({ title: 'Comprovante rejeitado', variant: 'info' });
    },
    onError: (err: Error) => {
      showToast({ title: 'Erro ao rejeitar', description: err.message, variant: 'error' });
    },
  });

  const handleRenewPlus30 = async (acc: BusinessProfile) => {
    if (!user) return;
    try {
      const baseDate =
        acc.plan_expires_at && new Date(acc.plan_expires_at).getTime() > Date.now()
          ? new Date(acc.plan_expires_at)
          : new Date();
      baseDate.setDate(baseDate.getDate() + 30);
      await updateDoc(doc(db, 'users', acc.user_id, 'profile', 'main'), {
        plan_status: 'active',
        plan_expires_at: baseDate.toISOString(),
        updated_at: serverTimestamp(),
      });
      await logAdminAction(
        'renew_account',
        `Renovação rápida +30 dias até ${formatDateBR(baseDate.toISOString().slice(0, 10))}`,
        acc.user_id,
        acc.email
      );
      refetchAccounts();
      showToast({ title: 'Conta renovada por +30 dias!', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Erro ao renovar',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const openAccountDrawer = (acc: BusinessProfile) => {
    setDrawerAccount(acc);
    setDrawerSubTab('subscription');
    setDrawerDays('30');
    setDrawerLimit(String(acc.monthly_nfse_limit || 8));
    setDrawerExpires(acc.plan_expires_at ? acc.plan_expires_at.slice(0, 10) : '');
    setDrawerNotes(acc.admin_notes ?? '');
  };

  const handleSaveDrawerAccount = async () => {
    if (!drawerAccount || !user) return;
    try {
      const nextLimit = Math.max(0, parseInt(drawerLimit, 10) || 8);
      const nextExpires = drawerExpires
        ? new Date(`${drawerExpires}T23:59:59.000Z`).toISOString()
        : null;
      await updateDoc(doc(db, 'users', drawerAccount.user_id, 'profile', 'main'), {
        monthly_nfse_limit: nextLimit,
        plan_expires_at: nextExpires,
        admin_notes: drawerNotes.trim() || null,
        updated_at: serverTimestamp(),
      });
      await logAdminAction(
        'update_account',
        `Limite: ${nextLimit}/mês, Validade: ${drawerExpires || 'Sem vencimento'}`,
        drawerAccount.user_id,
        drawerAccount.email
      );
      await refetchAccounts();
      setDrawerAccount((prev) =>
        prev
          ? {
              ...prev,
              monthly_nfse_limit: nextLimit,
              plan_expires_at: nextExpires,
              admin_notes: drawerNotes.trim() || null,
            }
          : null
      );
      showToast({ title: 'Ficha da conta atualizada', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Erro ao salvar ficha',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleSetAccountStatus = async (acc: BusinessProfile, status: PlanStatus) => {
    if (!user) return;
    if (acc.user_id === user.uid && status === 'blocked') {
      showToast({
        title: 'Operação não permitida',
        description: 'Você não pode bloquear sua própria conta administradora.',
        variant: 'warning',
      });
      return;
    }
    try {
      const patch: Record<string, unknown> = {
        plan_status: status,
        updated_at: serverTimestamp(),
      };
      if (status === 'active' && (!acc.plan_expires_at || new Date(acc.plan_expires_at).getTime() <= Date.now())) {
        const d = new Date();
        d.setDate(d.getDate() + (parseInt(drawerDays, 10) || 30));
        patch.plan_expires_at = d.toISOString();
      }
      await updateDoc(doc(db, 'users', acc.user_id, 'profile', 'main'), patch);
      await logAdminAction(
        'set_account_status',
        `Status alterado para ${PLAN_STATUS_LABELS[status].label}`,
        acc.user_id,
        acc.email
      );
      await refetchAccounts();
      setDrawerAccount((prev) =>
        prev ? { ...prev, plan_status: status } : null
      );
      showToast({
        title: `Conta marcada como ${PLAN_STATUS_LABELS[status].label}`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Erro ao atualizar status',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleAdminUpdateNfseStatus = async (item: NfseRequest, status: NfseStatus) => {
    try {
      await updateDoc(doc(db, 'users', item.user_id, 'nfse_requests', item.id), {
        status,
        updated_at: serverTimestamp(),
      });
      await logAdminAction(
        'update_nfse_status',
        `NFS-e ${item.protocol} alterada para ${status}`,
        item.user_id,
        item.email
      );
      queryClient.invalidateQueries({ queryKey: ['adminAllNfse'] });
      showToast({ title: `NFS-e ${item.protocol} atualizada`, variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Erro ao atualizar NFS-e',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await setDoc(doc(db, 'app_settings', '1'), {
        plan_name: settingsForm.plan_name.trim() || 'MEI Pro',
        plan_price: Number(settingsForm.plan_price) || 89,
        default_monthly_nfse_limit:
          Number(settingsForm.default_monthly_nfse_limit) || 8,
        pix_key: settingsForm.pix_key.trim() || '(31) 98427-9865',
        pix_key_type: settingsForm.pix_key_type.trim() || 'Telefone',
        support_whatsapp: settingsForm.support_whatsapp.trim() || '5531984279865',
        support_email: settingsForm.support_email.trim() || 'daniel.gama2356@icloud.com',
        global_notice: settingsForm.global_notice?.trim() || null,
        updated_at: serverTimestamp(),
      });
      await logAdminAction(
        'update_app_settings',
        `Plano ${settingsForm.plan_name} · R$ ${Number(settingsForm.plan_price).toFixed(2)} · Limite ${settingsForm.default_monthly_nfse_limit}`
      );
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      showToast({ title: 'Configurações globais salvas!', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Erro ao salvar configurações',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  // Filtered lists
  const filteredProofs = useMemo(() => {
    if (proofFilter === 'todos') return proofs;
    return proofs.filter((p) => p.status === proofFilter);
  }, [proofs, proofFilter]);

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    const nowMs = Date.now();
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
    return accounts.filter((acc) => {
      if (accountRoleFilter !== 'todos' && acc.role !== accountRoleFilter) return false;
      const eff = getEffectivePlanStatus(acc);
      if (accountStatusFilter === 'expiring_soon') {
        if (!acc.plan_expires_at) return false;
        const expMs = new Date(acc.plan_expires_at).getTime();
        if (expMs <= nowMs || expMs - nowMs > fiveDaysMs) return false;
      } else if (accountStatusFilter !== 'todos' && eff !== accountStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.nome_fantasia.toLowerCase().includes(q) ||
        acc.razao_social.toLowerCase().includes(q) ||
        acc.app_title.toLowerCase().includes(q) ||
        acc.cnpj.toLowerCase().includes(q) ||
        acc.telefone.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q)
      );
    });
  }, [accounts, accountSearch, accountStatusFilter, accountRoleFilter]);

  const filteredOpsNfse = useMemo(() => {
    const q = nfseSearch.trim().toLowerCase();
    return allNfse.filter((n) => {
      if (nfseStatusFilter !== 'todos' && n.status !== nfseStatusFilter) return false;
      if (nfseCompFilter && n.competencia !== nfseCompFilter) return false;
      if (!q) return true;
      return (
        n.protocol.toLowerCase().includes(q) ||
        n.cliente_nome.toLowerCase().includes(q) ||
        n.documento.toLowerCase().includes(q)
      );
    });
  }, [allNfse, nfseStatusFilter, nfseCompFilter, nfseSearch]);

  const filteredOpsDas = useMemo(() => {
    return allDas.filter((d) => {
      if (dasYearFilter !== 'todos' && String(d.ano) !== dasYearFilter) return false;
      if (dasMonthFilter !== 'todos' && String(d.mes) !== dasMonthFilter) return false;
      const eff = d.status === 'pago' ? 'pago' : d.vencimento < todayIso ? 'vencido' : 'pendente';
      if (dasStatusFilter !== 'todos' && eff !== dasStatusFilter) return false;
      return true;
    });
  }, [allDas, dasYearFilter, dasMonthFilter, dasStatusFilter, todayIso]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditActionFilter !== 'todos' && l.action !== auditActionFilter) return false;
      if (!q) return true;
      return (
        l.details.toLowerCase().includes(q) ||
        (l.target_email ?? '').toLowerCase().includes(q) ||
        l.admin_email.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditActionFilter]);

  const exportAccountsCsv = () => {
    const headers = ['Empresa', 'Email', 'CNPJ', 'Telefone', 'Papel', 'Status', 'Validade', 'Limite NFS-e'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = filteredAccounts.map((a) =>
      [
        getCompanyDisplayName(a),
        a.email,
        a.cnpj,
        a.telefone,
        a.role,
        PLAN_STATUS_LABELS[getEffectivePlanStatus(a)].label,
        a.plan_expires_at ? formatDateBR(a.plan_expires_at.slice(0, 10)) : 'Sem vencimento',
        String(a.monthly_nfse_limit),
      ]
        .map(esc)
        .join(';')
    );
    const blob = new Blob(['\uFEFF' + [headers.map(esc).join(';'), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contas-gestor-mei-${todayIso}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const TABS: { key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { key: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    {
      key: 'approvals',
      label: 'Aprovações',
      icon: CheckSquare,
      badge: overviewStats.pendingProofs.length,
    },
    { key: 'accounts', label: 'Gestão de Contas', icon: Users },
    { key: 'operations', label: 'Gestão Geral', icon: Layers },
    { key: 'settings', label: 'Config. & Auditoria', icon: Settings },
  ];

  const handleToggleTheme = async () => {
    const next = profile?.theme === 'light' ? 'dark' : 'light';
    await updateProfile({ theme: next });
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F151D] z-30">
        <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
              Painel Adm
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Serviços Gama
            </p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </span>
                {t.badge ? (
                  <span className="font-mono text-xs font-bold text-amber-500 tabular-nums">
                    {t.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <Link
            to="/"
            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Voltar ao App</span>
          </Link>
        </div>
      </aside>

      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#0F151D]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/"
              className="lg:hidden h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>App</span>
            </Link>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                Administração · Gestor MEI
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Alternar tema"
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {profile?.theme === 'light' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                navigate('/', { replace: true });
              }}
              className="h-9 px-3 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair do Admin</span>
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="lg:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F151D] px-3 py-2 overflow-x-auto flex items-center gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-[#131B24] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
                {t.badge ? (
                  <span className="font-mono font-bold">({t.badge})</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {/* TAB 1: VISÃO GERAL */}
          {activeTab === 'overview' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
                {[
                  { label: 'Contas Ativas', val: String(overviewStats.activeCount), accent: 'text-emerald-500' },
                  { label: 'Em Análise', val: String(overviewStats.awaitingCount), accent: 'text-sky-500' },
                  { label: 'Pend. / Vencidas', val: String(overviewStats.pendingExpiredCount), accent: 'text-amber-500' },
                  { label: 'Bloqueadas', val: String(overviewStats.blockedCount), accent: 'text-rose-500' },
                  { label: 'MRR Estimado', val: formatCurrencyBRL(overviewStats.mrr), accent: 'text-emerald-500' },
                  { label: 'Recebido no Mês', val: formatCurrencyBRL(overviewStats.approvedThisMonth), accent: 'text-slate-900 dark:text-white' },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-4 space-y-1"
                  >
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {k.label}
                    </p>
                    <p className={`font-display text-lg sm:text-xl font-bold font-mono tabular-nums ${k.accent}`}>
                      {k.val}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                  <span>
                    NFS-e no mês: <strong>{overviewStats.nfseMonthCount}</strong> ({overviewStats.nfsePendingCount} pendentes/enviadas)
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span>
                    Guias DAS vencidas: <strong className="text-rose-500">{overviewStats.dasOverdueCount}</strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span>
                    Orçamentos totais: <strong>{overviewStats.quotesCount}</strong>
                  </span>
                </div>
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Recebimentos Aprovados por Mês (R$)
                  </h2>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overviewStats.revenueChartData}>
                        <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <Tooltip
                          formatter={(v) => formatCurrencyBRL(Number(v ?? 0))}
                          contentStyle={{
                            backgroundColor: '#0F151D',
                            borderColor: '#1e293b',
                            borderRadius: 12,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="total" fill="#10b981" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Distribuição de Contas por Status
                  </h2>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overviewStats.statusChartData}>
                        <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F151D',
                            borderColor: '#1e293b',
                            borderRadius: 12,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="total" radius={[6, 6, 0, 0]}>
                          {overviewStats.statusChartData.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Action Lists */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Comprovantes Aguardando Análise
                  </h3>
                  {overviewStats.pendingProofs.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      Nenhum comprovante pendente no momento.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {overviewStats.pendingProofs.slice(0, 5).map((p) => (
                        <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {p.company_name}
                            </p>
                            <p className="text-slate-500 font-mono truncate">
                              {p.user_email} · {formatCurrencyBRL(p.amount)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('approvals');
                              setProofFilter('em_analise');
                              handleOpenProofPreview(p);
                            }}
                            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0"
                          >
                            Analisar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Contas Vencendo em até 5 dias
                  </h3>
                  {overviewStats.expiringSoon.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      Nenhuma assinatura vencendo nos próximos 5 dias.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {overviewStats.expiringSoon.map((acc) => (
                        <div key={acc.user_id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {getCompanyDisplayName(acc)}
                            </p>
                            <p className="text-slate-500 font-mono">
                              Vence: {acc.plan_expires_at ? formatDateBR(acc.plan_expires_at.slice(0, 10)) : '—'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRenewPlus30(acc)}
                              className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                            >
                              Renovar +30 dias
                            </button>
                            <a
                              href={buildWhatsappUrl(
                                acc.telefone || '',
                                `Olá ${getCompanyDisplayName(acc)}! Sua assinatura do Gestor MEI está próxima do vencimento.`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 font-medium inline-flex items-center gap-1"
                            >
                              Cobrar no WhatsApp
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 2: APROVAÇÕES */}
          {activeTab === 'approvals' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold">
                  Aprovações de Comprovantes Pix
                </h2>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F14] border border-slate-200 dark:border-slate-800 overflow-x-auto">
                  {(['em_analise', 'aprovado', 'rejeitado', 'todos'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setProofFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        proofFilter === st
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {st === 'em_analise'
                        ? 'Em análise'
                        : st === 'aprovado'
                        ? 'Aprovados'
                        : st === 'rejeitado'
                        ? 'Rejeitados'
                        : 'Todos'}
                    </button>
                  ))}
                </div>
              </div>

              {proofsLoading ? (
                <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ) : filteredProofs.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  Nenhum comprovante neste filtro.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredProofs.map((p) => {
                    const acc = accounts.find((a) => a.user_id === p.user_id);
                    const waUrl = buildWhatsappUrl(
                      acc?.telefone || '',
                      p.status === 'aprovado'
                        ? `Olá ${p.company_name}! Seu pagamento no Gestor MEI foi aprovado e sua conta já está liberada.`
                        : `Olá ${p.company_name}! Recebemos seu comprovante no Gestor MEI. Caso necessário, por favor reenvie um comprovante legível.`
                    );
                    return (
                      <div
                        key={p.id}
                        className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {p.company_name}
                            </span>
                            <span className="text-xs text-slate-400">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                p.status === 'aprovado'
                                  ? 'text-emerald-500'
                                  : p.status === 'rejeitado'
                                  ? 'text-rose-500'
                                  : 'text-sky-500'
                              }`}
                            >
                              {p.status === 'aprovado'
                                ? 'Aprovado'
                                : p.status === 'rejeitado'
                                ? 'Rejeitado'
                                : 'Em análise'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {p.user_email} {p.payer_name ? `· Pagador: ${p.payer_name}` : ''} ·{' '}
                            {formatCurrencyBRL(p.amount)} · {formatDateTimeSP(p.created_at)}
                          </p>
                          {p.rejection_reason ? (
                            <p className="text-xs text-rose-500">Motivo: {p.rejection_reason}</p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenProofPreview(p)}
                            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Ver comprovante</span>
                          </button>
                          {p.status === 'em_analise' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setApproveDays(30);
                                  setApproveLimit(appSettings.default_monthly_nfse_limit || 8);
                                  setApproveNote('');
                                  setApproveModal(p);
                                }}
                                className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Aprovar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectReason('');
                                  setRejectModal(p);
                                }}
                                className="h-9 px-3 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Rejeitar</span>
                              </button>
                            </>
                          ) : null}
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-lg border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-medium inline-flex items-center gap-1.5"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Avisar no WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 3: GESTÃO DE CONTAS */}
          {activeTab === 'accounts' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">
                    Gestão de Contas ({filteredAccounts.length})
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={accountSearch}
                      onChange={(e) => setAccountSearch(e.target.value)}
                      placeholder="Nome, CNPJ, telefone ou e-mail..."
                      className="w-full sm:w-64 h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    />
                  </div>
                  <select
                    value={accountStatusFilter}
                    onChange={(e) =>
                      setAccountStatusFilter(
                        e.target.value as 'todos' | PlanStatus | 'expiring_soon'
                      )
                    }
                    className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                  >
                    <option value="todos">Todos os status</option>
                    <option value="active">Ativo</option>
                    <option value="awaiting_review">Em análise</option>
                    <option value="pending_payment">Pendente</option>
                    <option value="expired">Vencido</option>
                    <option value="blocked">Bloqueado</option>
                    <option value="expiring_soon">Vencendo em 5 dias</option>
                  </select>
                  <select
                    value={accountRoleFilter}
                    onChange={(e) =>
                      setAccountRoleFilter(e.target.value as 'todos' | 'client' | 'admin')
                    }
                    className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                  >
                    <option value="todos">Todos papéis</option>
                    <option value="client">Clientes</option>
                    <option value="admin">Admins</option>
                  </select>
                  <button
                    type="button"
                    onClick={exportAccountsCsv}
                    className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Exportar CSV</span>
                  </button>
                </div>
              </div>

              {accountsLoading ? (
                <div className="h-40 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ) : filteredAccounts.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  Nenhuma conta encontrada.
                </p>
              ) : (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-3 px-3">Empresa / Usuário</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3">Validade</th>
                          <th className="py-3 px-3">Cota NFS-e</th>
                          <th className="py-3 px-3">Contato</th>
                          <th className="py-3 px-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredAccounts.map((acc) => {
                          const eff = getEffectivePlanStatus(acc);
                          const stMeta = PLAN_STATUS_LABELS[eff];
                          const monthNfse = allNfse.filter(
                            (n) => n.user_id === acc.user_id && n.competencia === currentYm
                          ).length;
                          return (
                            <tr key={acc.user_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-3 px-3">
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {getCompanyDisplayName(acc)}
                                </p>
                                <p className="text-slate-500 font-mono">{acc.email}</p>
                              </td>
                              <td className={`py-3 px-3 font-semibold ${stMeta.color}`}>
                                {stMeta.label} {acc.role === 'admin' ? '(Admin)' : ''}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums">
                                {acc.plan_expires_at
                                  ? formatDateBR(acc.plan_expires_at.slice(0, 10))
                                  : '—'}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums">
                                {monthNfse} / {acc.monthly_nfse_limit}
                              </td>
                              <td className="py-3 px-3 font-mono">
                                {acc.telefone || '—'}
                              </td>
                              <td className="py-3 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => openAccountDrawer(acc)}
                                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                                >
                                  Ficha da Conta
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {filteredAccounts.map((acc) => {
                      const eff = getEffectivePlanStatus(acc);
                      const stMeta = PLAN_STATUS_LABELS[eff];
                      const monthNfse = allNfse.filter(
                        (n) => n.user_id === acc.user_id && n.competencia === currentYm
                      ).length;
                      return (
                        <div
                          key={acc.user_id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                                {getCompanyDisplayName(acc)}
                              </p>
                              <p className="text-slate-500 truncate">{acc.email}</p>
                            </div>
                            <span className={`font-semibold shrink-0 ${stMeta.color}`}>
                              {stMeta.label}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-500 font-mono">
                            <span>
                              Validade: {acc.plan_expires_at ? formatDateBR(acc.plan_expires_at.slice(0, 10)) : '—'}
                            </span>
                            <span>
                              NFS-e: {monthNfse}/{acc.monthly_nfse_limit}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => openAccountDrawer(acc)}
                            className="w-full h-10 rounded-xl bg-emerald-600 text-white font-semibold"
                          >
                            Abrir Ficha da Conta
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {/* TAB 4: GESTÃO GERAL */}
          {activeTab === 'operations' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F14] border border-slate-200 dark:border-slate-800">
                  {([
                    { key: 'nfse', label: `Fila de NFS-e (${allNfse.length})` },
                    { key: 'das', label: `Guias DAS (${allDas.length})` },
                    { key: 'quotes', label: `Orçamentos (${allQuotes.length})` },
                  ] as const).map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setOpsSection(s.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        opsSection === s.key
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {opsSection === 'nfse' ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2.5">
                    <input
                      type="search"
                      value={nfseSearch}
                      onChange={(e) => setNfseSearch(e.target.value)}
                      placeholder="Protocolo ou cliente..."
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    />
                    <input
                      type="month"
                      value={nfseCompFilter}
                      onChange={(e) => setNfseCompFilter(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    />
                    <select
                      value={nfseStatusFilter}
                      onChange={(e) =>
                        setNfseStatusFilter(e.target.value as 'todos' | NfseStatus)
                      }
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    >
                      <option value="todos">Todos os status</option>
                      <option value="pendente">Pendente</option>
                      <option value="enviada">Enviada</option>
                      <option value="emitida">Emitida</option>
                      <option value="cancelada">Cancelada</option>
                    </select>
                  </div>

                  {nfseLoading ? (
                    <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  ) : filteredOpsNfse.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Nenhuma NFS-e encontrada.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredOpsNfse.map((item) => (
                        <div
                          key={item.id}
                          className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              <span className="font-mono text-emerald-500">{item.protocol}</span> ·{' '}
                              {item.cliente_nome}
                            </p>
                            <p className="text-slate-500 font-mono">
                              {formatCompetenciaPT(item.competencia)} · {formatCurrencyBRL(item.valor)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <select
                              value={item.status}
                              onChange={(e) =>
                                handleAdminUpdateNfseStatus(item, e.target.value as NfseStatus)
                              }
                              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                            >
                              <option value="pendente">Pendente</option>
                              <option value="enviada">Enviada</option>
                              <option value="emitida">Emitida</option>
                              <option value="cancelada">Cancelada</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => setViewMaskModal(item)}
                              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Ver máscara</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await navigator.clipboard.writeText(item.formatted_message);
                                showToast({ title: 'Máscara copiada', variant: 'success' });
                              }}
                              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {opsSection === 'das' ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2.5">
                    <select
                      value={dasYearFilter}
                      onChange={(e) => setDasYearFilter(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs font-mono"
                    >
                      <option value="todos">Todos os anos</option>
                      {[2024, 2025, 2026, 2027].map((y) => (
                        <option key={y} value={String(y)}>
                          {y}
                        </option>
                      ))}
                    </select>
                    <select
                      value={dasMonthFilter}
                      onChange={(e) => setDasMonthFilter(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    >
                      <option value="todos">Todos os meses</option>
                      {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                        <option key={m} value={String(m)}>
                          Mês {String(m).padStart(2, '0')}
                        </option>
                      ))}
                    </select>
                    <select
                      value={dasStatusFilter}
                      onChange={(e) =>
                        setDasStatusFilter(
                          e.target.value as 'todos' | 'pendente' | 'pago' | 'vencido'
                        )
                      }
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    >
                      <option value="todos">Todos status</option>
                      <option value="pendente">A Vencer</option>
                      <option value="pago">Liquidado</option>
                      <option value="vencido">Vencido</option>
                    </select>
                  </div>

                  {filteredOpsDas.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Nenhuma guia DAS neste filtro.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {filteredOpsDas.slice(0, 80).map((d) => {
                        const acc = accounts.find((a) => a.user_id === d.user_id);
                        const eff =
                          d.status === 'pago'
                            ? 'Liquidado'
                            : d.vencimento < todayIso
                            ? 'Vencido'
                            : 'A Vencer';
                        return (
                          <div
                            key={`${d.user_id}-${d.id}`}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <span className="font-semibold">
                                {acc ? getCompanyDisplayName(acc) : d.user_id.slice(0, 8)}
                              </span>{' '}
                              <span className="text-slate-500 font-mono">
                                · {d.competencia} · Venc. {formatDateBR(d.vencimento)}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 font-mono tabular-nums">
                              <span>{formatCurrencyBRL(d.valor)}</span>
                              <span
                                className={
                                  eff === 'Liquidado'
                                    ? 'text-emerald-500 font-semibold'
                                    : eff === 'Vencido'
                                    ? 'text-rose-500 font-semibold'
                                    : 'text-sky-500 font-semibold'
                                }
                              >
                                {eff}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {opsSection === 'quotes' ? (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {allQuotes.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Nenhum orçamento registrado.
                    </p>
                  ) : (
                    allQuotes.map((q) => {
                      const acc = accounts.find((a) => a.user_id === q.user_id);
                      const finalVal = Math.max(
                        0,
                        Number(q.valor_total) - Number(q.desconto || 0)
                      );
                      return (
                        <div
                          key={q.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {q.numero} · {q.cliente_nome}
                            </p>
                            <p className="text-slate-500">
                              Conta: {acc ? getCompanyDisplayName(acc) : q.user_id.slice(0, 8)} ·{' '}
                              Status: {q.status}
                            </p>
                          </div>
                          <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {formatCurrencyBRL(finalVal)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 5: CONFIGURAÇÕES & AUDITORIA */}
          {activeTab === 'settings' ? (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveSettings}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4"
              >
                <h2 className="font-display text-base font-semibold">
                  Configurações Globais da Plataforma
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1">
                    <label className="font-medium">Nome do Plano</label>
                    <input
                      type="text"
                      value={settingsForm.plan_name}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, plan_name: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Valor Mensal (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={settingsForm.plan_price}
                      onChange={(e) =>
                        setSettingsForm((s) => ({
                          ...s,
                          plan_price: Number(e.target.value),
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Limite Padrão NFS-e / mês</label>
                    <input
                      type="number"
                      min={1}
                      value={settingsForm.default_monthly_nfse_limit}
                      onChange={(e) =>
                        setSettingsForm((s) => ({
                          ...s,
                          default_monthly_nfse_limit: Number(e.target.value),
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Chave Pix</label>
                    <input
                      type="text"
                      value={settingsForm.pix_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pix_key: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Tipo da Chave Pix</label>
                    <input
                      type="text"
                      value={settingsForm.pix_key_type}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pix_key_type: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">WhatsApp de Suporte</label>
                    <input
                      type="text"
                      value={settingsForm.support_whatsapp}
                      onChange={(e) =>
                        setSettingsForm((s) => ({
                          ...s,
                          support_whatsapp: e.target.value,
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">E-mail de Suporte</label>
                    <input
                      type="email"
                      value={settingsForm.support_email}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, support_email: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]"
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="font-medium">Aviso Global para Clientes (opcional)</label>
                    <input
                      type="text"
                      value={settingsForm.global_notice ?? ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({
                          ...s,
                          global_notice: e.target.value,
                        }))
                      }
                      placeholder="Ex.: Feriado nacional — emissões retomam amanhã às 8h."
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    Salvar Configurações Globais
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="font-display text-base font-semibold">
                    Auditoria ({filteredAudit.length})
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Buscar detalhes ou e-mail..."
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    />
                    <select
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs"
                    >
                      <option value="todos">Todas as ações</option>
                      {Object.entries(ACTION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredAudit.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Nenhum registro de auditoria encontrado.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {filteredAudit.slice(0, 80).map((log) => (
                      <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {ACTION_LABELS[log.action] ?? log.action}
                            {log.target_email ? ` · ${log.target_email}` : ''}
                          </p>
                          <p className="text-slate-500">{log.details}</p>
                        </div>
                        <span className="font-mono text-slate-400 shrink-0">
                          {formatDateTimeSP(log.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      {/* Preview Proof Modal */}
      {previewProof ? (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-2xl w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Comprovante — {previewProof.proof.company_name}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {previewProof.proof.file_name} · {formatCurrencyBRL(previewProof.proof.amount)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {previewProof.proof.mime_type.startsWith('image/') ? (
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => !z)}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1"
                  >
                    {previewZoom ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                    <span>{previewZoom ? 'Reduzir' : 'Zoom'}</span>
                  </button>
                ) : null}
                <a
                  href={previewProof.url}
                  download={previewProof.proof.file_name}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewProof(null)}
                  className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-200 flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-2 overflow-auto max-h-[65vh] flex justify-center">
              {previewProof.proof.mime_type === 'application/pdf' ? (
                <iframe
                  src={previewProof.url}
                  title="Comprovante PDF"
                  className="w-full h-[55vh] rounded-lg"
                />
              ) : (
                <img
                  src={previewProof.url}
                  alt="Comprovante Pix"
                  className={`rounded-lg object-contain transition-transform ${
                    previewZoom ? 'scale-150 origin-top' : 'max-h-[55vh]'
                  }`}
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Approve Proof Modal */}
      {approveModal ? (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-4">
            <h3 className="font-display text-base font-semibold">
              Aprovar {approveModal.company_name}
            </h3>
            <div className="grid grid-cols-4 gap-2">
              {[7, 30, 90, 365].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setApproveDays(d)}
                  className={`h-9 rounded-lg text-xs font-semibold border ${
                    approveDays === d
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {d} dias
                </button>
              ))}
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Limite mensal de NFS-e</label>
              <input
                type="number"
                min={1}
                value={approveLimit}
                onChange={(e) => setApproveLimit(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Observação (opcional)</label>
              <input
                type="text"
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveModal(null)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => approveProofMutation.mutate()}
                disabled={approveProofMutation.isPending}
                className="h-10 px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {approveProofMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>Confirmar Aprovação</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Reject Proof Modal */}
      {rejectModal ? (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-4">
            <h3 className="font-display text-base font-semibold">
              Rejeitar Comprovante
            </h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Motivo opcional (ex.: comprovante ilegível)..."
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => rejectProofMutation.mutate()}
                disabled={rejectProofMutation.isPending}
                className="h-10 px-4 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Confirmar Rejeição
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Account Drawer Modal */}
      {drawerAccount ? (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="max-w-xl w-full h-full bg-white dark:bg-[#131B24] border-l border-slate-200 dark:border-slate-800 p-6 overflow-y-auto space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold">
                  {getCompanyDisplayName(drawerAccount)}
                </h3>
                <p className="text-xs text-slate-500 font-mono">{drawerAccount.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerAccount(null)}
                className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-200 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F14] border border-slate-200 dark:border-slate-800 overflow-x-auto">
              {([
                { key: 'subscription', label: 'Assinatura' },
                { key: 'proofs', label: 'Comprovantes' },
                { key: 'nfse', label: 'NFS-e' },
                { key: 'das_quotes', label: 'DAS & Orçamentos' },
              ] as const).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setDrawerSubTab(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    drawerSubTab === t.key
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {drawerSubTab === 'subscription' ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-medium">Limite mensal NFS-e</label>
                    <input
                      type="number"
                      value={drawerLimit}
                      onChange={(e) => setDrawerLimit(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Validade do plano</label>
                    <input
                      type="date"
                      value={drawerExpires}
                      onChange={(e) => setDrawerExpires(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="font-medium">Notas do Administrador</label>
                  <textarea
                    rows={3}
                    value={drawerNotes}
                    onChange={(e) => setDrawerNotes(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveDrawerAccount}
                  className="w-full h-10 rounded-xl bg-emerald-600 text-white font-semibold"
                >
                  Salvar Alterações de Assinatura
                </button>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-semibold">Ações de Status</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSetAccountStatus(drawerAccount, 'active')}
                      className="h-9 rounded-lg bg-emerald-500/15 text-emerald-500 font-semibold"
                    >
                      Ativar / Reativar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAccountStatus(drawerAccount, 'pending_payment')}
                      className="h-9 rounded-lg bg-amber-500/15 text-amber-500 font-semibold"
                    >
                      Marcar Pendente
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAccountStatus(drawerAccount, 'expired')}
                      className="h-9 rounded-lg bg-orange-500/15 text-orange-500 font-semibold"
                    >
                      Marcar Vencido
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAccountStatus(drawerAccount, 'blocked')}
                      className="h-9 rounded-lg bg-rose-500/15 text-rose-500 font-semibold"
                    >
                      Bloquear Conta
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {drawerSubTab === 'proofs' ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {proofs.filter((p) => p.user_id === drawerAccount.user_id).map((p) => (
                  <div key={p.id} className="py-2.5 flex justify-between">
                    <span>
                      {p.file_name} · {formatCurrencyBRL(p.amount)}
                    </span>
                    <span className="font-semibold">{p.status}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {drawerSubTab === 'nfse' ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {allNfse.filter((n) => n.user_id === drawerAccount.user_id).map((n) => (
                  <div key={n.id} className="py-2.5 flex justify-between">
                    <span>
                      {n.protocol} · {n.cliente_nome}
                    </span>
                    <span className="font-mono">{formatCurrencyBRL(n.valor)}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {drawerSubTab === 'das_quotes' ? (
              <div className="space-y-4 text-xs">
                <p className="font-semibold">
                  Guias DAS ({allDas.filter((d) => d.user_id === drawerAccount.user_id).length})
                </p>
                <p className="font-semibold">
                  Orçamentos ({allQuotes.filter((q) => q.user_id === drawerAccount.user_id).length})
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* View NFS-e Mask Modal */}
      {viewMaskModal ? (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold font-mono">
                {viewMaskModal.protocol}
              </h3>
              <button
                type="button"
                onClick={() => setViewMaskModal(null)}
                className="h-8 w-8 rounded-lg text-slate-400 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="whitespace-pre-wrap text-xs bg-slate-50 dark:bg-[#0B0F14] p-4 rounded-xl border border-slate-200 dark:border-slate-800 max-h-80 overflow-y-auto">
              {viewMaskModal.formatted_message}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
