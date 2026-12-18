import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Send,
  Copy,
  Check,
  Search,
  ExternalLink,
  MapPin,
  Loader2,
  FileCheck2,
  Clock,
  Ban,
  CheckCircle2,
  X,
  MessageSquare,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  OperationType,
  timestampToIso,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useBusinessProfile } from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import type { NfsePrefillFromQuote, NfseRequest, NfseStatus } from '../types/database';
import {
  UF_LIST,
  DEFAULT_NFSE_TEMPLATE,
  DEFAULT_NFSE_WHATSAPP,
  buildWhatsappUrl,
  fetchAddressByCep,
  formatCompetenciaPT,
  formatCurrencyBRL,
  formatFullAddress,
  getCompanyDisplayName,
  getCurrentCompetencia,
  isSafeHttpUrl,
  isValidCpfOrCnpj,
  maskCep,
  maskCpfCnpj,
  maskCurrencyInput,
  maskPhone,
  normalizeWhatsappNumber,
  numberToCurrencyInput,
  onlyDigits,
  parseCurrencyInput,
  renderNfseTemplate,
} from '../utils/br';

const nfseFormSchema = z.object({
  cliente_nome: z
    .string()
    .trim()
    .min(2, 'Informe o nome ou razão social do tomador.')
    .max(160, 'Máximo de 160 caracteres.'),
  documento: z
    .string()
    .trim()
    .refine((v) => isValidCpfOrCnpj(v), 'CPF ou CNPJ inválido. Verifique os dígitos.'),
  inscricao_estadual: z.string().trim().max(40).optional(),
  email: z.string().trim().email('Informe um e-mail válido do tomador.').max(160),
  whatsapp: z.string().trim().max(30).optional(),
  cep: z
    .string()
    .trim()
    .refine((v) => onlyDigits(v).length === 8, 'CEP deve conter 8 dígitos.'),
  rua: z.string().trim().min(2, 'Informe o logradouro / rua.').max(160),
  numero: z.string().trim().min(1, 'Informe o número.').max(30),
  complemento: z.string().trim().max(100).optional(),
  bairro: z.string().trim().min(2, 'Informe o bairro.').max(100),
  cidade: z.string().trim().min(2, 'Informe a cidade.').max(100),
  uf: z.string().trim().length(2, 'Selecione a UF.'),
  competencia: z.string().regex(/^\d{4}-\d{2}$/, 'Selecione a competência (mês/ano).'),
  valor: z.number().positive('O valor do serviço deve ser maior que zero.'),
  descricao_servico: z
    .string()
    .trim()
    .min(5, 'Descreva o serviço prestado (mínimo 5 caracteres).')
    .max(4000),
  observacoes: z.string().trim().max(1000).optional(),
});

const STATUS_META: Record<
  NfseStatus,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pendente: {
    label: 'Pendente',
    className:
      'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    icon: Clock,
  },
  enviada: {
    label: 'Enviada',
    className:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
    icon: Send,
  },
  emitida: {
    label: 'Emitida',
    className:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    icon: CheckCircle2,
  },
  cancelada: {
    label: 'Cancelada',
    className:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
    icon: Ban,
  },
};

export function NfsePage() {
  const { user, authReady } = useAuth();
  const { profile } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const location = useLocation();

  const [clienteNome, setClienteNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [inscricaoEstadual, setInscricaoEstadual] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [cep, setCep] = useState('');
  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');
  const [competencia, setCompetencia] = useState(getCurrentCompetencia());
  const [valorInput, setValorInput] = useState('');
  const [descricaoServico, setDescricaoServico] = useState('');
  const [observacoes, setObservacoes] = useState('');

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [cepLoading, setCepLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedLive, setCopiedLive] = useState(false);
  const [mobileView, setMobileView] = useState<'form' | 'preview'>('form');

  const [confirmModal, setConfirmModal] = useState<{
    record: NfseRequest;
    waUrl: string;
    webhookStatus: string | null;
  } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | NfseStatus>('todos');

  useEffect(() => {
    const state = location.state as { prefillFromQuote?: NfsePrefillFromQuote } | null;
    if (state?.prefillFromQuote) {
      const p = state.prefillFromQuote;
      if (p.cliente_nome) setClienteNome(p.cliente_nome);
      if (p.documento) setDocumento(maskCpfCnpj(p.documento));
      if (p.email) setEmail(p.email);
      if (p.whatsapp) setWhatsapp(maskPhone(p.whatsapp));
      if (p.endereco) setRua(p.endereco);
      if (p.descricao_servico) setDescricaoServico(p.descricao_servico);
      if (typeof p.valor === 'number' && p.valor > 0) {
        setValorInput(numberToCurrencyInput(p.valor));
      }
      showToast({
        title: 'Dados importados do orçamento',
        description: 'Complete o CEP/endereço se necessário e envie a solicitação.',
        variant: 'info',
      });
      window.history.replaceState({}, document.title);
    }
  }, [location.state, showToast]);

  const {
    data: history = [],
    isLoading: historyLoading,
    isError: historyError,
    refetch: refetchHistory,
  } = useQuery<NfseRequest[], Error>({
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
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  const nextEstimatedProtocol = useMemo(() => {
    const year = new Date().getFullYear();
    const prefix = `NFSE-${year}-`;
    let maxSeq = 0;
    for (const item of history) {
      if (item.protocol.startsWith(prefix)) {
        const num = parseInt(item.protocol.slice(prefix.length), 10);
        if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }, [history]);

  const numericValor = useMemo(() => parseCurrencyInput(valorInput), [valorInput]);

  const buildRenderedMessage = (protocolLabel: string) => {
    const template = profile?.nfse_message_template || DEFAULT_NFSE_TEMPLATE;
    const fullAddress = formatFullAddress({
      rua,
      numero,
      complemento,
      bairro,
      cidade,
      uf,
      cep,
    });
    return renderNfseTemplate(template, {
      protocolo: protocolLabel,
      empresa: getCompanyDisplayName(profile),
      cnpj_empresa: profile?.cnpj?.trim() || 'Não informado',
      cliente: clienteNome,
      documento,
      ie: inscricaoEstadual,
      email,
      whatsapp_cliente: whatsapp,
      endereco: fullAddress,
      competencia: formatCompetenciaPT(competencia),
      valor: formatCurrencyBRL(numericValor),
      descricao: descricaoServico,
      observacoes,
    });
  };

  const livePreviewText = buildRenderedMessage(nextEstimatedProtocol);

  const handleCepLookup = async (rawCep?: string) => {
    const targetCep = rawCep ?? cep;
    const digits = onlyDigits(targetCep);
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const addr = await fetchAddressByCep(digits);
      if (!addr) {
        showToast({
          title: 'CEP não encontrado',
          description: 'Preencha o endereço manualmente.',
          variant: 'warning',
        });
        return;
      }
      setRua(addr.rua);
      setBairro(addr.bairro);
      setCidade(addr.cidade);
      setUf(addr.uf);
      if (addr.complemento && !complemento) {
        setComplemento(addr.complemento);
      }
    } catch {
      showToast({
        title: 'Erro ao consultar CEP',
        description: 'Verifique sua conexão ou preencha manualmente.',
        variant: 'error',
      });
    } finally {
      setCepLoading(false);
    }
  };

  const triggerExternalLink = (url: string) => {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleCopyText = async (text: string, isLive = false) => {
    try {
      await navigator.clipboard.writeText(text);
      if (isLive) {
        setCopiedLive(true);
        setTimeout(() => setCopiedLive(false), 2000);
      }
      showToast({
        title: 'Máscara copiada',
        description: 'Texto pronto para colar no WhatsApp.',
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Não foi possível copiar automaticamente',
        variant: 'warning',
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !user) return;

    const payloadToValidate = {
      cliente_nome: clienteNome,
      documento,
      inscricao_estadual: inscricaoEstadual,
      email,
      whatsapp,
      cep,
      rua,
      numero,
      complemento,
      bairro,
      cidade,
      uf: uf.toUpperCase(),
      competencia,
      valor: numericValor,
      descricao_servico: descricaoServico,
      observacoes,
    };

    const parsed = nfseFormSchema.safeParse(payloadToValidate);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form');
        if (!nextErrors[field]) nextErrors[field] = issue.message;
      }
      setFormErrors(nextErrors);
      showToast({
        title: 'Revise os campos obrigatórios',
        description: parsed.error.issues[0]?.message,
        variant: 'warning',
      });
      return;
    }

    setFormErrors({});
    setIsSubmitting(true);

    try {
      const protocol = nextEstimatedProtocol;
      const finalMessage = buildRenderedMessage(protocol);
      const docRef = doc(collection(db, 'users', user.uid, 'nfse_requests'));
      const path = `users/${user.uid}/nfse_requests/${docRef.id}`;

      const insertPayload = {
        user_id: user.uid,
        protocol,
        status: 'enviada' as NfseStatus,
        cliente_nome: parsed.data.cliente_nome,
        documento: maskCpfCnpj(parsed.data.documento),
        inscricao_estadual: parsed.data.inscricao_estadual || null,
        email: parsed.data.email,
        whatsapp: parsed.data.whatsapp ? maskPhone(parsed.data.whatsapp) : null,
        cep: maskCep(parsed.data.cep),
        rua: parsed.data.rua,
        numero: parsed.data.numero,
        complemento: parsed.data.complemento || null,
        bairro: parsed.data.bairro,
        cidade: parsed.data.cidade,
        uf: parsed.data.uf.toUpperCase(),
        competencia: parsed.data.competencia,
        valor: parsed.data.valor,
        descricao_servico: parsed.data.descricao_servico,
        observacoes: parsed.data.observacoes || null,
        formatted_message: finalMessage,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };

      try {
        await setDoc(docRef, insertPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }

      const nowIso = new Date().toISOString();
      const savedRecord: NfseRequest = {
        ...insertPayload,
        id: docRef.id,
        created_at: nowIso,
        updated_at: nowIso,
      };

      queryClient.invalidateQueries({ queryKey: ['nfseRequests', user.uid] });

      const targetPhone = normalizeWhatsappNumber(
        profile?.nfse_whatsapp_target,
        DEFAULT_NFSE_WHATSAPP
      );
      const waUrl = buildWhatsappUrl(profile?.nfse_whatsapp_target, finalMessage);

      let webhookStatus: string | null = null;
      const webhookUrl = profile?.whatsapp_webhook_url?.trim();
      if (webhookUrl && isSafeHttpUrl(webhookUrl)) {
        try {
          const resp = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              protocol: savedRecord.protocol,
              phone: targetPhone,
              message: finalMessage,
              payload: savedRecord,
            }),
          });
          if (resp.ok) {
            webhookStatus = 'Disparo automático via Webhook realizado com sucesso.';
          } else {
            webhookStatus = `Webhook respondeu com status ${resp.status}. Use o botão do WhatsApp abaixo como garantia.`;
          }
        } catch {
          webhookStatus =
            'Não foi possível contatar o Webhook (verifique CORS/URL). Use o botão do WhatsApp abaixo.';
        }
      } else {
        triggerExternalLink(waUrl);
      }

      setConfirmModal({
        record: savedRecord,
        waUrl,
        webhookStatus,
      });

      showToast({
        title: `Solicitação ${savedRecord.protocol} salva!`,
        description: webhookStatus ?? 'Link do WhatsApp preparado com sucesso.',
        variant: 'success',
      });

      setClienteNome('');
      setDocumento('');
      setInscricaoEstadual('');
      setEmail('');
      setWhatsapp('');
      setCep('');
      setRua('');
      setNumero('');
      setComplemento('');
      setBairro('');
      setCidade('');
      setUf('');
      setValorInput('');
      setDescricaoServico('');
      setObservacoes('');
    } catch (err) {
      showToast({
        title: 'Erro ao salvar solicitação',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: NfseStatus }) => {
      const path = `users/${user!.uid}/nfse_requests/${id}`;
      try {
        await updateDoc(doc(db, 'users', user!.uid, 'nfse_requests', id), {
          status,
          updated_at: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nfseRequests', user?.uid] });
      showToast({ title: 'Status da NFS-e atualizado', variant: 'success' });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Erro ao atualizar status',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const filteredHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'todos' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.cliente_nome.toLowerCase().includes(q) ||
        item.documento.toLowerCase().includes(q) ||
        item.protocol.toLowerCase().includes(q)
      );
    });
  }, [history, searchTerm, statusFilter]);

  const inputCls = (field?: string) =>
    `w-full h-11 px-3.5 rounded-xl border text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 ${
      field && formErrors[field]
        ? 'border-rose-500 dark:border-rose-500'
        : 'border-slate-200 dark:border-slate-700/80'
    }`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Emissão de NFS-e
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Preencha os dados do tomador, gere o protocolo e envie a solicitação formatada para o WhatsApp.
          </p>
        </div>
        <div className="flex lg:hidden items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131B24] border border-slate-200 dark:border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setMobileView('form')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              mobileView === 'form'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Formulário
          </button>
          <button
            type="button"
            onClick={() => setMobileView('preview')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              mobileView === 'preview'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Prévia WhatsApp
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className={`lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-6 ${
            mobileView === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Dados do Tomador (Cliente)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome / Razão Social *
                </label>
                <input
                  type="text"
                  value={clienteNome}
                  onChange={(e) => setClienteNome(e.target.value)}
                  placeholder="Nome completo ou razão social do cliente"
                  className={inputCls('cliente_nome')}
                />
                {formErrors.cliente_nome ? (
                  <p className="text-xs text-rose-500">{formErrors.cliente_nome}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  CPF ou CNPJ *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={documento}
                  onChange={(e) => setDocumento(maskCpfCnpj(e.target.value))}
                  placeholder="Digite apenas números"
                  className={`${inputCls('documento')} font-mono`}
                />
                {formErrors.documento ? (
                  <p className="text-xs text-rose-500">{formErrors.documento}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Inscrição Estadual (opcional)
                </label>
                <input
                  type="text"
                  value={inscricaoEstadual}
                  onChange={(e) => setInscricaoEstadual(e.target.value)}
                  placeholder="Se houver"
                  className={inputCls('inscricao_estadual')}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  E-mail *
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="cliente@empresa.com.br"
                  className={inputCls('email')}
                />
                {formErrors.email ? (
                  <p className="text-xs text-rose-500">{formErrors.email}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  WhatsApp do cliente (opcional)
                </label>
                <input
                  type="tel"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(maskPhone(e.target.value))}
                  placeholder="(31) 99999-9999"
                  className={inputCls('whatsapp')}
                />
              </div>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Endereço do Tomador
              </h2>
              {cepLoading ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-emerald-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Consultando CEP...
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  CEP *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={cep}
                    onChange={(e) => {
                      const masked = maskCep(e.target.value);
                      setCep(masked);
                      if (onlyDigits(masked).length === 8) {
                        handleCepLookup(masked);
                      }
                    }}
                    placeholder="30130-000"
                    className={`${inputCls('cep')} font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => handleCepLookup()}
                    disabled={cepLoading || onlyDigits(cep).length !== 8}
                    aria-label="Buscar CEP"
                    className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors shrink-0"
                  >
                    <MapPin className="h-4 w-4" />
                  </button>
                </div>
                {formErrors.cep ? (
                  <p className="text-xs text-rose-500">{formErrors.cep}</p>
                ) : null}
              </div>

              <div className="sm:col-span-4 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Rua / Logradouro *
                </label>
                <input
                  type="text"
                  value={rua}
                  onChange={(e) => setRua(e.target.value)}
                  placeholder="Av. Afonso Pena"
                  className={inputCls('rua')}
                />
                {formErrors.rua ? (
                  <p className="text-xs text-rose-500">{formErrors.rua}</p>
                ) : null}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Número *
                </label>
                <input
                  type="text"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  placeholder="1500"
                  className={inputCls('numero')}
                />
                {formErrors.numero ? (
                  <p className="text-xs text-rose-500">{formErrors.numero}</p>
                ) : null}
              </div>

              <div className="sm:col-span-4 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Complemento (opcional)
                </label>
                <input
                  type="text"
                  value={complemento}
                  onChange={(e) => setComplemento(e.target.value)}
                  placeholder="Sala, bloco, apto..."
                  className={inputCls('complemento')}
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bairro *
                </label>
                <input
                  type="text"
                  value={bairro}
                  onChange={(e) => setBairro(e.target.value)}
                  placeholder="Centro"
                  className={inputCls('bairro')}
                />
                {formErrors.bairro ? (
                  <p className="text-xs text-rose-500">{formErrors.bairro}</p>
                ) : null}
              </div>

              <div className="sm:col-span-3 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Cidade *
                </label>
                <input
                  type="text"
                  value={cidade}
                  onChange={(e) => setCidade(e.target.value)}
                  placeholder="Belo Horizonte"
                  className={inputCls('cidade')}
                />
                {formErrors.cidade ? (
                  <p className="text-xs text-rose-500">{formErrors.cidade}</p>
                ) : null}
              </div>

              <div className="sm:col-span-1 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  UF *
                </label>
                <select
                  value={uf}
                  onChange={(e) => setUf(e.target.value)}
                  className={inputCls('uf')}
                >
                  <option value="">UF</option>
                  {UF_LIST.map((stateCode) => (
                    <option key={stateCode} value={stateCode}>
                      {stateCode}
                    </option>
                  ))}
                </select>
                {formErrors.uf ? (
                  <p className="text-xs text-rose-500">{formErrors.uf}</p>
                ) : null}
              </div>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Dados do Serviço
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Competência (Mês/Ano) *
                </label>
                <input
                  type="month"
                  value={competencia}
                  onChange={(e) => setCompetencia(e.target.value)}
                  className={inputCls('competencia')}
                />
                {formErrors.competencia ? (
                  <p className="text-xs text-rose-500">{formErrors.competencia}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Valor do Serviço (R$) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={valorInput}
                    onChange={(e) => setValorInput(maskCurrencyInput(e.target.value))}
                    placeholder="0,00"
                    className={`${inputCls('valor')} pl-10 font-mono tabular-nums`}
                  />
                </div>
                {formErrors.valor ? (
                  <p className="text-xs text-rose-500">{formErrors.valor}</p>
                ) : null}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Descrição do Serviço *
                </label>
                <textarea
                  rows={4}
                  value={descricaoServico}
                  onChange={(e) => setDescricaoServico(e.target.value)}
                  placeholder="Descreva detalhadamente o serviço prestado para constar na nota fiscal..."
                  className={`w-full p-3.5 rounded-xl border text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 ${
                    formErrors.descricao_servico
                      ? 'border-rose-500'
                      : 'border-slate-200 dark:border-slate-700/80'
                  }`}
                />
                {formErrors.descricao_servico ? (
                  <p className="text-xs text-rose-500">{formErrors.descricao_servico}</p>
                ) : null}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Observações (opcional)
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Ex.: Pagamento via Pix, vencimento dia 15..."
                  className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Salvando e enviando...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>Salvar e Enviar pelo WhatsApp</span>
                </>
              )}
            </button>
          </div>
        </form>

        <aside
          className={`lg:col-span-5 lg:sticky lg:top-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-4 ${
            mobileView === 'form' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Máscara ao vivo (WhatsApp)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Destino:{' '}
                <span className="font-mono">
                  {maskPhone(
                    normalizeWhatsappNumber(
                      profile?.nfse_whatsapp_target,
                      DEFAULT_NFSE_WHATSAPP
                    ).replace(/^55/, '')
                  ) || '(31) 98427-9865'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopyText(livePreviewText, true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {copiedLive ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>

          <div className="rounded-xl border border-emerald-500/20 bg-slate-50 dark:bg-[#0B0F14] p-4 max-h-[540px] overflow-y-auto">
            <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200">
              {livePreviewText}
            </pre>
          </div>

          {profile?.whatsapp_webhook_url ? (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">
              Envio automático via Webhook configurado no Perfil.
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Linhas opcionais vazias (IE, WhatsApp do cliente e Observações) são ocultadas automaticamente.
            </p>
          )}
        </aside>
      </div>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Histórico de solicitações
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {history.length} solicitação(ões) registrada(s)
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente, CPF/CNPJ ou protocolo..."
                className="w-full sm:w-72 h-11 sm:h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F14] border border-slate-200 dark:border-slate-800 overflow-x-auto">
              {(['todos', 'pendente', 'enviada', 'emitida', 'cancelada'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {st === 'todos' ? 'Todas' : STATUS_META[st].label}
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {historyLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : historyError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between gap-4">
            <p className="text-sm text-rose-600 dark:text-rose-300">
              Não foi possível carregar o histórico de NFS-e.
            </p>
            <button
              type="button"
              onClick={() => refetchHistory()}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
            >
              Tentar novamente
            </button>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
            <FileCheck2 className="h-8 w-8 mx-auto text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma solicitação encontrada
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preencha o formulário acima para registrar e enviar sua primeira solicitação de NFS-e.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredHistory.map((item) => {
              const meta = STATUS_META[item.status] ?? STATUS_META.enviada;
              const StatusIcon = meta.icon;
              const resendUrl = buildWhatsappUrl(
                profile?.nfse_whatsapp_target,
                item.formatted_message
              );

              return (
                <div
                  key={item.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {item.protocol}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.cliente_nome}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium ${meta.className}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {meta.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{item.documento}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatCompetenciaPT(item.competencia)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
                        {formatCurrencyBRL(item.valor)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Alterar status de ${item.protocol}`}
                      value={item.status}
                      onChange={(e) =>
                        updateStatusMutation.mutate({
                          id: item.id,
                          status: e.target.value as NfseStatus,
                        })
                      }
                      className="min-h-[40px] sm:h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="pendente">Pendente</option>
                      <option value="enviada">Enviada</option>
                      <option value="emitida">Emitida</option>
                      <option value="cancelada">Cancelada</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => handleCopyText(item.formatted_message)}
                      className="min-h-[40px] sm:h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar dados</span>
                    </button>

                    <a
                      href={resendUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] sm:h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Reenviar no Zap</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {confirmModal ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Solicitação registrada
                  </h3>
                  <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                    {confirmModal.record.protocol}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                aria-label="Fechar janela"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {confirmModal.webhookStatus ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                {confirmModal.webhookStatus}
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Caso o navegador tenha bloqueado a abertura automática do WhatsApp, clique no botão abaixo para abrir a conversa com a mensagem pronta.
              </p>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3.5 max-h-52 overflow-y-auto">
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-300">
                {confirmModal.record.formatted_message}
              </pre>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <a
                href={confirmModal.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Abrir WhatsApp agora</span>
              </a>
              <button
                type="button"
                onClick={() => handleCopyText(confirmModal.record.formatted_message)}
                className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-2 transition-colors"
              >
                <Copy className="h-4 w-4" />
                <span>Copiar máscara</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
