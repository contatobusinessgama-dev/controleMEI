import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  deleteDoc,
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
  Save,
  FileDown,
  MessageSquare,
  Copy,
  ArrowRightCircle,
  Mic,
  MicOff,
  Search,
  Trash2,
  CopyPlus,
  Edit3,
  FileSpreadsheet,
  Briefcase,
  Loader2,
  RotateCcw,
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
import type { NfsePrefillFromQuote, Quote, QuoteStatus } from '../types/database';
import {
  formatCurrencyBRL,
  formatDateBR,
  formatFullAddress,
  getCompanyDisplayName,
  maskCpfCnpj,
  maskCurrencyInput,
  maskPhone,
  normalizeWhatsappNumber,
  numberToCurrencyInput,
  onlyDigits,
  parseCurrencyInput,
} from '../utils/br';
import { generateQuotePdf } from '../utils/quotePdf';

const quoteSchema = z.object({
  cliente_nome: z.string().trim().min(2, 'Informe o nome do cliente.').max(160),
  cliente_telefone: z.string().trim().max(30).optional(),
  cliente_documento: z.string().trim().max(20).optional(),
  cliente_email: z
    .string()
    .trim()
    .max(160)
    .refine((v) => !v || z.string().email().safeParse(v).success, 'E-mail inválido.'),
  cliente_endereco: z.string().trim().max(240).optional(),
  descricao: z.string().trim().min(5, 'Informe a descrição do orçamento.').max(8000),
  valor_total: z.number().min(0, 'O valor não pode ser negativo.'),
  desconto: z.number().min(0, 'O desconto não pode ser negativo.'),
  validade_dias: z.number().int().min(1, 'Validade mínima de 1 dia.').max(365),
  prazo_execucao: z.string().trim().max(200).optional(),
  condicoes_pagamento: z.string().trim().max(400).optional(),
});

const QUOTE_STATUS_META: Record<
  QuoteStatus,
  { label: string; className: string }
> = {
  rascunho: {
    label: 'Rascunho',
    className:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
  },
  enviado: {
    label: 'Enviado',
    className:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  aprovado: {
    label: 'Aprovado',
    className:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  recusado: {
    label: 'Recusado',
    className:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function QuotesPage() {
  const { user, authReady } = useAuth();
  const { profile } = useBusinessProfile();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNumero, setEditingNumero] = useState<string | null>(null);

  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [clienteDocumento, setClienteDocumento] = useState('');
  const [clienteEmail, setClienteEmail] = useState('');
  const [clienteEndereco, setClienteEndereco] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valorInput, setValorInput] = useState('');
  const [descontoInput, setDescontoInput] = useState('');
  const [validadeDias, setValidadeDias] = useState('7');
  const [prazoExecucao, setPrazoExecucao] = useState('');
  const [condicoesPagamento, setCondicoesPagamento] = useState('');

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [mobileView, setMobileView] = useState<'form' | 'preview'>('form');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const SpeechCtor = useMemo(() => getSpeechRecognitionConstructor(), []);
  const supportsMediaRecorder = useMemo(
    () =>
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia),
    []
  );
  const canDictate = supportsMediaRecorder || Boolean(SpeechCtor);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | QuoteStatus>('todos');

  const {
    data: quotes = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<Quote[], Error>({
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
            status: (data.status as QuoteStatus) ?? 'rascunho',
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

  const nextNumeroPreview = useMemo(() => {
    if (editingNumero) return editingNumero;
    const year = new Date().getFullYear();
    const prefix = `ORC-${year}-`;
    let maxSeq = 0;
    for (const q of quotes) {
      if (q.numero.startsWith(prefix)) {
        const n = parseInt(q.numero.slice(prefix.length), 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }, [editingNumero, quotes]);

  const valorTotalNum = useMemo(() => parseCurrencyInput(valorInput), [valorInput]);
  const descontoNum = useMemo(() => parseCurrencyInput(descontoInput), [descontoInput]);
  const valorFinalNum = Math.max(0, valorTotalNum - descontoNum);

  const companyName = getCompanyDisplayName(profile);
  const companyAddress = useMemo(
    () =>
      profile
        ? formatFullAddress({
            rua: profile.rua,
            numero: profile.numero,
            complemento: profile.complemento,
            bairro: profile.bairro,
            cidade: profile.cidade,
            uf: profile.uf,
            cep: profile.cep,
          })
        : '',
    [profile]
  );

  const resetForm = () => {
    setEditingId(null);
    setEditingNumero(null);
    setClienteNome('');
    setClienteTelefone('');
    setClienteDocumento('');
    setClienteEmail('');
    setClienteEndereco('');
    setDescricao('');
    setValorInput('');
    setDescontoInput('');
    setValidadeDias('7');
    setPrazoExecucao('');
    setCondicoesPagamento('');
    setFormErrors({});
  };

  const startSpeechFallback = () => {
    if (!SpeechCtor) {
      showToast({
        title: 'Captura de áudio indisponível',
        description: 'Seu navegador não suporta gravação ou reconhecimento de voz.',
        variant: 'warning',
      });
      return;
    }

    const recognition = new SpeechCtor();
    recognition.lang = 'pt-BR';
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        const chunk = event.results[i]?.[0]?.transcript ?? '';
        if (chunk) transcript += `${chunk} `;
      }
      const clean = transcript.trim();
      if (clean) {
        setDescricao((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      showToast({
        title: 'Não foi possível capturar áudio',
        description: 'Verifique a permissão de microfone do navegador.',
        variant: 'warning',
      });
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const toggleVoiceDictation = async () => {
    if (isTranscribing) return;

    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        recognitionRef.current?.stop();
        setIsListening(false);
      }
      return;
    }

    if (!supportsMediaRecorder) {
      startSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = candidates.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        setIsListening(false);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;

        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        audioChunksRef.current = [];

        if (blob.size < 256) {
          showToast({
            title: 'Áudio muito curto',
            description: 'Segure ou fale por alguns segundos antes de parar.',
            variant: 'warning',
          });
          return;
        }

        setIsTranscribing(true);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result ?? ''));
            reader.onerror = () => reject(new Error('Falha ao ler áudio gravado.'));
            reader.readAsDataURL(blob);
          });
          const audioBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

          const resp = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          const payload = (await resp.json().catch(() => ({}))) as {
            text?: string;
            error?: string;
          };
          if (!resp.ok) {
            throw new Error(payload.error || 'Falha ao transcrever o áudio.');
          }

          const clean = (payload.text ?? '').trim();
          if (clean) {
            setDescricao((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
            showToast({
              title: 'Áudio transcrito com sucesso',
              variant: 'success',
            });
          } else {
            showToast({
              title: 'Nenhuma fala reconhecida no áudio',
              variant: 'info',
            });
          }
        } catch (err) {
          showToast({
            title: 'Não foi possível capturar áudio',
            description:
              err instanceof Error
                ? err.message
                : 'Verifique a permissão de microfone e tente novamente.',
            variant: 'warning',
          });
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      if (SpeechCtor) {
        startSpeechFallback();
      } else {
        showToast({
          title: 'Não foi possível acessar o microfone',
          description: 'Permita o acesso ao microfone nas configurações do navegador ou celular.',
          variant: 'warning',
        });
      }
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Usuário não autenticado.');
      const payloadToValidate = {
        cliente_nome: clienteNome,
        cliente_telefone: clienteTelefone,
        cliente_documento: clienteDocumento,
        cliente_email: clienteEmail,
        cliente_endereco: clienteEndereco,
        descricao,
        valor_total: valorTotalNum,
        desconto: descontoNum,
        validade_dias: parseInt(validadeDias, 10) || 7,
        prazo_execucao: prazoExecucao,
        condicoes_pagamento: condicoesPagamento,
      };

      const parsed = quoteSchema.safeParse(payloadToValidate);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? 'form');
          if (!nextErrors[field]) nextErrors[field] = issue.message;
        }
        setFormErrors(nextErrors);
        throw new Error(parsed.error.issues[0]?.message ?? 'Revise os campos do orçamento.');
      }
      setFormErrors({});

      if (editingId) {
        const path = `users/${user.uid}/quotes/${editingId}`;
        const updatePayload = {
          cliente_nome: parsed.data.cliente_nome,
          cliente_telefone: parsed.data.cliente_telefone || null,
          cliente_documento: parsed.data.cliente_documento || null,
          cliente_email: parsed.data.cliente_email || null,
          cliente_endereco: parsed.data.cliente_endereco || null,
          descricao: parsed.data.descricao,
          valor_total: parsed.data.valor_total,
          desconto: parsed.data.desconto,
          validade_dias: parsed.data.validade_dias,
          prazo_execucao: parsed.data.prazo_execucao || null,
          condicoes_pagamento: parsed.data.condicoes_pagamento || null,
          updated_at: serverTimestamp(),
        };
        try {
          await updateDoc(doc(db, 'users', user.uid, 'quotes', editingId), updatePayload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
        return {
          id: editingId,
          numero: editingNumero ?? nextNumeroPreview,
        };
      }

      const numero = nextNumeroPreview;
      const docRef = doc(collection(db, 'users', user.uid, 'quotes'));
      const path = `users/${user.uid}/quotes/${docRef.id}`;
      const insertPayload = {
        user_id: user.uid,
        numero,
        status: 'rascunho' as QuoteStatus,
        cliente_nome: parsed.data.cliente_nome,
        cliente_telefone: parsed.data.cliente_telefone || null,
        cliente_documento: parsed.data.cliente_documento || null,
        cliente_email: parsed.data.cliente_email || null,
        cliente_endereco: parsed.data.cliente_endereco || null,
        descricao: parsed.data.descricao,
        valor_total: parsed.data.valor_total,
        desconto: parsed.data.desconto,
        validade_dias: parsed.data.validade_dias,
        prazo_execucao: parsed.data.prazo_execucao || null,
        condicoes_pagamento: parsed.data.condicoes_pagamento || null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      try {
        await setDoc(docRef, insertPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return { id: docRef.id, numero };
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['quotes', user?.uid] });
      setEditingId(saved.id);
      setEditingNumero(saved.numero);
      showToast({
        title: `Orçamento ${saved.numero} salvo`,
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Não foi possível salvar',
        description: err.message,
        variant: 'warning',
      });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: QuoteStatus }) => {
      const path = `users/${user!.uid}/quotes/${id}`;
      try {
        await updateDoc(doc(db, 'users', user!.uid, 'quotes', id), {
          status,
          updated_at: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['quotes', user?.uid] });
      showToast({ title: 'Status do orçamento atualizado', variant: 'success' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const path = `users/${user!.uid}/quotes/${id}`;
      try {
        await deleteDoc(doc(db, 'users', user!.uid, 'quotes', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    onSuccess: (_d, deletedId) => {
      if (editingId === deletedId) resetForm();
      queryClient.invalidateQueries({ queryKey: ['quotes', user?.uid] });
      showToast({ title: 'Orçamento excluído', variant: 'info' });
    },
  });

  const buildWhatsappQuoteText = () => {
    const lines: string[] = [
      `📄 *ORÇAMENTO ${nextNumeroPreview}*`,
      `*Empresa:* ${companyName}`,
    ];
    if (profile?.cnpj) lines.push(`*CNPJ:* ${profile.cnpj}`);
    lines.push('');
    lines.push(`*Cliente:* ${clienteNome || 'Não informado'}`);
    lines.push('');
    lines.push('*Descrição:*');
    lines.push(descricao || '—');
    lines.push('');
    if (descontoNum > 0) {
      lines.push(`*Subtotal:* ${formatCurrencyBRL(valorTotalNum)}`);
      lines.push(`*Desconto:* ${formatCurrencyBRL(descontoNum)}`);
    }
    lines.push(`*Valor Total:* ${formatCurrencyBRL(valorFinalNum)}`);
    lines.push(`*Validade:* ${validadeDias || 7} dia(s)`);
    if (prazoExecucao.trim()) lines.push(`*Prazo de execução:* ${prazoExecucao.trim()}`);
    if (condicoesPagamento.trim()) {
      lines.push(`*Pagamento:* ${condicoesPagamento.trim()}`);
    }
    return lines.join('\n');
  };

  const handleDownloadDraftPdf = async () => {
    if (!clienteNome.trim() || !descricao.trim()) {
      showToast({
        title: 'Preencha cliente e descrição',
        description: 'Informe pelo menos o nome do cliente e a descrição para gerar o PDF.',
        variant: 'warning',
      });
      return;
    }
    setIsExportingPdf(true);
    try {
      await generateQuotePdf(
        {
          numero: nextNumeroPreview,
          cliente_nome: clienteNome,
          cliente_documento: clienteDocumento || null,
          cliente_telefone: clienteTelefone || null,
          cliente_email: clienteEmail || null,
          cliente_endereco: clienteEndereco || null,
          descricao,
          valor_total: valorTotalNum,
          desconto: descontoNum,
          validade_dias: parseInt(validadeDias, 10) || 7,
          condicoes_pagamento: condicoesPagamento || null,
          prazo_execucao: prazoExecucao || null,
        },
        profile
      );
      showToast({ title: 'PDF gerado com sucesso', variant: 'success' });
    } catch {
      showToast({ title: 'Erro ao gerar PDF', variant: 'error' });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSendWhatsapp = () => {
    const text = buildWhatsappQuoteText();
    const digits = onlyDigits(clienteTelefone);
    const url = digits
      ? `https://wa.me/${normalizeWhatsappNumber(digits)}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleCopyText = async () => {
    await navigator.clipboard.writeText(buildWhatsappQuoteText());
    showToast({ title: 'Texto do orçamento copiado', variant: 'success' });
  };

  const handleUseInNfse = (source?: {
    cliente_nome: string;
    cliente_documento?: string | null;
    cliente_email?: string | null;
    cliente_telefone?: string | null;
    cliente_endereco?: string | null;
    descricao: string;
    valor_total: number;
    desconto: number;
  }) => {
    const data = source ?? {
      cliente_nome: clienteNome,
      cliente_documento: clienteDocumento,
      cliente_email: clienteEmail,
      cliente_telefone: clienteTelefone,
      cliente_endereco: clienteEndereco,
      descricao,
      valor_total: valorTotalNum,
      desconto: descontoNum,
    };

    const finalAmount = Math.max(0, Number(data.valor_total) - Number(data.desconto || 0));
    const prefill: NfsePrefillFromQuote = {
      cliente_nome: data.cliente_nome,
      documento: data.cliente_documento ?? '',
      email: data.cliente_email ?? '',
      whatsapp: data.cliente_telefone ?? '',
      endereco: data.cliente_endereco ?? '',
      descricao_servico: data.descricao,
      valor: finalAmount,
    };

    navigate('/nfse', { state: { prefillFromQuote: prefill } });
  };

  const loadQuoteIntoForm = (q: Quote, asDuplicate = false) => {
    setEditingId(asDuplicate ? null : q.id);
    setEditingNumero(asDuplicate ? null : q.numero);
    setClienteNome(q.cliente_nome);
    setClienteTelefone(q.cliente_telefone ?? '');
    setClienteDocumento(q.cliente_documento ?? '');
    setClienteEmail(q.cliente_email ?? '');
    setClienteEndereco(q.cliente_endereco ?? '');
    setDescricao(q.descricao);
    setValorInput(numberToCurrencyInput(Number(q.valor_total)));
    setDescontoInput(Number(q.desconto) > 0 ? numberToCurrencyInput(Number(q.desconto)) : '');
    setValidadeDias(String(q.validade_dias || 7));
    setPrazoExecucao(q.prazo_execucao ?? '');
    setCondicoesPagamento(q.condicoes_pagamento ?? '');
    setMobileView('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filteredQuotes = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return quotes.filter((q) => {
      if (statusFilter !== 'todos' && q.status !== statusFilter) return false;
      if (!term) return true;
      return (
        q.cliente_nome.toLowerCase().includes(term) ||
        q.numero.toLowerCase().includes(term) ||
        q.descricao.toLowerCase().includes(term)
      );
    });
  }, [quotes, searchTerm, statusFilter]);

  const inputCls = (field?: string) =>
    `w-full h-11 px-3.5 rounded-xl border text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 ${
      field && formErrors[field]
        ? 'border-rose-500'
        : 'border-slate-200 dark:border-slate-700/80'
    }`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Orçamentos Inteligentes
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Monte propostas em segundos com a identidade da sua empresa e exporte em PDF ou WhatsApp.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {editingId ? (
            <button
              type="button"
              onClick={resetForm}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Novo orçamento
            </button>
          ) : null}

          <div className="flex lg:hidden items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131B24] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMobileView('form')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                mobileView === 'preview'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Prévia
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className={`lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-6 ${
            mobileView === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                1. Dados do Cliente
              </h2>
              <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400">
                {nextNumeroPreview}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome / Razão Social *
                </label>
                <input
                  type="text"
                  value={clienteNome}
                  onChange={(e) => setClienteNome(e.target.value)}
                  placeholder="Nome do cliente ou empresa"
                  className={inputCls('cliente_nome')}
                />
                {formErrors.cliente_nome ? (
                  <p className="text-xs text-rose-500">{formErrors.cliente_nome}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Telefone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={clienteTelefone}
                  onChange={(e) => setClienteTelefone(maskPhone(e.target.value))}
                  placeholder="(31) 99999-9999"
                  className={inputCls()}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  CPF / CNPJ (opcional)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={clienteDocumento}
                  onChange={(e) => setClienteDocumento(maskCpfCnpj(e.target.value))}
                  placeholder="Digite apenas números"
                  className={`${inputCls()} font-mono`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  E-mail (opcional)
                </label>
                <input
                  type="email"
                  value={clienteEmail}
                  onChange={(e) => setClienteEmail(e.target.value)}
                  placeholder="cliente@empresa.com.br"
                  className={inputCls('cliente_email')}
                />
                {formErrors.cliente_email ? (
                  <p className="text-xs text-rose-500">{formErrors.cliente_email}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Endereço / Cidade (opcional)
                </label>
                <input
                  type="text"
                  value={clienteEndereco}
                  onChange={(e) => setClienteEndereco(e.target.value)}
                  placeholder="Bairro, Cidade/UF"
                  className={inputCls()}
                />
              </div>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                2. Informações do Orçamento
              </h2>
              {canDictate ? (
                <button
                  type="button"
                  onClick={toggleVoiceDictation}
                  disabled={isTranscribing}
                  className={`min-h-[40px] sm:h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                    isListening
                      ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isTranscribing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Transcrevendo...</span>
                    </>
                  ) : isListening ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" />
                      <span>Parar e transcrever</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      <span>Ditar por voz</span>
                    </>
                  )}
                </button>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Descrição do serviço / proposta *
              </label>
              <textarea
                rows={7}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Descreva o serviço ou proposta deste orçamento..."
                className={`w-full p-3.5 rounded-xl border text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 ${
                  formErrors.descricao
                    ? 'border-rose-500'
                    : 'border-slate-200 dark:border-slate-700/80'
                }`}
              />
              {formErrors.descricao ? (
                <p className="text-xs text-rose-500">{formErrors.descricao}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Valor Total (R$) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={valorInput}
                    onChange={(e) => setValorInput(maskCurrencyInput(e.target.value))}
                    placeholder="0,00"
                    className={`${inputCls('valor_total')} pl-10 font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Desconto (R$) (opcional)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={descontoInput}
                    onChange={(e) => setDescontoInput(maskCurrencyInput(e.target.value))}
                    placeholder="0,00"
                    className={`${inputCls()} pl-10 font-mono tabular-nums`}
                  />
                </div>
              </div>
            </div>

            {descontoNum > 0 ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Valor final com desconto
                </span>
                <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {formatCurrencyBRL(valorFinalNum)}
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Validade (dias)
                </label>
                <input
                  type="number"
                  min={1}
                  value={validadeDias}
                  onChange={(e) => setValidadeDias(e.target.value)}
                  className={`${inputCls()} font-mono`}
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Prazo de execução (opcional)
                </label>
                <input
                  type="text"
                  value={prazoExecucao}
                  onChange={(e) => setPrazoExecucao(e.target.value)}
                  placeholder="Ex.: Até 5 dias úteis após aprovação"
                  className={inputCls()}
                />
              </div>

              <div className="sm:col-span-3 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Condições de pagamento (opcional)
                </label>
                <input
                  type="text"
                  value={condicoesPagamento}
                  onChange={(e) => setCondicoesPagamento(e.target.value)}
                  placeholder="Ex.: 50% na aprovação e 50% na entrega via Pix"
                  className={inputCls()}
                />
              </div>
            </div>
          </div>

          <div className="pt-2 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {saveMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>{editingId ? 'Atualizar orçamento' : 'Salvar orçamento'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadDraftPdf}
                disabled={isExportingPdf}
                className="h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isExportingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileDown className="h-4 w-4" />
                )}
                <span>Baixar PDF</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={handleSendWhatsapp}
                className="min-h-[44px] sm:h-10 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Enviar no WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleCopyText}
                className="min-h-[44px] sm:h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar texto</span>
              </button>

              <button
                type="button"
                onClick={() => handleUseInNfse()}
                className="min-h-[44px] sm:h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ArrowRightCircle className="h-3.5 w-3.5 text-emerald-500" />
                <span>Usar na NFS-e</span>
              </button>
            </div>
          </div>
        </div>

        <aside
          className={`lg:col-span-6 lg:sticky lg:top-6 ${
            mobileView === 'form' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white text-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
              <div className="flex items-start gap-3.5 min-w-0">
                {profile?.logo_url ? (
                  <img
                    src={profile.logo_url}
                    alt={companyName}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-lg object-contain border border-slate-200 p-1 shrink-0 bg-white"
                  />
                ) : (
                  <div className="h-12 w-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                    <Briefcase className="h-6 w-6" />
                  </div>
                )}

                <div className="min-w-0 space-y-0.5">
                  <p className="font-display text-base font-bold text-slate-900 truncate">
                    {companyName}
                  </p>
                  {profile?.razao_social && profile.razao_social !== companyName ? (
                    <p className="text-xs text-slate-600 truncate">{profile.razao_social}</p>
                  ) : null}
                  {profile?.cnpj ? (
                    <p className="text-xs font-mono text-slate-500">CNPJ: {profile.cnpj}</p>
                  ) : null}
                  <p className="text-xs text-slate-500">
                    {[profile?.telefone, profile?.email].filter(Boolean).join(' · ') ||
                      'Configure telefone e e-mail no Perfil'}
                  </p>
                  {companyAddress ? (
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {companyAddress}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="rounded-lg bg-emerald-600 text-white px-3 py-2 text-center shrink-0">
                <p className="text-[10px] font-semibold tracking-wider">ORÇAMENTO</p>
                <p className="font-mono text-xs font-bold">{nextNumeroPreview}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>Emissão: {formatDateBR(new Date().toISOString().slice(0, 10))}</span>
              <span>Validade: {validadeDias || 7} dia(s)</span>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Cliente
              </p>
              <p className="text-sm font-semibold text-slate-900">
                {clienteNome.trim() || 'Nome do cliente'}
              </p>
              <div className="text-xs text-slate-600 space-y-0.5">
                {clienteDocumento ? <p className="font-mono">CPF/CNPJ: {clienteDocumento}</p> : null}
                {clienteTelefone ? <p>WhatsApp: {clienteTelefone}</p> : null}
                {clienteEmail ? <p>E-mail: {clienteEmail}</p> : null}
                {clienteEndereco ? <p>Endereço: {clienteEndereco}</p> : null}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Descrição da proposta
              </p>
              <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed min-h-[96px]">
                {descricao.trim() ||
                  'A descrição detalhada dos serviços e entregas aparecerá aqui exatamente com as quebras de linha digitadas.'}
              </div>
            </div>

            {prazoExecucao.trim() || condicoesPagamento.trim() ? (
              <div className="border-t border-slate-200 pt-4 text-xs text-slate-600 space-y-1">
                {prazoExecucao.trim() ? (
                  <p>
                    <strong className="text-slate-800">Prazo de execução:</strong>{' '}
                    {prazoExecucao}
                  </p>
                ) : null}
                {condicoesPagamento.trim() ? (
                  <p>
                    <strong className="text-slate-800">Condições de pagamento:</strong>{' '}
                    {condicoesPagamento}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="rounded-xl bg-slate-900 text-white p-4 space-y-1.5">
              {descontoNum > 0 ? (
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Subtotal: {formatCurrencyBRL(valorTotalNum)}</span>
                  <span>Desconto: - {formatCurrencyBRL(descontoNum)}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-slate-200">
                  VALOR TOTAL
                </span>
                <span className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                  {formatCurrencyBRL(valorFinalNum)}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Orçamentos salvos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {quotes.length} orçamento(s) registrado(s)
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente, número ou descrição..."
                className="w-full sm:w-72 h-11 sm:h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B0F14] text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F14] border border-slate-200 dark:border-slate-800 overflow-x-auto">
              {(['todos', 'rascunho', 'enviado', 'aprovado', 'recusado'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {st === 'todos' ? 'Todos' : QUOTE_STATUS_META[st].label}
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between">
            <p className="text-sm text-rose-600 dark:text-rose-300">
              Erro ao carregar orçamentos.
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
            >
              Tentar novamente
            </button>
          </div>
        ) : filteredQuotes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
            <FileSpreadsheet className="h-8 w-8 mx-auto text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhum orçamento encontrado
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preencha o formulário acima e clique em "Salvar orçamento".
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredQuotes.map((q) => {
              const finalVal = Math.max(0, Number(q.valor_total) - Number(q.desconto || 0));
              const meta = QUOTE_STATUS_META[q.status] ?? QUOTE_STATUS_META.rascunho;

              return (
                <div
                  key={q.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {q.numero}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {q.cliente_nome}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-medium ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                      {q.descricao}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{formatDateBR(q.created_at.slice(0, 10))}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatCurrencyBRL(finalVal)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status de ${q.numero}`}
                      value={q.status}
                      onChange={(e) =>
                        updateStatusMutation.mutate({
                          id: q.id,
                          status: e.target.value as QuoteStatus,
                        })
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="rascunho">Rascunho</option>
                      <option value="enviado">Enviado</option>
                      <option value="aprovado">Aprovado</option>
                      <option value="recusado">Recusado</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => loadQuoteIntoForm(q, false)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Editar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => loadQuoteIntoForm(q, true)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      <span>Duplicar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        generateQuotePdf(
                          {
                            numero: q.numero,
                            dataEmissaoISO: q.created_at,
                            cliente_nome: q.cliente_nome,
                            cliente_documento: q.cliente_documento,
                            cliente_telefone: q.cliente_telefone,
                            cliente_email: q.cliente_email,
                            cliente_endereco: q.cliente_endereco,
                            descricao: q.descricao,
                            valor_total: Number(q.valor_total),
                            desconto: Number(q.desconto),
                            validade_dias: q.validade_dias,
                            condicoes_pagamento: q.condicoes_pagamento,
                            prazo_execucao: q.prazo_execucao,
                          },
                          profile
                        )
                      }
                      className="h-9 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleUseInNfse(q)}
                      className="h-9 px-2.5 rounded-lg border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <ArrowRightCircle className="h-3.5 w-3.5" />
                      <span>NFS-e</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(q.id)}
                      aria-label={`Excluir orçamento ${q.numero}`}
                      className="h-9 w-9 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
