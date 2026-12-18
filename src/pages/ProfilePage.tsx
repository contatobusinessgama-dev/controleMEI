import React, { useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage';
import {
  Save,
  Upload,
  Trash2,
  Search,
  MapPin,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Send,
  LogOut,
  Moon,
  Sun,
  Loader2,
  Briefcase,
  ExternalLink,
} from 'lucide-react';
import { storage } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useBusinessProfile } from '../contexts/BusinessProfileContext';
import { useToast } from '../components/Toast';
import type { ThemeMode } from '../types/database';
import {
  DEFAULT_NFSE_TEMPLATE,
  DEFAULT_NFSE_WHATSAPP,
  NFSE_TEMPLATE_TAGS,
  UF_LIST,
  blobToDataUrl,
  buildWhatsappUrl,
  compressLogoImage,
  fetchAddressByCep,
  fetchCompanyByCnpj,
  formatFullAddress,
  formatWhatsappInputMask,
  isSafeHttpUrl,
  isValidCnpj,
  maskCep,
  maskCnpj,
  maskCurrencyInput,
  maskPhone,
  normalizeWhatsappNumber,
  numberToCurrencyInput,
  onlyDigits,
  parseCurrencyInput,
  renderNfseTemplate,
} from '../utils/br';

const profileSchema = z.object({
  app_title: z.string().trim().min(2, 'Informe o nome exibido no sistema.').max(120),
  nome_fantasia: z.string().trim().max(160).optional(),
  razao_social: z.string().trim().max(160).optional(),
  cnpj: z
    .string()
    .trim()
    .max(20)
    .refine((v) => !v || isValidCnpj(v), 'CNPJ inválido. Verifique os 14 dígitos.'),
  inscricao_municipal: z.string().trim().max(40).optional(),
  telefone: z.string().trim().max(30).optional(),
  email: z
    .string()
    .trim()
    .max(160)
    .refine((v) => !v || z.string().email().safeParse(v).success, 'E-mail comercial inválido.'),
  cep: z.string().trim().max(12).optional(),
  rua: z.string().trim().max(160).optional(),
  numero: z.string().trim().max(30).optional(),
  complemento: z.string().trim().max(100).optional(),
  bairro: z.string().trim().max(100).optional(),
  cidade: z.string().trim().max(100).optional(),
  uf: z.string().trim().max(2).optional(),
  nfse_whatsapp_target: z.string().trim().max(20).optional(),
  nfse_message_template: z
    .string()
    .trim()
    .min(10, 'A máscara de mensagem não pode ficar vazia.')
    .max(4000),
  whatsapp_webhook_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => !v || isSafeHttpUrl(v),
      'URL do Webhook deve começar com https:// ou http://'
    ),
  default_das_due_day: z.number().int().min(1).max(28),
});

export function ProfilePage() {
  const { user, signOut } = useAuth();
  const { profile, isLoading, updateProfile, isUpdating } = useBusinessProfile();
  const { showToast } = useToast();

  const [appTitle, setAppTitle] = useState('Gestor MEI');
  const [nomeFantasia, setNomeFantasia] = useState('');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoPath, setLogoPath] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [razaoSocial, setRazaoSocial] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [cep, setCep] = useState('');
  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');
  const [cnpjLoading, setCnpjLoading] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);

  const [whatsappTargetDisplay, setWhatsappTargetDisplay] = useState(
    formatWhatsappInputMask(DEFAULT_NFSE_WHATSAPP)
  );
  const [templateText, setTemplateText] = useState(DEFAULT_NFSE_TEMPLATE);
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [testingWebhook, setTestingWebhook] = useState(false);
  const templateRef = useRef<HTMLTextAreaElement | null>(null);

  const [defaultDasAmountInput, setDefaultDasAmountInput] = useState('');
  const [defaultDasDueDay, setDefaultDasDueDay] = useState('20');

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!profile) return;
    setAppTitle(profile.app_title || 'Gestor MEI');
    setNomeFantasia(profile.nome_fantasia || '');
    setTheme(profile.theme === 'light' ? 'light' : 'dark');
    setLogoUrl(profile.logo_url ?? null);
    setLogoPath(profile.logo_path ?? null);
    setRazaoSocial(profile.razao_social || '');
    setCnpj(profile.cnpj ? maskCnpj(profile.cnpj) : '');
    setInscricaoMunicipal(profile.inscricao_municipal || '');
    setTelefone(profile.telefone ? maskPhone(profile.telefone) : '');
    setEmail(profile.email || user?.email || '');
    setCep(profile.cep ? maskCep(profile.cep) : '');
    setRua(profile.rua || '');
    setNumero(profile.numero || '');
    setComplemento(profile.complemento || '');
    setBairro(profile.bairro || '');
    setCidade(profile.cidade || '');
    setUf(profile.uf || '');
    setWhatsappTargetDisplay(
      formatWhatsappInputMask(profile.nfse_whatsapp_target || DEFAULT_NFSE_WHATSAPP)
    );
    setTemplateText(profile.nfse_message_template || DEFAULT_NFSE_TEMPLATE);
    setWebhookUrl(profile.whatsapp_webhook_url || '');
    setDefaultDasAmountInput(
      profile.default_das_amount !== null && profile.default_das_amount !== undefined
        ? numberToCurrencyInput(Number(profile.default_das_amount))
        : ''
    );
    setDefaultDasDueDay(String(profile.default_das_due_day || 20));
  }, [profile, user?.email]);

  const normalizedWhatsappTarget = useMemo(
    () => normalizeWhatsappNumber(whatsappTargetDisplay, DEFAULT_NFSE_WHATSAPP),
    [whatsappTargetDisplay]
  );

  const whatsappPreviewUrl = useMemo(
    () => `https://wa.me/${normalizedWhatsappTarget}`,
    [normalizedWhatsappTarget]
  );

  const liveTemplatePreview = useMemo(() => {
    const sampleCompany = nomeFantasia.trim() || razaoSocial.trim() || appTitle.trim();
    return renderNfseTemplate(templateText, {
      protocolo: 'NFSE-2026-0001',
      empresa: sampleCompany || 'Sua Empresa MEI',
      cnpj_empresa: cnpj || '12.345.678/0001-95',
      cliente: 'Empresa Exemplo Ltda',
      documento: '11.222.333/0001-81',
      ie: '123456789',
      email: 'financeiro@cliente.com.br',
      whatsapp_cliente: '(31) 99999-8888',
      endereco: 'Av. Brasil, 1000 - Centro, Belo Horizonte/MG - CEP 30140-000',
      competencia: 'Março/2026',
      valor: 'R$ 1.500,00',
      descricao: 'Prestação de serviços técnicos especializados.',
      observacoes: 'Pagamento via Pix.',
    });
  }, [templateText, nomeFantasia, razaoSocial, appTitle, cnpj]);

  const handleThemeSwitch = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const handleLogoFile = async (file: File) => {
    if (!user) return;
    setLogoUploading(true);
    try {
      const compressed = await compressLogoImage(file);
      const ext = compressed.type === 'image/png' ? 'png' : 'webp';
      const nextPath = `logos/${user.uid}/logo-${Date.now()}.${ext}`;

      let finalUrl = '';
      let finalPath: string | null = nextPath;

      try {
        const sRef = storageRef(storage, nextPath);
        await uploadBytes(sRef, compressed, { contentType: compressed.type });
        finalUrl = await getDownloadURL(sRef);

        if (logoPath && logoPath !== nextPath) {
          await deleteObject(storageRef(storage, logoPath)).catch(() => {});
        }
      } catch {
        // Fallback to compact Data URL if Storage bucket isn't activated
        finalUrl = await blobToDataUrl(compressed);
        if (finalUrl.length > 245000) {
          throw new Error('A logo comprimida excedeu o limite. Tente uma imagem menor.');
        }
        finalPath = null;
      }

      setLogoPath(finalPath);
      setLogoUrl(finalUrl);

      await updateProfile({ logo_path: finalPath, logo_url: finalUrl });
      showToast({
        title: 'Logomarca atualizada!',
        description: 'A nova logo já está visível em todo o sistema.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Erro ao enviar logo',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!user) return;
    try {
      if (logoPath) {
        await deleteObject(storageRef(storage, logoPath)).catch(() => {});
      }
      setLogoPath(null);
      setLogoUrl(null);
      await updateProfile({ logo_path: null, logo_url: null });
      showToast({ title: 'Logomarca removida', variant: 'info' });
    } catch (err) {
      showToast({
        title: 'Erro ao remover logo',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const handleLookupCnpj = async () => {
    const digits = onlyDigits(cnpj);
    if (digits.length !== 14) {
      showToast({
        title: 'Informe os 14 dígitos do CNPJ',
        variant: 'warning',
      });
      return;
    }
    setCnpjLoading(true);
    try {
      const data = await fetchCompanyByCnpj(digits);
      if (!data) {
        showToast({
          title: 'CNPJ não encontrado na base pública',
          description: 'Preencha os dados manualmente.',
          variant: 'warning',
        });
        return;
      }
      if (data.razao_social) setRazaoSocial(data.razao_social);
      if (data.nome_fantasia) setNomeFantasia(data.nome_fantasia);
      if (data.telefone && !telefone) setTelefone(data.telefone);
      if (data.email && !email) setEmail(data.email);
      if (data.cep) setCep(data.cep);
      if (data.rua) setRua(data.rua);
      if (data.numero) setNumero(data.numero);
      if (data.complemento) setComplemento(data.complemento);
      if (data.bairro) setBairro(data.bairro);
      if (data.cidade) setCidade(data.cidade);
      if (data.uf) setUf(data.uf);

      showToast({
        title: 'Dados do CNPJ preenchidos',
        description: 'Revise e clique em "Salvar e Atualizar Sistema".',
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Não foi possível consultar o CNPJ',
        description: 'Preencha os campos manualmente.',
        variant: 'warning',
      });
    } finally {
      setCnpjLoading(false);
    }
  };

  const handleLookupCep = async (rawCep?: string) => {
    const digits = onlyDigits(rawCep ?? cep);
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const addr = await fetchAddressByCep(digits);
      if (!addr) {
        showToast({ title: 'CEP não encontrado', variant: 'warning' });
        return;
      }
      setRua(addr.rua);
      setBairro(addr.bairro);
      setCidade(addr.cidade);
      setUf(addr.uf);
      if (addr.complemento && !complemento) setComplemento(addr.complemento);
    } catch {
      showToast({ title: 'Erro ao buscar CEP', variant: 'error' });
    } finally {
      setCepLoading(false);
    }
  };

  const insertTagAtCursor = (tag: string) => {
    const el = templateRef.current;
    if (!el) {
      setTemplateText((prev) => `${prev}${tag}`);
      return;
    }
    const start = el.selectionStart ?? templateText.length;
    const end = el.selectionEnd ?? templateText.length;
    const next = templateText.slice(0, start) + tag + templateText.slice(end);
    setTemplateText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + tag.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleTestWhatsapp = () => {
    const testMsg = renderNfseTemplate(templateText, {
      protocolo: 'NFSE-TESTE',
      empresa: nomeFantasia.trim() || razaoSocial.trim() || appTitle.trim(),
      cnpj_empresa: cnpj || 'Não informado',
      cliente: 'Teste de Configuração',
      documento: 'Não informado',
      ie: '',
      email: email || 'teste@empresa.com.br',
      whatsapp_cliente: '',
      endereco:
        formatFullAddress({ rua, numero, complemento, bairro, cidade, uf, cep }) ||
        'Endereço de teste',
      competencia: 'Mês atual',
      valor: 'R$ 100,00',
      descricao: 'Mensagem de teste enviada pelo módulo Perfil do Gestor MEI.',
      observacoes: '',
    });

    const url = buildWhatsappUrl(whatsappTargetDisplay, testMsg);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleTestWebhook = async () => {
    const trimmed = webhookUrl.trim();
    if (!trimmed || !isSafeHttpUrl(trimmed)) {
      showToast({
        title: 'URL inválida',
        description: 'Informe uma URL começando com https:// ou http://',
        variant: 'warning',
      });
      return;
    }
    setTestingWebhook(true);
    try {
      const resp = await fetch(trimmed, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          protocol: 'NFSE-TESTE',
          phone: normalizedWhatsappTarget,
          message: liveTemplatePreview,
          test: true,
        }),
      });
      if (resp.ok) {
        showToast({
          title: 'Webhook respondeu com sucesso!',
          description: `Status HTTP ${resp.status}`,
          variant: 'success',
        });
      } else {
        showToast({
          title: `Webhook retornou HTTP ${resp.status}`,
          description: 'Verifique a configuração do endpoint receptor.',
          variant: 'warning',
        });
      }
    } catch {
      showToast({
        title: 'Falha ao conectar ao Webhook',
        description: 'Verifique se a URL está acessível e permite requisições CORS.',
        variant: 'error',
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const dueDayNum = parseInt(defaultDasDueDay, 10) || 20;

    const validationTarget = {
      app_title: appTitle,
      nome_fantasia: nomeFantasia,
      razao_social: razaoSocial,
      cnpj,
      inscricao_municipal: inscricaoMunicipal,
      telefone,
      email,
      cep,
      rua,
      numero,
      complemento,
      bairro,
      cidade,
      uf,
      nfse_whatsapp_target: whatsappTargetDisplay,
      nfse_message_template: templateText,
      whatsapp_webhook_url: webhookUrl,
      default_das_due_day: dueDayNum,
    };

    const parsed = profileSchema.safeParse(validationTarget);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFormErrors(nextErrors);
      showToast({
        title: 'Revise os dados do perfil',
        description: parsed.error.issues[0]?.message,
        variant: 'warning',
      });
      return;
    }

    setFormErrors({});
    const dasAmount = defaultDasAmountInput.trim()
      ? parseCurrencyInput(defaultDasAmountInput)
      : null;

    try {
      await updateProfile({
        app_title: parsed.data.app_title,
        nome_fantasia: parsed.data.nome_fantasia || '',
        razao_social: parsed.data.razao_social || '',
        cnpj: parsed.data.cnpj ? maskCnpj(parsed.data.cnpj) : '',
        inscricao_municipal: parsed.data.inscricao_municipal || '',
        telefone: parsed.data.telefone ? maskPhone(parsed.data.telefone) : '',
        email: parsed.data.email || '',
        cep: parsed.data.cep ? maskCep(parsed.data.cep) : '',
        rua: parsed.data.rua || '',
        numero: parsed.data.numero || '',
        complemento: parsed.data.complemento || '',
        bairro: parsed.data.bairro || '',
        cidade: parsed.data.cidade || '',
        uf: (parsed.data.uf || '').toUpperCase(),
        logo_path: logoPath,
        logo_url: logoUrl,
        nfse_whatsapp_target: normalizedWhatsappTarget,
        nfse_message_template: parsed.data.nfse_message_template,
        whatsapp_webhook_url: parsed.data.whatsapp_webhook_url || null,
        default_das_amount: dasAmount,
        default_das_due_day: parsed.data.default_das_due_day,
        theme,
      });

      showToast({
        title: 'Perfil salvo e sistema atualizado!',
        description:
          'Logo, nome, tema, máscara de NFS-e e padrão do DAS já estão ativos em todos os módulos.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Erro ao salvar perfil',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'error',
      });
    }
  };

  const inputCls = (field?: string) =>
    `w-full h-11 px-3.5 rounded-xl border text-base sm:text-sm bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 ${
      field && formErrors[field]
        ? 'border-rose-500'
        : 'border-slate-200 dark:border-slate-700/80'
    }`;

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Perfil da Empresa
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Qualquer alteração salva aqui atualiza imediatamente o cabeçalho, Orçamentos/PDF, NFS-e e padrões do DAS.
        </p>
      </div>

      <form onSubmit={handleSaveProfile} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            1. Identidade Visual e Logo
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleLogoFile(file);
                }}
                className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragOver
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14]'
                }`}
              >
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Logomarca da empresa"
                    referrerPolicy="no-referrer"
                    className="h-24 w-24 mx-auto rounded-xl object-contain bg-white border border-slate-200 p-1.5"
                  />
                ) : (
                  <div className="h-20 w-20 mx-auto rounded-2xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-500 flex items-center justify-center">
                    <Briefcase className="h-9 w-9" />
                  </div>
                )}

                <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
                  Arraste sua logo aqui ou clique para enviar (PNG, JPG ou WebP até 2 MB)
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <label className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                    {logoUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{logoUrl ? 'Trocar logo' : 'Enviar logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleLogoFile(file);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {logoUrl ? (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="h-9 px-3 rounded-xl border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3.5 space-y-2">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Prévia imediata (Cabeçalho e PDF)
                </p>
                <div className="flex items-center gap-2.5 rounded-lg bg-white dark:bg-[#131B24] border border-slate-200 dark:border-slate-800 p-2.5">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Miniatura"
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0"
                    />
                  ) : (
                    <div className="h-8 w-8 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                      <Briefcase className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {appTitle || 'Gestor MEI'}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {nomeFantasia || razaoSocial || 'Nome Fantasia'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome exibido no sistema *
                </label>
                <input
                  type="text"
                  value={appTitle}
                  onChange={(e) => setAppTitle(e.target.value)}
                  placeholder="Ex.: Gestor MEI ou Nome da Sua Marca"
                  className={inputCls('app_title')}
                />
                {formErrors.app_title ? (
                  <p className="text-xs text-rose-500">{formErrors.app_title}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome Fantasia
                </label>
                <input
                  type="text"
                  value={nomeFantasia}
                  onChange={(e) => setNomeFantasia(e.target.value)}
                  placeholder="Nome comercial usado em Orçamentos e NFS-e"
                  className={inputCls()}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tema visual do aplicativo
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleThemeSwitch('dark')}
                    className={`h-11 px-4 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                      theme === 'dark'
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>Escuro Esmeralda</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleThemeSwitch('light')}
                    className={`h-11 px-4 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                      theme === 'light'
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                    <span>Claro</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            2. Dados da Empresa (usados em Orçamentos e NFS-e)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-3 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                CNPJ
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={cnpj}
                  onChange={(e) => setCnpj(maskCnpj(e.target.value))}
                  placeholder="Digite os 14 dígitos do CNPJ"
                  className={`${inputCls('cnpj')} font-mono`}
                />
                <button
                  type="button"
                  onClick={handleLookupCnpj}
                  disabled={cnpjLoading || onlyDigits(cnpj).length !== 14}
                  className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  {cnpjLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>Buscar CNPJ</span>
                </button>
              </div>
              {formErrors.cnpj ? (
                <p className="text-xs text-rose-500">{formErrors.cnpj}</p>
              ) : null}
            </div>

            <div className="sm:col-span-3 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Razão Social
              </label>
              <input
                type="text"
                value={razaoSocial}
                onChange={(e) => setRazaoSocial(e.target.value)}
                placeholder="Razão social registrada no CNPJ"
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Inscrição Municipal
              </label>
              <input
                type="text"
                value={inscricaoMunicipal}
                onChange={(e) => setInscricaoMunicipal(e.target.value)}
                placeholder="Opcional"
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Telefone / WhatsApp comercial
              </label>
              <input
                type="tel"
                value={telefone}
                onChange={(e) => setTelefone(maskPhone(e.target.value))}
                placeholder="(31) 99999-9999"
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                E-mail comercial
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contato@suaempresa.com.br"
                className={inputCls('email')}
              />
              {formErrors.email ? (
                <p className="text-xs text-rose-500">{formErrors.email}</p>
              ) : null}
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                CEP
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={cep}
                  onChange={(e) => {
                    const m = maskCep(e.target.value);
                    setCep(m);
                    if (onlyDigits(m).length === 8) handleLookupCep(m);
                  }}
                  placeholder="30130-000"
                  className={`${inputCls()} font-mono`}
                />
                <button
                  type="button"
                  onClick={() => handleLookupCep()}
                  disabled={cepLoading || onlyDigits(cep).length !== 8}
                  aria-label="Buscar CEP"
                  className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  {cepLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <MapPin className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="sm:col-span-3 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Rua / Logradouro
              </label>
              <input
                type="text"
                value={rua}
                onChange={(e) => setRua(e.target.value)}
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-1 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Número
              </label>
              <input
                type="text"
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Complemento
              </label>
              <input
                type="text"
                value={complemento}
                onChange={(e) => setComplemento(e.target.value)}
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Bairro
              </label>
              <input
                type="text"
                value={bairro}
                onChange={(e) => setBairro(e.target.value)}
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-1 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Cidade
              </label>
              <input
                type="text"
                value={cidade}
                onChange={(e) => setCidade(e.target.value)}
                className={inputCls()}
              />
            </div>

            <div className="sm:col-span-1 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                UF
              </label>
              <select
                value={uf}
                onChange={(e) => setUf(e.target.value)}
                className={inputCls()}
              >
                <option value="">UF</option>
                {UF_LIST.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                3. Configuração da Máscara de NFS-e (WhatsApp)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Defina o WhatsApp de destino e personalize a mensagem enviada ao emitir NFS-e.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setTemplateText(DEFAULT_NFSE_TEMPLATE)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 self-start whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar máscara padrão</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-5 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                WhatsApp de destino da NFS-e
              </label>
              <input
                type="tel"
                value={whatsappTargetDisplay}
                onChange={(e) => setWhatsappTargetDisplay(maskPhone(e.target.value))}
                placeholder="(31) 98427-9865"
                className={`${inputCls()} font-mono`}
              />
            </div>

            <div className="lg:col-span-4 space-y-1.5">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Link final de prévia
              </span>
              <div className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] flex items-center text-xs font-mono text-emerald-600 dark:text-emerald-400 truncate">
                {whatsappPreviewUrl}
              </div>
            </div>

            <div className="lg:col-span-3">
              <button
                type="button"
                onClick={handleTestWhatsapp}
                className="w-full h-11 px-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Testar envio no WhatsApp</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Clique em uma variável para inserir na máscara:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {NFSE_TEMPLATE_TAGS.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => insertTagAtCursor(item.tag)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F14] hover:border-emerald-500/40 text-[11px] font-mono text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {item.tag}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Modelo da mensagem
              </label>
              <textarea
                ref={templateRef}
                rows={13}
                value={templateText}
                onChange={(e) => setTemplateText(e.target.value)}
                className={`w-full p-3.5 rounded-xl border font-mono text-base sm:text-xs leading-relaxed bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                  formErrors.nfse_message_template
                    ? 'border-rose-500'
                    : 'border-slate-200 dark:border-slate-700/80'
                }`}
              />
              {formErrors.nfse_message_template ? (
                <p className="text-xs text-rose-500">{formErrors.nfse_message_template}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Prévia ao vivo com dados de exemplo
              </label>
              <div className="h-[282px] overflow-y-auto p-3.5 rounded-xl border border-emerald-500/20 bg-slate-50 dark:bg-[#0B0F14]">
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                  {liveTemplatePreview}
                </pre>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14]">
            <button
              type="button"
              onClick={() => setWebhookOpen((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <span>Avançado: Webhook para disparo automático via API externa (opcional)</span>
              {webhookOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {webhookOpen ? (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Compatível com Evolution API, Z-API, Make ou n8n. Ao emitir uma NFS-e, o sistema enviará um POST JSON com <code className="font-mono">{'{ protocol, phone, message, payload }'}</code>.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://seu-servidor.com/webhook/whatsapp"
                    className={`${inputCls('whatsapp_webhook_url')} font-mono text-xs`}
                  />
                  <button
                    type="button"
                    onClick={handleTestWebhook}
                    disabled={testingWebhook || !webhookUrl.trim()}
                    className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131B24] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                  >
                    {testingWebhook ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>Testar webhook</span>
                  </button>
                </div>
                {formErrors.whatsapp_webhook_url ? (
                  <p className="text-xs text-rose-500">{formErrors.whatsapp_webhook_url}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            4. Padrão da Guia DAS
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Valor padrão mensal do DAS (R$)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">
                  R$
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={defaultDasAmountInput}
                  onChange={(e) => setDefaultDasAmountInput(maskCurrencyInput(e.target.value))}
                  placeholder="75,90"
                  className={`${inputCls()} pl-10 font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Dia padrão de vencimento (1 a 28)
              </label>
              <input
                type="number"
                min={1}
                max={28}
                value={defaultDasDueDay}
                onChange={(e) => setDefaultDasDueDay(e.target.value)}
                className={`${inputCls()} font-mono`}
              />
            </div>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isUpdating}
            className="w-full sm:w-auto h-12 px-7 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            {isUpdating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Salvando alterações...</span>
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                <span>Salvar e Atualizar Sistema</span>
              </>
            )}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131B24] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            5. Conta Conectada
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user?.displayName ? `${user.displayName} · ` : ''}
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {user?.email}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => signOut()}
          className="min-h-[44px] sm:h-10 px-4 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-2 self-start"
        >
          <LogOut className="h-4 w-4" />
          <span>Sair da conta</span>
        </button>
      </section>
    </div>
  );
}
