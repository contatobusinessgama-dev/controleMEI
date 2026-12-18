import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  Copy,
  Check,
  Upload,
  MessageSquare,
  RefreshCw,
  LogOut,
  Clock,
  AlertTriangle,
  Ban,
  ShieldCheck,
  Loader2,
  FileCheck2,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  OperationType,
  storage,
  timestampToIso,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import {
  getEffectivePlanStatus,
  useBusinessProfile,
} from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import { AppFooter } from '../components/AppFooter';
import type { PaymentProof, PlanStatus } from '../types/database';
import {
  blobToDataUrl,
  buildWhatsappUrl,
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  maskCurrencyInput,
  numberToCurrencyInput,
  parseCurrencyInput,
} from '../utils/br';

const STATUS_DETAILS: Record<
  PlanStatus,
  {
    title: string;
    description: string;
    color: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  pending_payment: {
    title: 'Aguardando pagamento para ativação',
    description:
      'Faça o Pix abaixo e envie o comprovante para liberar seu acesso completo ao Gestor MEI.',
    color: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    icon: Clock,
  },
  awaiting_review: {
    title: 'Comprovante em análise',
    description:
      'Recebemos seu comprovante! A equipe da Serviços Gama está conferindo o pagamento para liberar sua conta.',
    color: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    icon: FileCheck2,
  },
  expired: {
    title: 'Assinatura vencida',
    description:
      'O período do seu plano expirou. Envie um novo comprovante Pix para renovar por +30 dias.',
    color: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    icon: AlertTriangle,
  },
  blocked: {
    title: 'Conta bloqueada',
    description:
      'Esta conta está temporariamente bloqueada. Entre em contato com o suporte via WhatsApp.',
    color: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    icon: Ban,
  },
  active: {
    title: 'Conta ativa',
    description: 'Seu acesso está liberado.',
    color: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    icon: ShieldCheck,
  },
};

export function PaymentPage() {
  const { user, signOut } = useAuth();
  const {
    profile,
    appSettings,
    markAwaitingReview,
    refetchProfile,
  } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const effectiveStatus = getEffectivePlanStatus(profile);
  const statusInfo = STATUS_DETAILS[effectiveStatus];
  const StatusIcon = statusInfo.icon;

  const [payerName, setPayerName] = useState(profile?.nome_fantasia || '');
  const [amountInput, setAmountInput] = useState(
    numberToCurrencyInput(appSettings.plan_price || 89)
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { data: proofs = [] } = useQuery<PaymentProof[], Error>({
    queryKey: ['myPaymentProofs', user?.uid],
    enabled: Boolean(user),
    queryFn: async () => {
      const path = 'payment_proofs';
      try {
        const q = query(
          collection(db, 'payment_proofs'),
          where('user_id', '==', user!.uid),
          limit(20)
        );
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
            status: (data.status as PaymentProof['status']) ?? 'em_analise',
            rejection_reason: (data.rejection_reason as string | null) ?? null,
            reviewed_by: (data.reviewed_by as string | null) ?? null,
            reviewed_at: (data.reviewed_at as string | null) ?? null,
            created_at: timestampToIso(data.created_at),
            updated_at: timestampToIso(data.updated_at),
          };
        });
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        return list;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  const handleCopyPix = async () => {
    try {
      await navigator.clipboard.writeText(appSettings.pix_key);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2000);
      showToast({ title: 'Chave Pix copiada', variant: 'success' });
    } catch {
      showToast({ title: 'Não foi possível copiar', variant: 'warning' });
    }
  };

  const handleUploadProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;

    if (!selectedFile) {
      showToast({
        title: 'Selecione o comprovante',
        description: 'Envie uma imagem (PNG, JPG, WebP) ou PDF até 5 MB.',
        variant: 'warning',
      });
      return;
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      showToast({
        title: 'Arquivo muito grande',
        description: 'O comprovante deve ter no máximo 5 MB.',
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const cloudPath = `payment_proofs/${user.uid}/${Date.now()}_${safeName}`;
      let storedPath = '';

      try {
        const sRef = storageRef(storage, cloudPath);
        await uploadBytes(sRef, selectedFile, { contentType: selectedFile.type });
        await getDownloadURL(sRef);
        storedPath = cloudPath;
      } catch {
        if (selectedFile.size > 650 * 1024) {
          throw new Error(
            'Arquivo maior que 650 KB e o Storage ainda não foi ativado. Envie uma imagem/PDF menor ou avise no WhatsApp.'
          );
        }
        const dataUrl = await blobToDataUrl(selectedFile);
        const fileId = `${user.uid}_${Date.now()}`;
        await setDoc(doc(db, 'payment_proof_files', fileId), {
          user_id: user.uid,
          file_name: selectedFile.name.slice(0, 200),
          mime_type: selectedFile.type || 'application/pdf',
          data_url: dataUrl,
          created_at: serverTimestamp(),
        });
        storedPath = `firestore:${fileId}`;
      }

      const proofRef = doc(collection(db, 'payment_proofs'));
      const amountVal = parseCurrencyInput(amountInput) || appSettings.plan_price;

      await setDoc(proofRef, {
        user_id: user.uid,
        user_email: user.email ?? profile?.email ?? '',
        company_name: getCompanyDisplayName(profile),
        payer_name: payerName.trim() || null,
        amount: amountVal,
        file_path: storedPath,
        file_name: selectedFile.name.slice(0, 200),
        mime_type: selectedFile.type || 'application/octet-stream',
        status: 'em_analise',
        rejection_reason: null,
        reviewed_by: null,
        reviewed_at: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      if (effectiveStatus === 'pending_payment' || effectiveStatus === 'expired') {
        await markAwaitingReview();
      }

      queryClient.invalidateQueries({ queryKey: ['myPaymentProofs', user.uid] });
      setSelectedFile(null);
      showToast({
        title: 'Comprovante enviado!',
        description: 'Seu pagamento foi enviado para análise.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Erro ao enviar comprovante',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshStatus = async () => {
    setRefreshing(true);
    try {
      await refetchProfile();
      showToast({ title: 'Status atualizado', variant: 'info' });
    } finally {
      setRefreshing(false);
    }
  };

  const supportWaUrl = buildWhatsappUrl(
    appSettings.support_whatsapp || '5531984279865',
    `Olá! Acabei de enviar o comprovante Pix do plano ${appSettings.plan_name} no Gestor MEI.\nE-mail da conta: ${user?.email || ''}\nEmpresa: ${getCompanyDisplayName(profile)}`
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100">
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-2xl space-y-5">
          <div className={`rounded-2xl border p-5 flex items-start gap-3.5 ${statusInfo.color}`}>
            <StatusIcon className="h-5 w-5 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0 flex-1">
              <h1 className="font-display text-base sm:text-lg font-bold">
                {statusInfo.title}
              </h1>
              <p className="text-xs sm:text-sm opacity-90">{statusInfo.description}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {appSettings.plan_name}
                </p>
                <p className="font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                  {formatCurrencyBRL(appSettings.plan_price)}/mês
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Limite mensal de {appSettings.default_monthly_nfse_limit} NFS-e + DAS + Orçamentos + Perfil
                </p>
              </div>

              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 space-y-1.5 sm:min-w-[240px]">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Chave Pix ({appSettings.pix_key_type})
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {appSettings.pix_key}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedPix ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copiar chave Pix</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {effectiveStatus !== 'blocked' ? (
              <form onSubmit={handleUploadProof} className="space-y-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Enviar comprovante de pagamento
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Valor pago (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={amountInput}
                      onChange={(e) => setAmountInput(maskCurrencyInput(e.target.value))}
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-base sm:text-sm tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Nome do pagador (opcional)
                    </label>
                    <input
                      type="text"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Nome exibido no Pix"
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm"
                    />
                  </div>
                </div>

                <label className="block rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] p-4 text-center cursor-pointer hover:border-emerald-500/50 transition-colors">
                  <Upload className="h-5 w-5 mx-auto text-emerald-500 mb-1.5" />
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {selectedFile
                      ? `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(0)} KB)`
                      : 'Toque para anexar comprovante (PNG, JPG, WebP ou PDF até 5 MB)'}
                  </p>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,.pdf"
                    className="hidden"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  />
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Enviando comprovante...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>Enviar comprovante para liberação</span>
                    </>
                  )}
                </button>
              </form>
            ) : null}

            {proofs.length > 0 ? (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Seus comprovantes enviados
                </p>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {proofs.slice(0, 3).map((p) => (
                    <div
                      key={p.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {p.file_name}
                        </p>
                        <p className="text-slate-500 font-mono">
                          {formatDateBR(p.created_at.slice(0, 10))} · {formatCurrencyBRL(p.amount)}
                        </p>
                        {p.rejection_reason ? (
                          <p className="text-rose-500 mt-0.5">
                            Motivo: {p.rejection_reason}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`font-semibold shrink-0 ${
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
                  ))}
                </div>
              </div>
            ) : null}

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
              <a
                href={supportWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MessageSquare className="h-4 w-4" />
                <span>Avisar no WhatsApp</span>
              </a>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRefreshStatus}
                  disabled={refreshing}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>Atualizar status</span>
                </button>

                <button
                  type="button"
                  onClick={() => signOut()}
                  className="h-10 px-3.5 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sair</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <AppFooter />
    </div>
  );
}
