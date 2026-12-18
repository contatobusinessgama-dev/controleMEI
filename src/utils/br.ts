import type { BusinessProfile } from '../types/database';

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export const UF_LIST = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

export const DEFAULT_NFSE_WHATSAPP = '5531984279865';

export const DEFAULT_NFSE_TEMPLATE = `📄 *SOLICITAÇÃO DE NFS-e*
*Protocolo:* {{protocolo}}

🏢 *PRESTADOR*
*Empresa:* {{empresa}}
*CNPJ:* {{cnpj_empresa}}

👤 *TOMADOR (CLIENTE)*
*Nome / Razão Social:* {{cliente}}
*CPF / CNPJ:* {{documento}}
*Inscrição Estadual:* {{ie}}
*E-mail:* {{email}}
*WhatsApp:* {{whatsapp_cliente}}
*Endereço:* {{endereco}}

🧾 *DADOS DO SERVIÇO*
*Competência:* {{competencia}}
*Valor:* {{valor}}
*Descrição:*
{{descricao}}

📝 *Observações:* {{observacoes}}`;

export const NFSE_TEMPLATE_TAGS = [
  { tag: '{{protocolo}}', label: 'Protocolo' },
  { tag: '{{empresa}}', label: 'Empresa' },
  { tag: '{{cnpj_empresa}}', label: 'CNPJ Empresa' },
  { tag: '{{cliente}}', label: 'Cliente' },
  { tag: '{{documento}}', label: 'CPF/CNPJ Cliente' },
  { tag: '{{ie}}', label: 'Insc. Estadual' },
  { tag: '{{email}}', label: 'E-mail Cliente' },
  { tag: '{{whatsapp_cliente}}', label: 'WhatsApp Cliente' },
  { tag: '{{endereco}}', label: 'Endereço Completo' },
  { tag: '{{competencia}}', label: 'Competência' },
  { tag: '{{valor}}', label: 'Valor (R$)' },
  { tag: '{{descricao}}', label: 'Descrição' },
  { tag: '{{observacoes}}', label: 'Observações' },
] as const;

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCpf(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  if (rev !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  return rev === Number(digits[10]);
}

export function isValidCnpj(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calcDigit = (base: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(base[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calcDigit(digits.slice(0, 12), w1);
  if (d1 !== Number(digits[12])) return false;

  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d2 = calcDigit(digits.slice(0, 13), w2);
  return d2 === Number(digits[13]);
}

export function isValidCpfOrCnpj(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}

export function maskCpfCnpj(value: string): string {
  const digits = onlyDigits(value).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function maskCnpj(value: string): string {
  const digits = onlyDigits(value).slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function maskPhone(value: string): string {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : '';
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function maskCep(value: string): string {
  const digits = onlyDigits(value).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function formatCurrencyBRL(value: number | string | null | undefined): string {
  const num = typeof value === 'string' ? Number(value) : value ?? 0;
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe);
}

export function maskCurrencyInput(value: string): string {
  const digits = onlyDigits(value);
  if (!digits) return '';
  const cents = parseInt(digits, 10);
  const amount = cents / 100;
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function numberToCurrencyInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function parseCurrencyInput(masked: string): number {
  if (!masked) return 0;
  const normalized = masked.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

export function formatCompetenciaPT(competencia: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return competencia;
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  const name = MONTH_NAMES_PT[monthIdx];
  return name ? `${name}/${year}` : competencia;
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentCompetencia(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export interface ViaCepAddress {
  rua: string;
  bairro: string;
  cidade: string;
  uf: string;
  complemento: string;
}

export async function fetchAddressByCep(cep: string): Promise<ViaCepAddress | null> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) return null;
  const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
  if (!res.ok) throw new Error('Falha ao consultar CEP.');
  const data = (await res.json()) as {
    erro?: boolean;
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
    complemento?: string;
  };
  if (data.erro) return null;
  return {
    rua: data.logradouro ?? '',
    bairro: data.bairro ?? '',
    cidade: data.localidade ?? '',
    uf: data.uf ?? '',
    complemento: data.complemento ?? '',
  };
}

export interface BrasilApiCompany {
  razao_social: string;
  nome_fantasia: string;
  telefone: string;
  email: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export async function fetchCompanyByCnpj(cnpj: string): Promise<BrasilApiCompany | null> {
  const digits = onlyDigits(cnpj);
  if (digits.length !== 14) return null;
  const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Não foi possível consultar o CNPJ no momento.');
  const data = (await res.json()) as {
    razao_social?: string;
    nome_fantasia?: string;
    ddd_telefone_1?: string;
    email?: string | null;
    cep?: string;
    logradouro?: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    municipio?: string;
    uf?: string;
  };
  return {
    razao_social: data.razao_social ?? '',
    nome_fantasia: data.nome_fantasia || data.razao_social || '',
    telefone: data.ddd_telefone_1 ? maskPhone(data.ddd_telefone_1) : '',
    email: data.email ?? '',
    cep: data.cep ? maskCep(data.cep) : '',
    rua: data.logradouro ?? '',
    numero: data.numero ?? '',
    complemento: data.complemento ?? '',
    bairro: data.bairro ?? '',
    cidade: data.municipio ?? '',
    uf: data.uf ?? '',
  };
}

export function formatFullAddress(parts: {
  rua?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  cep?: string | null;
}): string {
  const street = [parts.rua, parts.numero].filter(Boolean).join(', ');
  const comp = parts.complemento ? ` (${parts.complemento})` : '';
  const district = parts.bairro ? ` - ${parts.bairro}` : '';
  const cityUf = [parts.cidade, parts.uf].filter(Boolean).join('/');
  const cityPart = cityUf ? `, ${cityUf}` : '';
  const cepPart = parts.cep ? ` - CEP ${parts.cep}` : '';
  return `${street}${comp}${district}${cityPart}${cepPart}`.trim();
}

export interface NfseTemplateVariables {
  protocolo: string;
  empresa: string;
  cnpj_empresa: string;
  cliente: string;
  documento: string;
  ie: string;
  email: string;
  whatsapp_cliente: string;
  endereco: string;
  competencia: string;
  valor: string;
  descricao: string;
  observacoes: string;
}

export function renderNfseTemplate(
  template: string,
  vars: NfseTemplateVariables
): string {
  const source = template && template.trim() ? template : DEFAULT_NFSE_TEMPLATE;
  const lines = source.split('\n');
  const filteredLines: string[] = [];

  for (const line of lines) {
    const hasIe = line.includes('{{ie}}');
    const hasWhatsapp = line.includes('{{whatsapp_cliente}}');
    const hasObs = line.includes('{{observacoes}}');

    if (hasIe && !vars.ie?.trim()) continue;
    if (hasWhatsapp && !vars.whatsapp_cliente?.trim()) continue;
    if (hasObs && !vars.observacoes?.trim()) continue;

    filteredLines.push(
      line
        .replace(/\{\{protocolo\}\}/g, vars.protocolo?.trim() || 'A gerar')
        .replace(/\{\{empresa\}\}/g, vars.empresa?.trim() || 'Não informado')
        .replace(/\{\{cnpj_empresa\}\}/g, vars.cnpj_empresa?.trim() || 'Não informado')
        .replace(/\{\{cliente\}\}/g, vars.cliente?.trim() || 'Não informado')
        .replace(/\{\{documento\}\}/g, vars.documento?.trim() || 'Não informado')
        .replace(/\{\{ie\}\}/g, vars.ie?.trim() || 'Não informado')
        .replace(/\{\{email\}\}/g, vars.email?.trim() || 'Não informado')
        .replace(/\{\{whatsapp_cliente\}\}/g, vars.whatsapp_cliente?.trim() || 'Não informado')
        .replace(/\{\{endereco\}\}/g, vars.endereco?.trim() || 'Não informado')
        .replace(/\{\{competencia\}\}/g, vars.competencia?.trim() || 'Não informado')
        .replace(/\{\{valor\}\}/g, vars.valor?.trim() || 'R$ 0,00')
        .replace(/\{\{descricao\}\}/g, vars.descricao?.trim() || 'Não informado')
        .replace(/\{\{observacoes\}\}/g, vars.observacoes?.trim() || 'Não informado')
    );
  }

  return filteredLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function getCompanyDisplayName(profile: BusinessProfile | null | undefined): string {
  if (!profile) return 'Gestor MEI';
  return (
    profile.nome_fantasia?.trim() ||
    profile.razao_social?.trim() ||
    profile.app_title?.trim() ||
    'Gestor MEI'
  );
}

export function normalizeWhatsappNumber(
  phone: string | null | undefined,
  fallback: string = DEFAULT_NFSE_WHATSAPP
): string {
  const digits = onlyDigits(phone ?? '');
  if (!digits) return fallback;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function formatWhatsappInputMask(phone: string | null | undefined): string {
  let digits = onlyDigits(phone ?? '');
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  }
  return maskPhone(digits);
}

export function buildWhatsappUrl(phone: string | null | undefined, message: string): string {
  const target = normalizeWhatsappNumber(phone, DEFAULT_NFSE_WHATSAPP);
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo no navegador.'));
    reader.readAsDataURL(blob);
  });
}

export async function compressLogoImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione uma imagem válida (PNG, JPG ou WebP).');
  }
  const maxDim = 320;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Não foi possível ler a imagem selecionada.'));
    };
    image.src = objectUrl;
  });

  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem no navegador.');
  }
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const mimeType = file.type === 'image/png' ? 'image/png' : 'image/webp';
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, 0.85)
  );
  if (!blob) {
    throw new Error('Falha ao comprimir a logomarca.');
  }
  if (blob.size > 2 * 1024 * 1024) {
    throw new Error('A imagem comprimida excedeu 2 MB. Escolha uma imagem menor.');
  }
  return blob;
}
