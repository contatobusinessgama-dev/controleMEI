import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Download,
  Edit3,
  Copy,
  Upload,
  FileText,
  Receipt,
  Trash2,
  RotateCcw,
  X,
  Loader2,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  OperationType,
  storage,
  timestampToIso,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useBusinessProfile } from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import type { DasPayment, DasStatus } from '../types/database';
import {
  MONTH_NAMES_PT,
  blobToDataUrl,
  formatCurrencyBRL,
  formatDateBR,
  getTodayISO,
  maskCurrencyInput,
  numberToCurrencyInput,
  parseCurrencyInput,
} from '../utils/br';

function getEffectiveStatus(item: DasPayment, todayIso: string): DasStatus {
  if (item.status === 'pago') return 'pago';
  if (item.vencimento < todayIso) return 'vencido';
  return 'pendente';
}

function buildDueDate(ano: number, mes: number, dueDay: number): string {
  const nextMonth = mes === 12 ? 1 : mes + 1;
  const nextYear = mes === 12 ? ano + 1 : ano;
  const maxDayInMonth = new Date(nextYear, nextMonth, 0).getDate();
  const safeDay = Math.min(Math.max(1, dueDay), maxDayInMonth);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function DasPage() {
  const { user, authReady } = useAuth();
  const { profile } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, string>>({});
  const [editingItem, setEditingItem] = useState<DasPayment | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  const [modalValor, setModalValor] = useState('');
  const [modalVencimento, setModalVencimento] = useState('');
  const [modalCodigo, setModalCodigo] = useState('');
  const [modalObs, setModalObs] = useState('');

  const yearOptions = useMemo(() => {
    const base = currentYear;
    return [base - 2, base - 1, base, base + 1];
  }, [currentYear]);

  const {
    data: payments = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<DasPayment[], Error>({
    queryKey: ['dasPayments', user?.uid, selectedYear],
    enabled: authReady && Boolean(user),
    queryFn: async () => {
      const path = `users/${user!.uid}/das_payments`;
      try {
        const q = query(
          collection(db, 'users', user!.uid, 'das_payments'),
          where('user_id', '==', user!.uid),
          where('ano', '==', selectedYear),
          limit(12)
        );
        const snap = await getDocs(q);
        const list: DasPayment[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            ano: Number(data.ano),
            mes: Number(data.mes),
            competencia: String(data.competencia),
            vencimento: String(data.vencimento),
            valor: Number(data.valor ?? 0),
            status: (data.status as DasStatus) ?? 'pendente',
            codigo_barras_ou_pix: (data.codigo_barras_ou_pix as string | null) ?? null,
            guia_path: (data.guia_path as string | null) ?? null,
            comprovante_path: (data.comprovante_path as string | null) ?? null,
            observacoes: (data.observacoes as string | null) ?? null,
            pago_em: (data.pago_em as string | null) ?? null,
            updated_at: timestampToIso(data.updated_at),
          };
        });
        list.sort((a, b) => a.mes - b.mes);
        return list;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  const todayIso = getTodayISO();

  const summary = useMemo(() => {
    let totalPago = 0;
    let totalAberto = 0;
    let mesesPagos = 0;
    let vencidas = 0;

    for (const p of payments) {
      const effective = getEffectiveStatus(p, todayIso);
      const val = Number(p.valor) || 0;
      if (effective === 'pago') {
        totalPago += val;
        mesesPagos += 1;
      } else {
        totalAberto += val;
        if (effective === 'vencido') vencidas += 1;
      }
    }

    return { totalPago, totalAberto, mesesPagos, vencidas };
  }, [payments, todayIso]);

  const generateYearMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Usuário não autenticado.');
      const defaultAmount = Number(profile?.default_das_amount ?? 0);
      const dueDay = Number(profile?.default_das_due_day ?? 20);
      const existingMap = new Map(payments.map((p) => [p.mes, p]));

      const batch = writeBatch(db);
      let inserted = 0;
      let updated = 0;

      for (let mes = 1; mes <= 12; mes++) {
        const docId = `${selectedYear}-${String(mes).padStart(2, '0')}`;
        const docRef = doc(db, 'users', user.uid, 'das_payments', docId);
        const existing = existingMap.get(mes);

        if (!existing) {
          batch.set(docRef, {
            user_id: user.uid,
            ano: selectedYear,
            mes,
            competencia: docId,
            vencimento: buildDueDate(selectedYear, mes, dueDay),
            valor: defaultAmount,
            status: 'pendente' as DasStatus,
            codigo_barras_ou_pix: null,
            guia_path: null,
            comprovante_path: null,
            observacoes: null,
            pago_em: null,
            updated_at: serverTimestamp(),
          });
          inserted += 1;
        } else if (
          existing.status !== 'pago' &&
          Number(existing.valor) === 0 &&
          defaultAmount > 0
        ) {
          batch.update(docRef, {
            valor: defaultAmount,
            updated_at: serverTimestamp(),
          });
          updated += 1;
        }
      }

      if (inserted > 0 || updated > 0) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.WRITE,
            `users/${user.uid}/das_payments`
          );
        }
      }

      return { inserted, updated };
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({
        queryKey: ['dasPayments', user?.uid, selectedYear],
      });
      if (res.inserted === 0 && res.updated === 0) {
        showToast({
          title: `Todos os 12 meses de ${selectedYear} já estão gerados`,
          variant: 'info',
        });
      } else {
        showToast({
          title: `Competências de ${selectedYear} atualizadas`,
          description: `${res.inserted} mês(es) criado(s) e ${res.updated} ajustado(s) com o valor padrão.`,
          variant: 'success',
        });
      }
    },
    onError: (err: Error) => {
      showToast({
        title: 'Erro ao gerar meses do ano',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const updatePaymentMutation = useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<DasPayment>;
    }) => {
      const path = `users/${user!.uid}/das_payments/${id}`;
      try {
        await updateDoc(doc(db, 'users', user!.uid, 'das_payments', id), {
          ...patch,
          updated_at: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['dasPayments', user?.uid, selectedYear],
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Erro ao atualizar guia DAS',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const handleTogglePaid = async (item: DasPayment) => {
    const isPaid = item.status === 'pago';
    await updatePaymentMutation.mutateAsync({
      id: item.id,
      patch: {
        status: isPaid ? 'pendente' : 'pago',
        pago_em: isPaid ? null : new Date().toISOString(),
      },
    });
    showToast({
      title: isPaid
        ? `${MONTH_NAMES_PT[item.mes - 1]} reaberto como pendente`
        : `${MONTH_NAMES_PT[item.mes - 1]} marcado como pago`,
      variant: 'success',
    });
  };

  const handleInlineValueCommit = async (item: DasPayment) => {
    const draft = inlineDrafts[item.id];
    if (draft === undefined) return;
    const numeric = parseCurrencyInput(draft);
    setInlineDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    if (numeric === Number(item.valor)) return;
    await updatePaymentMutation.mutateAsync({
      id: item.id,
      patch: { valor: numeric },
    });
    showToast({
      title: `Valor de ${MONTH_NAMES_PT[item.mes - 1]} atualizado`,
      variant: 'success',
    });
  };

  const openEditModal = (item: DasPayment) => {
    setEditingItem(item);
    setModalValor(numberToCurrencyInput(Number(item.valor)));
    setModalVencimento(item.vencimento);
    setModalCodigo(item.codigo_barras_ou_pix ?? '');
    setModalObs(item.observacoes ?? '');
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const valorNum = parseCurrencyInput(modalValor);
    await updatePaymentMutation.mutateAsync({
      id: editingItem.id,
      patch: {
        valor: valorNum,
        vencimento: modalVencimento,
        codigo_barras_ou_pix: modalCodigo.trim() || null,
        observacoes: modalObs.trim() || null,
      },
    });
    setEditingItem(null);
    showToast({
      title: 'Alterações salvas',
      variant: 'success',
    });
  };

  const handleUploadDoc = async (
    item: DasPayment,
    kind: 'guia' | 'comprovante',
    file: File
  ) => {
    if (!user) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast({
        title: 'Arquivo muito grande',
        description: 'Tamanho máximo permitido: 10 MB.',
        variant: 'warning',
      });
      return;
    }

    const key = `${item.id}-${kind}`;
    setUploadingKey(key);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const cloudPath = `das_docs/${user.uid}/${item.ano}/${String(item.mes).padStart(2, '0')}/${kind}-${Date.now()}.${ext}`;
      let savedRef = '';

      try {
        const sRef = storageRef(storage, cloudPath);
        await uploadBytes(sRef, file, { contentType: file.type });
        savedRef = cloudPath;
      } catch {
        // Fallback to private Firestore document for files <= 650 KB
        if (file.size > 650 * 1024) {
          throw new Error(
            'Arquivo maior que 650 KB e o bucket de Storage ainda não foi ativado.'
          );
        }
        const dataUrl = await blobToDataUrl(file);
        if (dataUrl.length > 940000) {
          throw new Error('Arquivo excedeu o limite de armazenamento.');
        }
        const fileId = `${item.competencia}-${kind}-${Date.now()}`;
        const fileDocPath = `users/${user.uid}/das_files/${fileId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'das_files', fileId), {
            user_id: user.uid,
            file_name: file.name.slice(0, 200),
            mime_type: file.type || 'application/pdf',
            data_url: dataUrl,
            created_at: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, fileDocPath);
        }
        savedRef = `firestore:${fileId}`;
      }

      const oldPath = kind === 'guia' ? item.guia_path : item.comprovante_path;
      if (oldPath) {
        if (oldPath.startsWith('firestore:')) {
          const oldId = oldPath.slice('firestore:'.length);
          await deleteDoc(doc(db, 'users', user.uid, 'das_files', oldId)).catch(() => {});
        } else {
          await deleteObject(storageRef(storage, oldPath)).catch(() => {});
        }
      }

      const patch =
        kind === 'guia' ? { guia_path: savedRef } : { comprovante_path: savedRef };
      await updatePaymentMutation.mutateAsync({ id: item.id, patch });

      setEditingItem((prev) => (prev && prev.id === item.id ? { ...prev, ...patch } : prev));

      showToast({
        title: kind === 'guia' ? 'Guia anexada' : 'Comprovante anexado',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Erro ao enviar arquivo',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    } finally {
      setUploadingKey(null);
    }
  };

  const handleDownloadDoc = async (path: string, filename: string) => {
    if (!user) return;
    try {
      let downloadHref = '';
      if (path.startsWith('firestore:')) {
        const fileId = path.slice('firestore:'.length);
        const filePath = `users/${user.uid}/das_files/${fileId}`;
        try {
          const snap = await getDoc(doc(db, 'users', user.uid, 'das_files', fileId));
          if (!snap.exists()) throw new Error('Arquivo não encontrado.');
          downloadHref = String(snap.data().data_url ?? '');
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, filePath);
        }
      } else {
        downloadHref = await getDownloadURL(storageRef(storage, path));
      }

      const anchor = document.createElement('a');
      anchor.href = downloadHref;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err) {
      showToast({
        title: 'Erro ao baixar documento',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleRemoveDoc = async (item: DasPayment, kind: 'guia' | 'comprovante') => {
    if (!user) return;
    const path = kind === 'guia' ? item.guia_path : item.comprovante_path;
    if (!path) return;
    try {
      if (path.startsWith('firestore:')) {
        const fileId = path.slice('firestore:'.length);
        await deleteDoc(doc(db, 'users', user.uid, 'das_files', fileId));
      } else {
        await deleteObject(storageRef(storage, path)).catch(() => {});
      }
      const patch = kind === 'guia' ? { guia_path: null } : { comprovante_path: null };
      await updatePaymentMutation.mutateAsync({ id: item.id, patch });
      setEditingItem((prev) => (prev && prev.id === item.id ? { ...prev, ...patch } : prev));
      showToast({ title: 'Arquivo removido', variant: 'info' });
    } catch (err) {
      showToast({
        title: 'Erro ao remover arquivo',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleExportCsv = () => {
    if (payments.length === 0) {
      showToast({
        title: 'Nenhum mês para exportar',
        description: 'Gere os meses do ano antes de exportar.',
        variant: 'warning',
      });
      return;
    }

    const headers = [
      'Competência',
      'Mês',
      'Vencimento',
      'Valor (R$)',
      'Status',
      'Pago em',
      'Código de Barras / Pix',
      'Observações',
    ];

    const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;

    const rows = payments.map((p) => {
      const effective = getEffectiveStatus(p, todayIso);
      const statusLabel =
        effective === 'pago' ? 'Pago' : effective === 'vencido' ? 'Vencido' : 'Pendente';
      return [
        p.competencia,
        `${MONTH_NAMES_PT[p.mes - 1]}/${p.ano}`,
        formatDateBR(p.vencimento),
        Number(p.valor).toFixed(2).replace('.', ','),
        statusLabel,
        p.pago_em ? formatDateBR(p.pago_em.slice(0, 10)) : '',
        p.codigo_barras_ou_pix ?? '',
        p.observacoes ?? '',
      ]
        .map(escapeCsv)
        .join(';');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(';'), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `das-${selectedYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderStatusBadge = (status: DasStatus) => {
    if (status === 'pago') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-xs font-medium whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Pago
        </span>
      );
    }
    if (status === 'vencido') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-rose-500/25 bg-rose-500/12 text-rose-700 dark:text-rose-300 text-xs font-medium whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5" />
          Vencido
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300 text-xs font-medium whitespace-nowrap">
        <Clock className="h-3.5 w-3.5" />
        Pendente
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Gestão de DAS
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Controle mensal das guias DAS-MEI, vencimentos, códigos Pix/barras e comprovantes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Selecionar ano"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131B24] text-sm font-medium text-slate-900 dark:text-slate-100 font-mono"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => generateYearMutation.mutate()}
            disabled={generateYearMutation.isPending}
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            {generateYearMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CalendarPlus className="h-4 w-4" />
            )}
            <span>Gerar meses do ano</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131B24] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar CSV do ano</span>
          </button>
        </div>
      </div>

      {summary.vencidas > 0 ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
          <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-200">
            Atenção: você possui <strong className="font-semibold">{summary.vencidas}</strong> guia(s) vencida(s) em {selectedYear}. Regularize para manter o CNPJ MEI em dia.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Pago em {selectedYear}
          </p>
          <p className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatCurrencyBRL(summary.totalPago)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total em Aberto / Pendente
          </p>
          <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatCurrencyBRL(summary.totalAberto)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Meses Pagos no Ano
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {summary.mesesPagos}/12
            </p>
            {summary.vencidas > 0 ? (
              <span className="text-xs font-medium text-rose-500">
                {summary.vencidas} vencida(s)
              </span>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Sem atrasos
              </span>
            )}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-16 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse"
            />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 flex items-center justify-between gap-4">
          <p className="text-sm text-rose-700 dark:text-rose-200">
            Não foi possível carregar as guias DAS de {selectedYear}.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-medium"
          >
            Tentar novamente
          </button>
        </div>
      ) : payments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131B24] p-10 text-center space-y-3">
          <CalendarPlus className="h-9 w-9 mx-auto text-emerald-500" />
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Nenhum mês gerado para {selectedYear}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Clique no botão abaixo para criar automaticamente os 12 meses de {selectedYear} usando o valor padrão e o dia de vencimento configurados no seu Perfil.
            </p>
          </div>
          <button
            type="button"
            onClick={() => generateYearMutation.mutate()}
            disabled={generateYearMutation.isPending}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>Gerar 12 meses de {selectedYear}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="hidden md:block rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-[#0F151D]">
                    <th className="py-3.5 px-4">Competência</th>
                    <th className="py-3.5 px-4">Vencimento</th>
                    <th className="py-3.5 px-4">Valor (R$)</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Anexos</th>
                    <th className="py-3.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {payments.map((item) => {
                    const effectiveStatus = getEffectiveStatus(item, todayIso);
                    const draftVal =
                      inlineDrafts[item.id] ?? numberToCurrencyInput(Number(item.valor));

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                          {MONTH_NAMES_PT[item.mes - 1]}/{item.ano}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatDateBR(item.vencimento)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="relative w-32">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                              R$
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={`Valor de ${MONTH_NAMES_PT[item.mes - 1]}`}
                              value={draftVal}
                              onChange={(e) =>
                                setInlineDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: maskCurrencyInput(e.target.value),
                                }))
                              }
                              onBlur={() => handleInlineValueCommit(item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              className="w-full h-9 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B0F14] font-mono text-xs text-right tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                            />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {renderStatusBadge(effectiveStatus)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {item.guia_path ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleDownloadDoc(
                                    item.guia_path!,
                                    `guia-das-${item.competencia}.pdf`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <FileText className="h-3.5 w-3.5 text-emerald-500" />
                                Guia
                              </button>
                            ) : null}
                            {item.comprovante_path ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleDownloadDoc(
                                    item.comprovante_path!,
                                    `comprovante-das-${item.competencia}.pdf`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Receipt className="h-3.5 w-3.5 text-sky-500" />
                                Comp.
                              </button>
                            ) : null}
                            {!item.guia_path && !item.comprovante_path ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Detalhes</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleTogglePaid(item)}
                              className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                                item.status === 'pago'
                                  ? 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              }`}
                            >
                              {item.status === 'pago' ? (
                                <>
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span>Reabrir</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Marcar como Pago</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:hidden">
            {payments.map((item) => {
              const effectiveStatus = getEffectiveStatus(item, todayIso);
              const draftVal =
                inlineDrafts[item.id] ?? numberToCurrencyInput(Number(item.valor));

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-4 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {MONTH_NAMES_PT[item.mes - 1]}/{item.ano}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        Vencimento: {formatDateBR(item.vencimento)}
                      </p>
                    </div>
                    {renderStatusBadge(effectiveStatus)}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                        R$
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Valor de ${MONTH_NAMES_PT[item.mes - 1]}`}
                        value={draftVal}
                        onChange={(e) =>
                          setInlineDrafts((prev) => ({
                            ...prev,
                            [item.id]: maskCurrencyInput(e.target.value),
                          }))
                        }
                        onBlur={() => handleInlineValueCommit(item)}
                        className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>Editar</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePaid(item)}
                      className={`flex-1 h-11 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                        item.status === 'pago'
                          ? 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      {item.status === 'pago' ? (
                        <>
                          <RotateCcw className="h-4 w-4" />
                          <span>Reabrir</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Marcar como Pago</span>
                        </>
                      )}
                    </button>

                    {item.guia_path ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadDoc(
                            item.guia_path!,
                            `guia-das-${item.competencia}.pdf`
                          )
                        }
                        aria-label="Baixar guia PDF"
                        className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400"
                      >
                        <FileText className="h-4 w-4" />
                      </button>
                    ) : null}

                    {item.comprovante_path ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadDoc(
                            item.comprovante_path!,
                            `comprovante-das-${item.competencia}.pdf`
                          )
                        }
                        aria-label="Baixar comprovante"
                        className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400"
                      >
                        <Receipt className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {editingItem ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  DAS — {MONTH_NAMES_PT[editingItem.mes - 1]}/{editingItem.ano}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Edite detalhes, código de pagamento e anexos privados
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Fechar modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Valor (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={modalValor}
                      onChange={(e) => setModalValor(maskCurrencyInput(e.target.value))}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={modalVencimento}
                    onChange={(e) => setModalVencimento(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Código de barras / Pix Copia e Cola
                  </label>
                  {modalCodigo.trim() ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(modalCodigo);
                        showToast({ title: 'Código copiado', variant: 'success' });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      <Copy className="h-3 w-3" />
                      Copiar
                    </button>
                  ) : null}
                </div>
                <textarea
                  rows={2}
                  value={modalCodigo}
                  onChange={(e) => setModalCodigo(e.target.value)}
                  placeholder="Cole aqui a linha digitável ou código Pix..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Observações
                </label>
                <textarea
                  rows={2}
                  value={modalObs}
                  onChange={(e) => setModalObs(e.target.value)}
                  placeholder="Anotações sobre este pagamento..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Documentos (Armazenamento privado)
                </p>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="h-4 w-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-white">
                        Guia do DAS (PDF/Imagem)
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {editingItem.guia_path ? 'Arquivo anexado' : 'Nenhum arquivo enviado'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {editingItem.guia_path ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadDoc(
                              editingItem.guia_path!,
                              `guia-das-${editingItem.competencia}.pdf`
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Baixar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveDoc(editingItem, 'guia')}
                          aria-label="Remover guia"
                          className="h-8 w-8 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                    <label className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
                      {uploadingKey === `${editingItem.id}-guia` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{editingItem.guia_path ? 'Trocar' : 'Enviar'}</span>
                      <input
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadDoc(editingItem, 'guia', file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Receipt className="h-4 w-4 text-sky-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-white">
                        Comprovante de pagamento
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {editingItem.comprovante_path
                          ? 'Arquivo anexado'
                          : 'Nenhum arquivo enviado'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {editingItem.comprovante_path ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadDoc(
                              editingItem.comprovante_path!,
                              `comprovante-das-${editingItem.competencia}.pdf`
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Baixar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveDoc(editingItem, 'comprovante')}
                          aria-label="Remover comprovante"
                          className="h-8 w-8 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                    <label className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
                      {uploadingKey === `${editingItem.id}-comprovante` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{editingItem.comprovante_path ? 'Trocar' : 'Enviar'}</span>
                      <input
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadDoc(editingItem, 'comprovante', file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={updatePaymentMutation.isPending}
                  className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
                >
                  {updatePaymentMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
