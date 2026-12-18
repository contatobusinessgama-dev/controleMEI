-- ============================================================================
-- GESTOR MEI — SCHEMA COMPLETO SUPABASE (PostgreSQL + RLS + Trigger + Storage)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- ============================================================================

-- Extensão para UUIDs (já habilitada por padrão no Supabase, mas garantida)
create extension if not exists pgcrypto;

-- Função genérica de atualização automática de updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 1. TABELA: business_profiles
-- ============================================================================
create table if not exists public.business_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  app_title text not null default 'Gestor MEI',
  nome_fantasia text default '',
  razao_social text default '',
  cnpj text default '',
  inscricao_municipal text default '',
  telefone text default '',
  email text default '',
  cep text default '',
  rua text default '',
  numero text default '',
  complemento text default '',
  bairro text default '',
  cidade text default '',
  uf text default '',
  logo_path text,
  logo_url text,
  nfse_whatsapp_target text not null default '5531984279865',
  nfse_message_template text not null default E'📄 *SOLICITAÇÃO DE NFS-e*\n*Protocolo:* {{protocolo}}\n\n🏢 *PRESTADOR*\n*Empresa:* {{empresa}}\n*CNPJ:* {{cnpj_empresa}}\n\n👤 *TOMADOR (CLIENTE)*\n*Nome / Razão Social:* {{cliente}}\n*CPF / CNPJ:* {{documento}}\n*Inscrição Estadual:* {{ie}}\n*E-mail:* {{email}}\n*WhatsApp:* {{whatsapp_cliente}}\n*Endereço:* {{endereco}}\n\n🧾 *DADOS DO SERVIÇO*\n*Competência:* {{competencia}}\n*Valor:* {{valor}}\n*Descrição:*\n{{descricao}}\n\n📝 *Observações:* {{observacoes}}',
  whatsapp_webhook_url text,
  default_das_amount numeric(12,2),
  default_das_due_day int not null default 20 check (default_das_due_day between 1 and 28),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_business_profiles_updated_at on public.business_profiles;
create trigger trg_business_profiles_updated_at
  before update on public.business_profiles
  for each row execute function public.set_updated_at();

alter table public.business_profiles enable row level security;

drop policy if exists "business_profiles_select_own" on public.business_profiles;
create policy "business_profiles_select_own"
  on public.business_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "business_profiles_insert_own" on public.business_profiles;
create policy "business_profiles_insert_own"
  on public.business_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "business_profiles_update_own" on public.business_profiles;
create policy "business_profiles_update_own"
  on public.business_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "business_profiles_delete_own" on public.business_profiles;
create policy "business_profiles_delete_own"
  on public.business_profiles for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- 2. TABELA: nfse_requests
-- ============================================================================
create table if not exists public.nfse_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  protocol text not null,
  status text not null default 'enviada' check (status in ('pendente', 'enviada', 'emitida', 'cancelada')),
  cliente_nome text not null,
  documento text not null,
  inscricao_estadual text,
  email text not null,
  whatsapp text,
  cep text not null,
  rua text not null,
  numero text not null,
  complemento text,
  bairro text not null,
  cidade text not null,
  uf text not null,
  competencia text not null,
  valor numeric(12,2) not null check (valor > 0),
  descricao_servico text not null,
  observacoes text,
  formatted_message text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nfse_requests_user_protocol_unique unique (user_id, protocol)
);

create index if not exists idx_nfse_requests_user_created
  on public.nfse_requests (user_id, created_at desc);

drop trigger if exists trg_nfse_requests_updated_at on public.nfse_requests;
create trigger trg_nfse_requests_updated_at
  before update on public.nfse_requests
  for each row execute function public.set_updated_at();

alter table public.nfse_requests enable row level security;

drop policy if exists "nfse_requests_select_own" on public.nfse_requests;
create policy "nfse_requests_select_own"
  on public.nfse_requests for select
  using (auth.uid() = user_id);

drop policy if exists "nfse_requests_insert_own" on public.nfse_requests;
create policy "nfse_requests_insert_own"
  on public.nfse_requests for insert
  with check (auth.uid() = user_id);

drop policy if exists "nfse_requests_update_own" on public.nfse_requests;
create policy "nfse_requests_update_own"
  on public.nfse_requests for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "nfse_requests_delete_own" on public.nfse_requests;
create policy "nfse_requests_delete_own"
  on public.nfse_requests for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- 3. TABELA: das_payments
-- ============================================================================
create table if not exists public.das_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ano int not null,
  mes int not null check (mes between 1 and 12),
  competencia text not null,
  vencimento date not null,
  valor numeric(12,2) not null default 0,
  status text not null default 'pendente' check (status in ('pendente', 'pago', 'vencido')),
  codigo_barras_ou_pix text,
  guia_path text,
  comprovante_path text,
  observacoes text,
  pago_em timestamptz,
  updated_at timestamptz not null default now(),
  constraint das_payments_user_ano_mes_unique unique (user_id, ano, mes)
);

create index if not exists idx_das_payments_user_ano
  on public.das_payments (user_id, ano, mes);

drop trigger if exists trg_das_payments_updated_at on public.das_payments;
create trigger trg_das_payments_updated_at
  before update on public.das_payments
  for each row execute function public.set_updated_at();

alter table public.das_payments enable row level security;

drop policy if exists "das_payments_select_own" on public.das_payments;
create policy "das_payments_select_own"
  on public.das_payments for select
  using (auth.uid() = user_id);

drop policy if exists "das_payments_insert_own" on public.das_payments;
create policy "das_payments_insert_own"
  on public.das_payments for insert
  with check (auth.uid() = user_id);

drop policy if exists "das_payments_update_own" on public.das_payments;
create policy "das_payments_update_own"
  on public.das_payments for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "das_payments_delete_own" on public.das_payments;
create policy "das_payments_delete_own"
  on public.das_payments for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- 4. TABELA: quotes
-- ============================================================================
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  numero text not null,
  status text not null default 'rascunho' check (status in ('rascunho', 'enviado', 'aprovado', 'recusado')),
  cliente_nome text not null,
  cliente_documento text,
  cliente_telefone text,
  cliente_email text,
  cliente_endereco text,
  descricao text not null,
  valor_total numeric(12,2) not null check (valor_total >= 0),
  desconto numeric(12,2) not null default 0 check (desconto >= 0),
  validade_dias int not null default 7 check (validade_dias > 0),
  condicoes_pagamento text,
  prazo_execucao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quotes_user_numero_unique unique (user_id, numero)
);

create index if not exists idx_quotes_user_created
  on public.quotes (user_id, created_at desc);

drop trigger if exists trg_quotes_updated_at on public.quotes;
create trigger trg_quotes_updated_at
  before update on public.quotes
  for each row execute function public.set_updated_at();

alter table public.quotes enable row level security;

drop policy if exists "quotes_select_own" on public.quotes;
create policy "quotes_select_own"
  on public.quotes for select
  using (auth.uid() = user_id);

drop policy if exists "quotes_insert_own" on public.quotes;
create policy "quotes_insert_own"
  on public.quotes for insert
  with check (auth.uid() = user_id);

drop policy if exists "quotes_update_own" on public.quotes;
create policy "quotes_update_own"
  on public.quotes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "quotes_delete_own" on public.quotes;
create policy "quotes_delete_own"
  on public.quotes for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- 5. TRIGGER: handle_new_user() em auth.users
-- Cria o perfil inicial automaticamente ao cadastrar usuário
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.business_profiles (
    user_id,
    email,
    nfse_whatsapp_target
  )
  values (
    new.id,
    coalesce(new.email, ''),
    '5531984279865'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- 6. STORAGE BUCKETS & POLÍTICAS RLS (logos e das_docs)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('das_docs', 'das_docs', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Políticas para bucket "logos" (pasta auth.uid()/*)
drop policy if exists "logos_public_read" on storage.objects;
create policy "logos_public_read"
  on storage.objects for select
  using (bucket_id = 'logos');

drop policy if exists "logos_user_insert" on storage.objects;
create policy "logos_user_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "logos_user_update" on storage.objects;
create policy "logos_user_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "logos_user_delete" on storage.objects;
create policy "logos_user_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Políticas para bucket privado "das_docs" (pasta auth.uid()/*)
drop policy if exists "das_docs_user_select" on storage.objects;
create policy "das_docs_user_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'das_docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "das_docs_user_insert" on storage.objects;
create policy "das_docs_user_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'das_docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "das_docs_user_update" on storage.objects;
create policy "das_docs_user_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'das_docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'das_docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "das_docs_user_delete" on storage.objects;
create policy "das_docs_user_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'das_docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
