export type ThemeMode = 'dark' | 'light';

export type UserRole = 'client' | 'admin';
export type PlanStatus =
  | 'active'
  | 'pending_payment'
  | 'awaiting_review'
  | 'expired'
  | 'blocked';
export type ProofStatus = 'em_analise' | 'aprovado' | 'rejeitado';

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
  role: UserRole;
  plan_status: PlanStatus;
  plan_expires_at: string | null;
  monthly_nfse_limit: number;
  admin_notes: string | null;
  updated_at: string;
}

export type BusinessProfileUpdate = Partial<
  Omit<
    BusinessProfile,
    'user_id' | 'updated_at' | 'role' | 'plan_status' | 'plan_expires_at' | 'monthly_nfse_limit' | 'admin_notes'
  >
>;

export interface AppSettings {
  id: string;
  plan_name: string;
  plan_price: number;
  default_monthly_nfse_limit: number;
  pix_key: string;
  pix_key_type: string;
  support_whatsapp: string;
  support_email: string;
  global_notice: string | null;
  updated_at: string;
}

export interface PaymentProof {
  id: string;
  user_id: string;
  user_email: string;
  company_name: string;
  payer_name: string | null;
  amount: number;
  file_path: string | null;
  file_name: string;
  mime_type: string;
  status: ProofStatus;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_user_id: string | null;
  target_email: string | null;
  details: string;
  created_at: string;
}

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
  principal?: number | null;
  multa?: number | null;
  juros?: number | null;
  apurado?: boolean | null;
  beneficio_inss?: boolean | null;
  data_acolhimento?: string | null; // YYYY-MM-DD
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
