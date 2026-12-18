export type ThemeMode = 'dark' | 'light';

export type NfseStatus = 'pendente' | 'enviada' | 'emitida' | 'cancelada';
export type DasStatus = 'pendente' | 'pago' | 'vencido';
export type QuoteStatus = 'rascunho' | 'enviado' | 'aprovado' | 'recusado';

export interface BusinessProfile {
  user_id: string;
  app_title: string;
  nome_fantasia: string;
  razao_social: string;
  cnpj: string;
  inscricao_municipal: string;
  telefone: string;
  email: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  logo_path: string | null;
  logo_url: string | null;
  nfse_whatsapp_target: string;
  nfse_message_template: string;
  whatsapp_webhook_url: string | null;
  default_das_amount: number | null;
  default_das_due_day: number;
  theme: ThemeMode;
  updated_at: string;
}

export type BusinessProfileUpdate = Partial<Omit<BusinessProfile, 'user_id' | 'updated_at'>>;

export interface NfseRequest {
  id: string;
  user_id: string;
  protocol: string;
  status: NfseStatus;
  cliente_nome: string;
  documento: string;
  inscricao_estadual: string | null;
  email: string;
  whatsapp: string | null;
  cep: string;
  rua: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
  competencia: string;
  valor: number;
  descricao_servico: string;
  observacoes: string | null;
  formatted_message: string;
  created_at: string;
  updated_at: string;
}

export interface DasPayment {
  id: string;
  user_id: string;
  ano: number;
  mes: number;
  competencia: string;
  vencimento: string; // YYYY-MM-DD
  valor: number;
  status: DasStatus;
  codigo_barras_ou_pix: string | null;
  guia_path: string | null;
  comprovante_path: string | null;
  observacoes: string | null;
  pago_em: string | null;
  updated_at: string;
}

export interface Quote {
  id: string;
  user_id: string;
  numero: string;
  status: QuoteStatus;
  cliente_nome: string;
  cliente_documento: string | null;
  cliente_telefone: string | null;
  cliente_email: string | null;
  cliente_endereco: string | null;
  descricao: string;
  valor_total: number;
  desconto: number;
  validade_dias: number;
  condicoes_pagamento: string | null;
  prazo_execucao: string | null;
  created_at: string;
  updated_at: string;
}

export interface NfsePrefillFromQuote {
  cliente_nome?: string;
  documento?: string;
  email?: string;
  whatsapp?: string;
  endereco?: string;
  descricao_servico?: string;
  valor?: number;
}
