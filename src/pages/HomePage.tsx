import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  FileText,
  CalendarCheck2,
  FileSpreadsheet,
  Building2,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Bell,
  BellOff,
  Copy,
  Check,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, timestampToIso } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useBusinessProfile } from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import type { DasPayment, DasStatus, NfseRequest, Quote } from '../types/database';
import {
  MONTH_NAMES_PT,
  formatCompetenciaPT,
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getTodayISO,
} from '../utils/br';

const MEI_ANNUAL_LIMIT = 81000;
const DUE_SOON_DAYS = 7;
const UPCOMING_WINDOW_DAYS = 35;
const BROWSER_ALERT_PREF_KEY = 'gestor_mei_das_browser_alerts';

function diffDaysFromToday(dateIso: string, todayIso: string): number {
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [dy, dm, dd] = dateIso.split('-').map(Number);
  if (!ty || !tm || !td || !dy || !dm || !dd) return 999;
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  return Math.round((dueUtc - todayUtc) / 86400000);
}

function formatDueCountdown(daysLeft: number): string {
  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    return abs === 1 ? 'Venceu ontem' : `Vencido há ${abs} dias`;
  }
  if (daysLeft === 0) return 'Vence hoje';
  if (daysLeft === 1) return 'Vence amanhã';
  return `Vence em ${daysLeft} dias`;
}

export function HomePage() {
  const { user, authReady } = useAuth();
  const { profile, appSettings, isAdmin } = useBusinessProfile();
  const { showToast } = useToast();

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const todayIso = getTodayISO();

  const supportsBrowserNotify =
    typeof window !== 'undefined' && 'Notification' in window;
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    try {
      const saved = localStorage.getItem(BROWSER_ALERT_PREF_KEY);
      return saved === 'on' && Notification.permission === 'granted';
    } catch {
      return false;
    }
  });
  const [copiedDasId, setCopiedDasId] = useState<string | null>(null);

  const { data: nfseList = [], isLoading: nfseLoading } = useQuery<NfseRequest[], Error>({
    queryKey: ['nfseRequests', user?.uid],
    enabled: authReady && Boolean(user),
    queryFn: async () => {
      const path = `users/${user!.uid}/nfse_requests`;
      try {
        const q = query(
          collection(db, 'users', user!.uid, 'nfse_requests'),
          where('user_id', '==', user!.uid),
          limit(100)
        );
        const snap = await getDocs(q);
        const list: NfseRequest[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: String(data.user_id),
            protocol: String(data.protocol),
            status: (data.status as NfseRequest['status']) ?? 'enviada',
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
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  const { data: dasPayments = [], isLoading: dasLoading } = useQuery<DasPayment[], Error>({
    queryKey: ['dasPayments', user?.uid, currentYear],
    enabled: authReady && Boolean(user),
    queryFn: async () => {
      const path = `users/${user!.uid}/das_payments`;
      try {
        const q = query(
          collection(db, 'users', user!.uid, 'das_payments'),
          where('user_id', '==', user!.uid),
          where('ano', '==', currentYear),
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
            principal: data.principal !== undefined ? Number(data.principal) : null,
            multa: data.multa !== undefined ? Number(data.multa) : null,
            juros: data.juros !== undefined ? Number(data.juros) : null,
            apurado: data.apurado !== undefined ? Boolean(data.apurado) : null,
            beneficio_inss:
              data.beneficio_inss !== undefined ? Boolean(data.beneficio_inss) : null,
            data_acolhimento: (data.data_acolhimento as string | null) ?? null,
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

  const { data: quotes = [], isLoading: quotesLoading } = useQuery<Quote[], Error>({
    queryKey: ['quotes', user?.uid],
    enabled: authReady && Boolean(user),
    queryFn: async () => {
      const path = `users/${user!.uid}/quotes`;
      try {
        const q = query(
          collection(db, 'users', user!.uid, 'quotes'),
          where('user_id', '==', user!.uid),
          limit(100)
        );
        const snap = await getDocs(q);
        const list: Quote[] = snap.docs.map((d) => {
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
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        return list;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  const companyName = getCompanyDisplayName(profile);
  const profileIncomplete = !profile?.cnpj?.trim() || !profile?.cidade?.trim();

  const metrics = useMemo(() => {
    const yearPrefix = `${currentYear}-`;
    const activeNfse = nfseList.filter(
      (n) => n.status !== 'cancelada' && n.competencia.startsWith(yearPrefix)
    );
    const nfseTotalYear = activeNfse.reduce((acc, n) => acc + (Number(n.valor) || 0), 0);
    const currentComp = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const nfseMonthCount = nfseList.filter(
      (n) => n.competencia === currentComp && n.status !== 'cancelada'
    ).length;

    let dasPaidCount = 0;
    let dasPaidTotal = 0;
    let dasOverdueCount = 0;
    let currentMonthDas: DasPayment | undefined;

    for (const d of dasPayments) {
      if (d.mes === currentMonth) currentMonthDas = d;
      if (d.status === 'pago') {
        dasPaidCount += 1;
        dasPaidTotal += Number(d.valor) || 0;
      } else if (d.vencimento < todayIso) {
        dasOverdueCount += 1;
      }
    }

    const approvedQuotes = quotes.filter((q) => q.status === 'aprovado');
    const approvedQuotesTotal = approvedQuotes.reduce(
      (acc, q) => acc + Math.max(0, Number(q.valor_total) - Number(q.desconto || 0)),
      0
    );

    const limitUsedPct = Math.min(100, (nfseTotalYear / MEI_ANNUAL_LIMIT) * 100);
    const remainingLimit = Math.max(0, MEI_ANNUAL_LIMIT - nfseTotalYear);

    return {
      nfseCount: activeNfse.length,
      nfseMonthCount,
      nfseTotalYear,
      dasPaidCount,
      dasPaidTotal,
      dasOverdueCount,
      currentMonthDas,
      quotesCount: quotes.length,
      approvedQuotesCount: approvedQuotes.length,
      approvedQuotesTotal,
      limitUsedPct,
      remainingLimit,
    };
  }, [nfseList, dasPayments, quotes, currentYear, currentMonth, todayIso]);

  const dasReminders = useMemo(() => {
    const pending = dasPayments
      .filter((d) => d.status !== 'pago' && d.apurado !== false)
      .map((item) => ({
        item,
        daysLeft: diffDaysFromToday(item.vencimento, todayIso),
      }))
      .sort((a, b) => a.daysLeft - b.daysLeft);

    const overdue = pending.filter((p) => p.daysLeft < 0);
    const dueToday = pending.filter((p) => p.daysLeft === 0);
    const dueSoon = pending.filter(
      (p) => p.daysLeft > 0 && p.daysLeft <= DUE_SOON_DAYS
    );
    const upcoming = pending.filter(
      (p) => p.daysLeft > DUE_SOON_DAYS && p.daysLeft <= UPCOMING_WINDOW_DAYS
    );

    const urgent = [...overdue, ...dueToday, ...dueSoon];
    const nextDue = pending.find((p) => p.daysLeft >= 0) ?? null;

    return {
      overdue,
      dueToday,
      dueSoon,
      upcoming,
      urgent,
      nextDue,
    };
  }, [dasPayments, todayIso]);

  const currentDasLabel = useMemo(() => {
    const item = metrics.currentMonthDas;
    if (!item) return 'Não gerado';
    if (item.status === 'pago') return 'Liquidado';
    if (item.apurado === false) return 'Não Apurado';
    if (item.vencimento < todayIso) return 'Vencido';
    return 'A Vencer';
  }, [metrics.currentMonthDas, todayIso]);

  const isLoading = nfseLoading || dasLoading || quotesLoading;

  useEffect(() => {
    if (dasLoading || !user) return;
    if (dasReminders.urgent.length === 0) return;

    const sessionKey = `gestor_mei_das_toast_${user.uid}_${todayIso}`;
    try {
      if (sessionStorage.getItem(sessionKey)) return;
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // continue if sessionStorage is unavailable
    }

    const overdueCount = dasReminders.overdue.length;
    const dueTodayCount = dasReminders.dueToday.length;
    const dueSoonCount = dasReminders.dueSoon.length;
    const firstUrgent = dasReminders.urgent[0];

    if (overdueCount > 0) {
      showToast({
        title: `${overdueCount} guia(s) DAS vencida(s)`,
        description: `Regularize ${MONTH_NAMES_PT[firstUrgent.item.mes - 1]}/${firstUrgent.item.ano} (${formatCurrencyBRL(firstUrgent.item.valor)}) no módulo DAS.`,
        variant: 'warning',
      });
    } else if (dueTodayCount > 0) {
      showToast({
        title: 'Guia DAS vence hoje',
        description: `${MONTH_NAMES_PT[firstUrgent.item.mes - 1]}/${firstUrgent.item.ano} · ${formatCurrencyBRL(firstUrgent.item.valor)}.`,
        variant: 'warning',
      });
    } else if (dueSoonCount > 0) {
      showToast({
        title: `Lembrete DAS: ${formatDueCountdown(firstUrgent.daysLeft)}`,
        description: `${MONTH_NAMES_PT[firstUrgent.item.mes - 1]}/${firstUrgent.item.ano} · ${formatDateBR(firstUrgent.item.vencimento)} (${formatCurrencyBRL(firstUrgent.item.valor)}).`,
        variant: 'info',
      });
    }
  }, [dasLoading, user, dasReminders, todayIso, showToast]);

  useEffect(() => {
    if (!supportsBrowserNotify || !alertsEnabled || dasLoading || !user) return;
    if (Notification.permission !== 'granted') return;

    const candidates = [
      ...dasReminders.overdue,
      ...dasReminders.dueToday,
      ...dasReminders.dueSoon.filter((p) => p.daysLeft <= 5),
    ];
    if (candidates.length === 0) return;

    const notifyKey = `gestor_mei_das_notify_${user.uid}_${todayIso}`;
    try {
      if (localStorage.getItem(notifyKey)) return;
      localStorage.setItem(notifyKey, '1');
    } catch {
      return;
    }

    const first = candidates[0];
    const body =
      candidates.length === 1
        ? `${MONTH_NAMES_PT[first.item.mes - 1]}/${first.item.ano}: ${formatDueCountdown(first.daysLeft)} (${formatCurrencyBRL(first.item.valor)}).`
        : `${candidates.length} guias DAS exigem atenção. Mais urgente: ${MONTH_NAMES_PT[first.item.mes - 1]}/${first.item.ano} (${formatDueCountdown(first.daysLeft)}).`;

    try {
      new Notification('Gestor MEI · Lembrete DAS', { body });
    } catch {
      // ignore Notification constructor errors in restricted webviews
    }
  }, [supportsBrowserNotify, alertsEnabled, dasLoading, user, dasReminders, todayIso]);

  const handleToggleBrowserAlerts = async () => {
    if (!supportsBrowserNotify) {
      showToast({
        title: 'Alertas no navegador indisponíveis',
        description: 'Os lembretes visuais continuam ativos aqui na página inicial.',
        variant: 'info',
      });
      return;
    }

    if (alertsEnabled) {
      setAlertsEnabled(false);
      try {
        localStorage.setItem(BROWSER_ALERT_PREF_KEY, 'off');
      } catch {
        // ignore
      }
      showToast({ title: 'Alertas no navegador desativados', variant: 'info' });
      return;
    }

    try {
      const permission =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();

      if (permission === 'granted') {
        setAlertsEnabled(true);
        try {
          localStorage.setItem(BROWSER_ALERT_PREF_KEY, 'on');
        } catch {
          // ignore
        }
        showToast({
          title: 'Alertas automáticos ativados',
          description: 'Você será avisado quando uma guia DAS estiver vencendo.',
          variant: 'success',
        });
      } else {
        showToast({
          title: 'Permissão negada no navegador',
          description: 'Ative as notificações nas configurações do navegador se desejar.',
          variant: 'warning',
        });
      }
    } catch {
      showToast({
        title: 'Não foi possível ativar notificações',
        description: 'Os lembretes visuais permanecem ativos nesta tela.',
        variant: 'warning',
      });
    }
  };

  const handleCopyDasCode = async (item: DasPayment) => {
    if (!item.codigo_barras_ou_pix) return;
    try {
      await navigator.clipboard.writeText(item.codigo_barras_ou_pix);
      setCopiedDasId(item.id);
      setTimeout(() => setCopiedDasId((prev) => (prev === item.id ? null : prev)), 2000);
      showToast({ title: 'Código de barras / Pix copiado', variant: 'success' });
    } catch {
      showToast({ title: 'Não foi possível copiar o código', variant: 'warning' });
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header Welcome */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Visão Geral · {MONTH_NAMES_PT[currentMonth - 1]} de {currentYear}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
              Olá, {companyName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {profile?.cnpj ? (
                <span className="font-mono">CNPJ {profile.cnpj}</span>
              ) : (
                'Gerencie notas fiscais, guias DAS, orçamentos e dados da empresa em um só lugar.'
              )}
              {!isAdmin && profile ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">
                    Cota mensal: {metrics.nfseMonthCount}/{profile.monthly_nfse_limit || 8} NFS-e
                  </span>
                </>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin ? (
              <Link
                to="/admin"
                className="min-h-[42px] px-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Abrir Painel Adm</span>
              </Link>
            ) : null}
            <Link
              to="/nfse"
              className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <FileText className="h-4 w-4" />
              <span>Nova NFS-e</span>
            </Link>
          </div>
        </div>

        {appSettings.global_notice ? (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
            {appSettings.global_notice}
          </div>
        ) : null}

        {profileIncomplete ? (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <Building2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Complete seu CNPJ, endereço e logo no Perfil para atualizar orçamentos e NFS-e automaticamente.
              </span>
            </div>
            <Link
              to="/perfil"
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Completar Perfil</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null}
      </section>

      {/* Lembretes & Notificações de Vencimento DAS */}
      {!dasLoading ? (
        <section
          aria-label="Lembretes de vencimento das guias DAS"
          className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 ${
            dasReminders.overdue.length > 0
              ? 'border-rose-500/35 bg-rose-500/10'
              : dasReminders.dueToday.length > 0 || dasReminders.dueSoon.length > 0
              ? 'border-amber-500/35 bg-amber-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24]'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              {dasReminders.overdue.length > 0 ? (
                <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5 sm:mt-0" />
              ) : dasReminders.dueToday.length > 0 || dasReminders.dueSoon.length > 0 ? (
                <Clock className="h-5 w-5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <div className="min-w-0">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {dasPayments.length === 0
                    ? `Guias DAS de ${currentYear} ainda não geradas`
                    : dasReminders.overdue.length > 0
                    ? `${dasReminders.overdue.length} guia(s) DAS vencida(s) em ${currentYear}`
                    : dasReminders.dueToday.length > 0
                    ? 'Atenção: você tem guia DAS vencendo hoje'
                    : dasReminders.dueSoon.length > 0
                    ? `${dasReminders.dueSoon.length} guia(s) DAS próxima(s) do vencimento`
                    : 'Guias DAS em dia'}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {dasPayments.length === 0
                    ? 'Gere os 12 períodos no módulo DAS para receber lembretes automáticos de vencimento.'
                    : dasReminders.urgent.length > 0
                    ? 'Pague até a data de vencimento para evitar multa e juros.'
                    : dasReminders.nextDue
                    ? `Próximo vencimento: ${MONTH_NAMES_PT[dasReminders.nextDue.item.mes - 1]}/${dasReminders.nextDue.item.ano} em ${formatDateBR(dasReminders.nextDue.item.vencimento)} (${formatDueCountdown(dasReminders.nextDue.daysLeft)}).`
                    : `Nenhum vencimento pendente nos próximos ${UPCOMING_WINDOW_DAYS} dias.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {supportsBrowserNotify ? (
                <button
                  type="button"
                  onClick={handleToggleBrowserAlerts}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    alertsEnabled
                      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-[#0B0F14] text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {alertsEnabled ? (
                    <>
                      <Bell className="h-3.5 w-3.5" />
                      <span>Alertas ativos</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="h-3.5 w-3.5" />
                      <span>Ativar alertas</span>
                    </>
                  )}
                </button>
              ) : null}

              <Link
                to="/das"
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  dasReminders.overdue.length > 0
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : dasReminders.dueToday.length > 0 || dasReminders.dueSoon.length > 0
                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                    : 'border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-[#0B0F14] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>
                  {dasPayments.length === 0
                    ? 'Gerar no DAS'
                    : dasReminders.overdue.length > 0
                    ? 'Regularizar'
                    : 'Abrir DAS'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {dasReminders.urgent.length > 0 || dasReminders.upcoming.length > 0 ? (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#0B0F14]/90 overflow-hidden">
              {[...dasReminders.urgent, ...dasReminders.upcoming.slice(0, 2)]
                .slice(0, 4)
                .map(({ item, daysLeft }) => {
                  const isOverdue = daysLeft < 0;
                  const isToday = daysLeft === 0;
                  const isSoon = daysLeft > 0 && daysLeft <= DUE_SOON_DAYS;
                  const copied = copiedDasId === item.id;

                  return (
                    <div
                      key={item.id}
                      className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {MONTH_NAMES_PT[item.mes - 1]}/{item.ano}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          Venc. {formatDateBR(item.vencimento)}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            isOverdue
                              ? 'text-rose-600 dark:text-rose-400'
                              : isToday || isSoon
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-sky-700 dark:text-sky-400'
                          }`}
                        >
                          {formatDueCountdown(daysLeft)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrencyBRL(item.valor)}
                        </span>
                        {item.codigo_barras_ou_pix ? (
                          <button
                            type="button"
                            onClick={() => handleCopyDasCode(item)}
                            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            {copied ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                <span>Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copiar Pix/Código</span>
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* KPI Cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            to="/das"
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 hover:border-emerald-500/40 transition-colors space-y-2"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>DAS · {MONTH_NAMES_PT[currentMonth - 1]}</span>
              {currentDasLabel === 'Liquidado' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : currentDasLabel === 'Vencido' ? (
                <AlertTriangle className="h-4 w-4 text-rose-500" />
              ) : (
                <Clock className="h-4 w-4 text-amber-500" />
              )}
            </div>
            <p
              className={`font-display text-xl font-bold ${
                currentDasLabel === 'Liquidado'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : currentDasLabel === 'Vencido'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {currentDasLabel}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {metrics.dasPaidCount}/12 liquidados · {formatCurrencyBRL(metrics.dasPaidTotal)}
            </p>
          </Link>

          <Link
            to="/nfse"
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 hover:border-emerald-500/40 transition-colors space-y-2"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>NFS-e em {currentYear}</span>
              <FileText className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="font-display text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {formatCurrencyBRL(metrics.nfseTotalYear)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {metrics.nfseCount} nota(s) ativa(s) no ano
            </p>
          </Link>

          <Link
            to="/orcamentos"
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 hover:border-emerald-500/40 transition-colors space-y-2"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Orçamentos Aprovados</span>
              <FileSpreadsheet className="h-4 w-4 text-sky-500" />
            </div>
            <p className="font-display text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {formatCurrencyBRL(metrics.approvedQuotesTotal)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {metrics.approvedQuotesCount} de {metrics.quotesCount} orçamento(s)
            </p>
          </Link>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Limite Anual MEI</span>
              <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                {metrics.limitUsedPct.toFixed(1)}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${metrics.limitUsedPct}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Restante: {formatCurrencyBRL(metrics.remainingLimit)} de R$ 81.000,00
            </p>
          </div>
        </section>
      )}

      {/* Quick Access Modules */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Módulos do Aplicativo
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {[
            {
              to: '/nfse',
              title: 'Emissão de NFS-e',
              desc: 'Solicite notas fiscais com validação CPF/CNPJ, CEP automático e envio por WhatsApp.',
              icon: FileText,
            },
            {
              to: '/das',
              title: 'Gestão de DAS (PGMEI)',
              desc: 'Controle apuração mensal, benefício INSS, multa, juros, vencimentos e guias.',
              icon: CalendarCheck2,
            },
            {
              to: '/orcamentos',
              title: 'Orçamentos Inteligentes',
              desc: 'Crie propostas simples com sua logomarca, ditado por voz e exportação em PDF.',
              icon: FileSpreadsheet,
            },
            {
              to: '/perfil',
              title: 'Perfil da Empresa',
              desc: 'Atualize logo, nome do app, CNPJ, tema visual e padrões do DAS.',
              icon: Building2,
            },
          ].map((mod) => {
            const Icon = mod.icon;
            return (
              <Link
                key={mod.to}
                to={mod.to}
                className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-4 sm:p-5 hover:border-emerald-500/40 transition-colors flex items-start gap-3.5 min-h-[88px]"
              >
                <div className="h-10 w-10 rounded-xl bg-emerald-500/12 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {mod.title}
                    </p>
                    <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-500 transition-colors shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {mod.desc}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Últimas NFS-e
            </h3>
            <Link
              to="/nfse"
              className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Ver todas
            </Link>
          </div>
          {nfseList.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              Nenhuma solicitação de NFS-e registrada ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {nfseList.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white truncate">
                      {item.cliente_nome}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 font-mono">
                      {item.protocol} · {formatCompetenciaPT(item.competencia)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                    {formatCurrencyBRL(item.valor)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Últimos Orçamentos
            </h3>
            <Link
              to="/orcamentos"
              className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Ver todos
            </Link>
          </div>
          {quotes.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              Nenhum orçamento salvo ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {quotes.slice(0, 4).map((q) => {
                const finalVal = Math.max(0, Number(q.valor_total) - Number(q.desconto || 0));
                return (
                  <div
                    key={q.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {q.cliente_nome}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 font-mono">
                        {q.numero} · {formatDateBR(q.created_at.slice(0, 10))}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                      {formatCurrencyBRL(finalVal)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
