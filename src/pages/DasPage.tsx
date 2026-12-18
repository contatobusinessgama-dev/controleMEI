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
  CheckSquare,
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
import type { DasPayment } from '../types/database';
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

type PgmeiStatus = 'liquidado' | 'a_vencer' | 'vencido' | 'nao_apurado';

function getPgmeiStatus(item: DasPayment, todayIso: string): PgmeiStatus {
  if (item.status === 'pago') return 'liquidado';
  if (item.apurado === false) return 'nao_apurado';
  if (item.vencimento < todayIso) return 'vencido';
  return 'a_vencer';
}

function buildDueDate(ano: number, mes: number, dueDay: number): string {
  const nextMonth = mes === 12 ? 1 : mes + 1;
  const nextYear = mes === 12 ? ano + 1 : ano;
  const maxDayInMonth = new Date(nextYear, nextMonth, 0).getDate();
  const safeDay = Math.min(Math.max(1, dueDay), maxDayInMonth);
  const date = new Date(nextYear, nextMonth - 1, safeDay);
  const dayOfWeek = date.getDay();
  if (dayOfWeek === 6) {
    date.setDate(date.getDate() + 2);
  } else if (dayOfWeek === 0) {
    date.setDate(date.getDate() + 1);
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DasPage() {
  const { user, authReady } = useAuth();
  const { profile } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const currentYear = new Date().getFullYear();
  const [draftYear, setDraftYear] = useState<number>(currentYear);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingItem, setEditingItem] = useState<DasPayment | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  const [modalApurado, setModalApurado] = useState(true);
  const [modalBeneficioInss, setModalBeneficioInss] = useState(false);
  const [modalPrincipal, setModalPrincipal] = useState('');
  const [modalMulta, setModalMulta] = useState('');
  const [modalJuros, setModalJuros] = useState('');
  const [modalVencimento, setModalVencimento] = useState('');
  const [modalDataAcolhimento, setModalDataAcolhimento] = useState('');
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
          const valorNum = Number(data.valor ?? 0);
          const principalNum =
            data.principal !== undefined && data.principal !== null
              ? Number(data.principal)
              : valorNum;
          const multaNum = Number(data.multa ?? 0);
          const jurosNum = Number(data.juros ?? 0);
          const statusVal = (data.status as DasPayment['status']) ?? 'pendente';
          const pagoEmVal = (data.pago_em as string | null) ?? null;
          const apuradoVal =
            typeof data.apurado === 'boolean'
              ? data.apurado
              : statusVal === 'pago' || valorNum > 0;
          const acolhimentoVal =
            (data.data_acolhimento as string | null) ??
            (pagoEmVal ? pagoEmVal.slice(0, 10) : null);

          return {
            id: d.id,
            user_id: String(data.user_id),
            ano: Number(data.ano),
            mes: Number(data.mes),
            competencia: String(data.competencia),
            vencimento: String(data.vencimento),
            valor: valorNum,
            principal: principalNum,
            multa: multaNum,
            juros: jurosNum,
            apurado: apuradoVal,
            beneficio_inss: Boolean(data.beneficio_inss ?? false),
            data_acolhimento: acolhimentoVal,
            status: statusVal,
            codigo_barras_ou_pix: (data.codigo_barras_ou_pix as string | null) ?? null,
            guia_path: (data.guia_path as string | null) ?? null,
            comprovante_path: (data.comprovante_path as string | null) ?? null,
            observacoes: (data.observacoes as string | null) ?? null,
            pago_em: pagoEmVal,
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
    let mesesLiquidados = 0;
    let vencidas = 0;

    for (const p of payments) {
      const pgmei = getPgmeiStatus(p, todayIso);
      const val = Number(p.valor) || 0;
      if (pgmei === 'liquidado') {
        totalPago += val;
        mesesLiquidados += 1;
      } else {
        if (pgmei !== 'nao_apurado') {
          totalAberto += val;
        }
        if (pgmei === 'vencido') vencidas += 1;
      }
    }

    return { totalPago, totalAberto, mesesLiquidados, vencidas };
  }, [payments, todayIso]);

  const handleConfirmYear = () => {
    setSelectedIds([]);
    if (draftYear !== selectedYear) {
      setSelectedYear(draftYear);
    } else {
      refetch();
    }
  };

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
            principal: defaultAmount,
            multa: 0,
            juros: 0,
            apurado: defaultAmount > 0,
            beneficio_inss: false,
            data_acolhimento: null,
            status: 'pendente' as DasPayment['status'],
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
            principal: defaultAmount,
            multa: 0,
            juros: 0,
            apurado: true,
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
          title: `Períodos de ${selectedYear} atualizados`,
          description: `${res.inserted} período(s) criado(s) e ${res.updated} ajustado(s).`,
          variant: 'success',
        });
      }
    },
    onError: (err: Error) => {
      showToast({
        title: 'Erro ao gerar períodos do ano',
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
      patch: Record<string, unknown>;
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

  const batchStatusMutation = useMutation({
    mutationFn: async ({
      ids,
      markPaid,
    }: {
      ids: string[];
      markPaid: boolean;
    }) => {
      if (!user || ids.length === 0) return;
      const batch = writeBatch(db);
      const nowIso = new Date().toISOString();
      const acolhimentoIso = nowIso.slice(0, 10);

      for (const id of ids) {
        const ref = doc(db, 'users', user.uid, 'das_payments', id);
        batch.update(ref, {
          status: markPaid ? 'pago' : 'pendente',
          pago_em: markPaid ? nowIso : null,
          data_acolhimento: markPaid ? acolhimentoIso : null,
          updated_at: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `users/${user.uid}/das_payments`
        );
      }
    },
    onSuccess: (_res, vars) => {
      setSelectedIds([]);
      queryClient.invalidateQueries({
        queryKey: ['dasPayments', user?.uid, selectedYear],
      });
      showToast({
        title: vars.markPaid
          ? `${vars.ids.length} período(s) liquidado(s)`
          : `${vars.ids.length} período(s) reaberto(s)`,
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Erro na ação em lote',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const handleTogglePaid = async (item: DasPayment) => {
    const isPaid = item.status === 'pago';
    const nowIso = new Date().toISOString();
    await updatePaymentMutation.mutateAsync({
      id: item.id,
      patch: {
        status: isPaid ? 'pendente' : 'pago',
        pago_em: isPaid ? null : nowIso,
        data_acolhimento: isPaid ? null : nowIso.slice(0, 10),
      },
    });
    showToast({
      title: isPaid
        ? `${MONTH_NAMES_PT[item.mes - 1]} reaberto`
        : `${MONTH_NAMES_PT[item.mes - 1]} marcado como Liquidado`,
      variant: 'success',
    });
  };

  const handleToggleApurado = async (item: DasPayment) => {
    const nextVal = !(item.apurado ?? true);
    await updatePaymentMutation.mutateAsync({
      id: item.id,
      patch: { apurado: nextVal },
    });
  };

  const handleToggleBeneficioInss = async (item: DasPayment) => {
    const nextVal = !Boolean(item.beneficio_inss);
    await updatePaymentMutation.mutateAsync({
      id: item.id,
      patch: { beneficio_inss: nextVal },
    });
  };

  const allSelected =
    payments.length > 0 && payments.every((p) => selectedIds.includes(p.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(payments.map((p) => p.id));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const openEditModal = (item: DasPayment) => {
    const principalVal =
      item.principal !== undefined && item.principal !== null
        ? Number(item.principal)
        : Number(item.valor ?? 0);
    setEditingItem(item);
    setModalApurado(item.apurado ?? true);
    setModalBeneficioInss(Boolean(item.beneficio_inss));
    setModalPrincipal(numberToCurrencyInput(principalVal));
    setModalMulta(numberToCurrencyInput(Number(item.multa ?? 0)));
    setModalJuros(numberToCurrencyInput(Number(item.juros ?? 0)));
    setModalVencimento(item.vencimento);
    setModalDataAcolhimento(item.data_acolhimento ?? '');
    setModalCodigo(item.codigo_barras_ou_pix ?? '');
    setModalObs(item.observacoes ?? '');
  };

  const modalTotalCalc = useMemo(() => {
    return (
      parseCurrencyInput(modalPrincipal) +
      parseCurrencyInput(modalMulta) +
      parseCurrencyInput(modalJuros)
    );
  }, [modalPrincipal, modalMulta, modalJuros]);

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const principalNum = parseCurrencyInput(modalPrincipal);
    const multaNum = parseCurrencyInput(modalMulta);
    const jurosNum = parseCurrencyInput(modalJuros);
    const totalNum = principalNum + multaNum + jurosNum;

    await updatePaymentMutation.mutateAsync({
      id: editingItem.id,
      patch: {
        valor: totalNum,
        principal: principalNum,
        multa: multaNum,
        juros: jurosNum,
        apurado: modalApurado,
        beneficio_inss: modalBeneficioInss,
        vencimento: modalVencimento,
        data_acolhimento: modalDataAcolhimento.trim() || null,
        codigo_barras_ou_pix: modalCodigo.trim() || null,
        observacoes: modalObs.trim() || null,
      },
    });
    setEditingItem(null);
    showToast({
      title: 'Período atualizado',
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
        title: 'Nenhum período para exportar',
        description: 'Gere os meses do ano antes de exportar.',
        variant: 'warning',
      });
      return;
    }

    const headers = [
      'Período de Apuração',
      'Apurado',
      'Benefício INSS',
      'Situação',
      'Principal (R$)',
      'Multa (R$)',
      'Juros (R$)',
      'Total (R$)',
      'Data de Vencimento',
      'Data de Acolhimento',
      'Código de Barras / Pix',
      'Observações',
    ];

    const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;

    const rows = payments.map((p) => {
      const pgmei = getPgmeiStatus(p, todayIso);
      const situacaoLabel =
        pgmei === 'liquidado'
          ? 'Liquidado'
          : pgmei === 'vencido'
          ? 'Vencido'
          : pgmei === 'nao_apurado'
          ? 'Não Apurado'
          : 'A Vencer';
      return [
        `${MONTH_NAMES_PT[p.mes - 1]}/${p.ano}`,
        p.apurado === false ? 'Não' : 'Sim',
        p.beneficio_inss ? 'Sim' : 'Não',
        situacaoLabel,
        Number(p.principal ?? p.valor).toFixed(2).replace('.', ','),
        Number(p.multa ?? 0).toFixed(2).replace('.', ','),
        Number(p.juros ?? 0).toFixed(2).replace('.', ','),
        Number(p.valor).toFixed(2).replace('.', ','),
        formatDateBR(p.vencimento),
        p.data_acolhimento ? formatDateBR(p.data_acolhimento) : '',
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
    link.download = `pgmei-das-${selectedYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderSituacao = (status: PgmeiStatus) => {
    if (status === 'liquidado') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 text-xs whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Liquidado
        </span>
      );
    }
    if (status === 'vencido') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400 text-xs whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5" />
          Vencido
        </span>
      );
    }
    if (status === 'nao_apurado') {
      return (
        <span className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400 text-xs whitespace-nowrap">
          Não Apurado
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 text-xs whitespace-nowrap">
        <Clock className="h-3.5 w-3.5" />
        A Vencer
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Gestão de DAS (PGMEI)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Apuração mensal no padrão PGMEI com vencimentos em dias úteis, multa/juros e anexos privados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] px-3 py-1.5">
            <label
              htmlFor="das-year-select"
              className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              Informe o Ano-Calendário:
            </label>
            <select
              id="das-year-select"
              value={draftYear}
              onChange={(e) => setDraftYear(Number(e.target.value))}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleConfirmYear}
              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
            >
              Ok
            </button>
          </div>

          <button
            type="button"
            onClick={() => generateYearMutation.mutate()}
            disabled={generateYearMutation.isPending}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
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
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131B24] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar CSV</span>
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
            Total em Aberto ({selectedYear})
          </p>
          <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatCurrencyBRL(summary.totalAberto)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Meses Liquidados
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {summary.mesesLiquidados}/12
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
            Não foi possível carregar os períodos de {selectedYear}.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="min-h-[44px] px-4 rounded-xl bg-rose-600 text-white text-xs font-medium"
          >
            Tentar novamente
          </button>
        </div>
      ) : payments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131B24] p-10 text-center space-y-3">
          <CalendarPlus className="h-9 w-9 mx-auto text-emerald-500" />
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Nenhum período gerado para {selectedYear}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Clique no botão abaixo para gerar automaticamente os 12 períodos de apuração de {selectedYear} com o valor padrão e vencimento útil configurados.
            </p>
          </div>
          <button
            type="button"
            onClick={() => generateYearMutation.mutate()}
            disabled={generateYearMutation.isPending}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>Gerar 12 meses de {selectedYear}</span>
          </button>
        </div>
      ) : (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] overflow-hidden shadow-sm">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F151D] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0" />
              <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                Selecione o(s) período(s) de apuração:
              </p>
            </div>

            {selectedIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedIds.length} selecionado(s)
                </span>
                <button
                  type="button"
                  disabled={batchStatusMutation.isPending}
                  onClick={() =>
                    batchStatusMutation.mutate({ ids: selectedIds, markPaid: true })
                  }
                  className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Liquidar selecionados</span>
                </button>
                <button
                  type="button"
                  disabled={batchStatusMutation.isPending}
                  onClick={() =>
                    batchStatusMutation.mutate({ ids: selectedIds, markPaid: false })
                  }
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reabrir selecionados</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0D131B] text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <th rowSpan={2} className="py-2.5 px-3 text-center align-middle w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="Selecionar todos os períodos"
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    />
                  </th>
                  <th rowSpan={2} className="py-2.5 px-3 align-middle whitespace-nowrap">
                    Período de Apuração
                  </th>
                  <th rowSpan={2} className="py-2.5 px-3 text-center align-middle whitespace-nowrap">
                    Apurado
                  </th>
                  <th rowSpan={2} className="py-2.5 px-3 text-center align-middle whitespace-nowrap">
                    Benefício INSS
                  </th>
                  <th rowSpan={2} className="py-2.5 px-3 text-center align-middle whitespace-nowrap">
                    Situação
                  </th>
                  <th
                    colSpan={6}
                    className="py-2 px-3 text-center border-b border-l border-slate-200 dark:border-slate-800 text-sky-800 dark:text-sky-300 whitespace-nowrap"
                  >
                    Resumo do DAS a ser gerado
                  </th>
                  <th rowSpan={2} className="py-2.5 px-3 text-right align-middle border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    Ações
                  </th>
                </tr>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0D131B] text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-3 text-right border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    Principal
                  </th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Multa</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Juros</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Total</th>
                  <th className="py-2 px-3 text-center whitespace-nowrap">
                    Data de Vencimento
                  </th>
                  <th className="py-2 px-3 text-center whitespace-nowrap">
                    Data de Acolhimento
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {payments.map((item) => {
                  const pgmei = getPgmeiStatus(item, todayIso);
                  const isApurado = item.apurado !== false;
                  const hideResumoNumbers = !isApurado || pgmei === 'liquidado';
                  const principalVal = Number(item.principal ?? item.valor ?? 0);
                  const multaVal = Number(item.multa ?? 0);
                  const jurosVal = Number(item.juros ?? 0);
                  const totalVal = Number(item.valor ?? principalVal + multaVal + jurosVal);
                  const acolhimentoDate =
                    item.data_acolhimento || item.vencimento;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(item.id)}
                          onChange={() => toggleSelectRow(item.id)}
                          aria-label={`Selecionar ${MONTH_NAMES_PT[item.mes - 1]}/${item.ano}`}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {MONTH_NAMES_PT[item.mes - 1]}/{item.ano}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleApurado(item)}
                          title="Clique para alternar apuração"
                          className={`px-2 py-0.5 rounded font-medium transition-colors ${
                            isApurado
                              ? 'text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                              : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                          }`}
                        >
                          {isApurado ? 'Sim' : 'Não'}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={Boolean(item.beneficio_inss)}
                          onChange={() => handleToggleBeneficioInss(item)}
                          aria-label={`Benefício INSS em ${MONTH_NAMES_PT[item.mes - 1]}`}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {renderSituacao(pgmei)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatCurrencyBRL(principalVal)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatCurrencyBRL(multaVal)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatCurrencyBRL(jurosVal)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatCurrencyBRL(totalVal)}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatDateBR(item.vencimento)}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {hideResumoNumbers ? '-' : formatDateBR(acolhimentoDate)}
                      </td>
                      <td className="py-3 px-3 text-right border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.guia_path ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadDoc(
                                  item.guia_path!,
                                  `guia-das-${item.competencia}.pdf`
                                )
                              }
                              title="Baixar Guia PDF"
                              className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                            >
                              <FileText className="h-3.5 w-3.5" />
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
                              title="Baixar Comprovante"
                              className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Detalhes</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePaid(item)}
                            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors ${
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
                                <span>Liquidar</span>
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

          <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
            {payments.map((item) => {
              const pgmei = getPgmeiStatus(item, todayIso);
              const isApurado = item.apurado !== false;
              const hideResumoNumbers = !isApurado || pgmei === 'liquidado';
              const principalVal = Number(item.principal ?? item.valor ?? 0);
              const multaVal = Number(item.multa ?? 0);
              const jurosVal = Number(item.juros ?? 0);
              const totalVal = Number(item.valor ?? principalVal + multaVal + jurosVal);

              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <label className="flex items-center gap-2.5 cursor-pointer min-h-[28px]">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelectRow(item.id)}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {MONTH_NAMES_PT[item.mes - 1]}/{item.ano}
                      </span>
                    </label>
                    {renderSituacao(pgmei)}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleApurado(item)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] flex items-center justify-between text-slate-700 dark:text-slate-200"
                    >
                      <span>Apurado:</span>
                      <strong className="font-semibold">{isApurado ? 'Sim' : 'Não'}</strong>
                    </button>

                    <label className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] flex items-center justify-between text-slate-700 dark:text-slate-200 cursor-pointer">
                      <span>Benefício INSS:</span>
                      <input
                        type="checkbox"
                        checked={Boolean(item.beneficio_inss)}
                        onChange={() => handleToggleBeneficioInss(item)}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                      />
                    </label>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Total DAS:</span>{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {hideResumoNumbers ? '-' : formatCurrencyBRL(totalVal)}
                      </strong>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 dark:text-slate-400">Vencimento:</span>{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {hideResumoNumbers ? '-' : formatDateBR(item.vencimento)}
                      </strong>
                    </div>
                    {!hideResumoNumbers && (multaVal > 0 || jurosVal > 0) ? (
                      <div className="col-span-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        Principal {formatCurrencyBRL(principalVal)} · Multa{' '}
                        {formatCurrencyBRL(multaVal)} · Juros {formatCurrencyBRL(jurosVal)}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>Detalhes</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTogglePaid(item)}
                      className={`flex-1 min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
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
                          <span>Liquidar</span>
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
                        className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400"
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
                        className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400"
                      >
                        <Receipt className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {editingItem ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  DAS — {MONTH_NAMES_PT[editingItem.mes - 1]}/{editingItem.ano}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Apuração PGMEI, valores, datas, Pix/código de barras e anexos privados
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Fechar modal"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Período apurado</span>
                  <input
                    type="checkbox"
                    checked={modalApurado}
                    onChange={(e) => setModalApurado(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                </label>

                <label className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Benefício INSS</span>
                  <input
                    type="checkbox"
                    checked={modalBeneficioInss}
                    onChange={(e) => setModalBeneficioInss(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Principal (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={modalPrincipal}
                      onChange={(e) => setModalPrincipal(maskCurrencyInput(e.target.value))}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-base sm:text-sm tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Multa (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={modalMulta}
                      onChange={(e) => setModalMulta(maskCurrencyInput(e.target.value))}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-base sm:text-sm tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Juros (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={modalJuros}
                      onChange={(e) => setModalJuros(maskCurrencyInput(e.target.value))}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-base sm:text-sm tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Total do DAS
                </span>
                <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {formatCurrencyBRL(modalTotalCalc)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Data de Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={modalVencimento}
                    onChange={(e) => setModalVencimento(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Data de Acolhimento
                  </label>
                  <input
                    type="date"
                    value={modalDataAcolhimento}
                    onChange={(e) => setModalDataAcolhimento(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm text-slate-900 dark:text-slate-100"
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
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] font-mono text-base sm:text-xs text-slate-900 dark:text-slate-100"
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
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-sm text-slate-900 dark:text-slate-100"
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
                          className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Baixar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveDoc(editingItem, 'guia')}
                          aria-label="Remover guia"
                          className="h-9 w-9 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                    <label className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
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
                          className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Baixar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveDoc(editingItem, 'comprovante')}
                          aria-label="Remover comprovante"
                          className="h-9 w-9 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                    <label className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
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
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={updatePaymentMutation.isPending}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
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
