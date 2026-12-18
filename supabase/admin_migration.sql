-- ============================================================================
-- GESTOR MEI — MIGRAÇÃO IDEMPOTENTE ADMIN, PAGAMENTOS & PGMEI DAS (SUPABASE)
-- Execute este script no SQL Editor do Supabase caso utilize banco PostgreSQL.
-- Nota: O ambiente atual executa sobre Firebase Firestore/Auth com regras
-- equivalentes aplicadas em firestore.rules.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Colunas de assinatura e papel em business_profiles
alter table public.business_profiles
  add column if not exists role text not null default 'client' check (role in ('client', 'admin')),
  add column if not exists plan_status text not null default 'pending_payment' check (plan_status in ('active', 'pending_payment', 'awaiting_review', 'expired', 'blocked')),
  add column if not exists plan_expires_at timestamptz,
  add column if not exists monthly_nfse_limit int not null default 8 check (monthly_nfse_limit >= 0),
  add column if not exists admin_notes text;

-- 2. Colunas PGMEI em das_payments
alter table public.das_payments
  add column if not exists principal numeric(12,2) not null default 0,
  add column if not exists multa numeric(12,2) not null default 0,
  add column if not exists juros numeric(12,2) not null default 0,
  add column if not exists apurado boolean not null default true,
  add column if not exists beneficio_inss boolean not null default false,
  add column if not exists data_acolhimento date;

-- 3. Função auxiliar de verificação de administrador
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_profiles
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

-- Impede que usuários comuns alterem campos privilegiados diretamente
create or replace function public.protect_business_profile_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    new.role := old.role;
    new.plan_status := old.plan_status;
    new.plan_expires_at := old.plan_expires_at;
    new.monthly_nfse_limit := old.monthly_nfse_limit;
    new.admin_notes := old.admin_notes;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_business_profile_admin_fields on public.business_profiles;
create trigger trg_protect_business_profile_admin_fields
  before update on public.business_profiles
  for each row execute function public.protect_business_profile_admin_fields();

-- 4. Tabela app_settings (linha única id = 1)
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  plan_name text not null default 'MEI Pro',
  plan_price numeric(12,2) not null default 89.00,
  default_monthly_nfse_limit int not null default 8,
  pix_key text not null default '(31) 98427-9865',
  pix_key_type text not null default 'Telefone',
  support_whatsapp text not null default '5531984279865',
  support_email text not null default 'daniel.gama2356@icloud.com',
  global_notice text,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (
  id, plan_name, plan_price, default_monthly_nfse_limit, pix_key, pix_key_type, support_whatsapp, support_email
)
values (
  1, 'MEI Pro', 89.00, 8, '(31) 98427-9865', 'Telefone', '5531984279865', 'daniel.gama2356@icloud.com'
)
on conflict (id) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "app_settings_select_authenticated" on public.app_settings;
create policy "app_settings_select_authenticated"
  on public.app_settings for select
  to authenticated
  using (true);

drop policy if exists "app_settings_admin_write" on public.app_settings;
create policy "app_settings_admin_write"
  on public.app_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Tabela payment_proofs
create table if not exists public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text not null default '',
  company_name text not null default '',
  payer_name text,
  amount numeric(12,2) not null default 89.00,
  file_path text,
  file_name text not null,
  mime_type text not null default 'application/pdf',
  status text not null default 'em_analise' check (status in ('em_analise', 'aprovado', 'rejeitado')),
  rejection_reason text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_proofs_user_created
  on public.payment_proofs (user_id, created_at desc);

drop trigger if exists trg_payment_proofs_updated_at on public.payment_proofs;
create trigger trg_payment_proofs_updated_at
  before update on public.payment_proofs
  for each row execute function public.set_updated_at();

alter table public.payment_proofs enable row level security;

drop policy if exists "payment_proofs_select_own_or_admin" on public.payment_proofs;
create policy "payment_proofs_select_own_or_admin"
  on public.payment_proofs for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "payment_proofs_insert_own" on public.payment_proofs;
create policy "payment_proofs_insert_own"
  on public.payment_proofs for insert
  to authenticated
  with check (auth.uid() = user_id and status = 'em_analise');

drop policy if exists "payment_proofs_admin_update" on public.payment_proofs;
create policy "payment_proofs_admin_update"
  on public.payment_proofs for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 6. Tabela admin_audit_logs
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id),
  admin_email text not null,
  action text not null,
  target_user_id uuid,
  target_email text,
  details text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created
  on public.admin_audit_logs (created_at desc);

alter table public.admin_audit_logs enable row level security;

drop policy if exists "admin_audit_logs_admin_select" on public.admin_audit_logs;
create policy "admin_audit_logs_admin_select"
  on public.admin_audit_logs for select
  to authenticated
  using (public.is_admin());

drop policy if exists "admin_audit_logs_admin_insert" on public.admin_audit_logs;
create policy "admin_audit_logs_admin_insert"
  on public.admin_audit_logs for insert
  to authenticated
  with check (public.is_admin() and admin_id = auth.uid());

-- 7. Bucket privado payment_proofs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment_proofs',
  'payment_proofs',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "payment_proofs_storage_select" on storage.objects;
create policy "payment_proofs_storage_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'payment_proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists "payment_proofs_storage_insert" on storage.objects;
create policy "payment_proofs_storage_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'payment_proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 8. Políticas administrativas de leitura nas tabelas operacionais
drop policy if exists "business_profiles_admin_select" on public.business_profiles;
create policy "business_profiles_admin_select"
  on public.business_profiles for select
  to authenticated
  using (public.is_admin());

drop policy if exists "nfse_requests_admin_all" on public.nfse_requests;
create policy "nfse_requests_admin_all"
  on public.nfse_requests for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "das_payments_admin_select" on public.das_payments;
create policy "das_payments_admin_select"
  on public.das_payments for select
  to authenticated
  using (public.is_admin());

drop policy if exists "quotes_admin_select" on public.quotes;
create policy "quotes_admin_select"
  on public.quotes for select
  to authenticated
  using (public.is_admin());

-- 9. RPCs administrativas e envio de comprovante
create or replace function public.submit_payment_proof(
  p_file_path text,
  p_file_name text,
  p_mime_type text,
  p_amount numeric,
  p_payer_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_company text;
  v_proof_id uuid;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  select coalesce(email, ''), coalesce(nullif(nome_fantasia, ''), nullif(razao_social, ''), app_title, 'Cliente MEI')
    into v_email, v_company
  from public.business_profiles
  where user_id = v_uid;

  insert into public.payment_proofs (
    user_id, user_email, company_name, payer_name, amount, file_path, file_name, mime_type, status
  )
  values (
    v_uid, coalesce(v_email, ''), coalesce(v_company, 'Cliente MEI'), p_payer_name, coalesce(p_amount, 89.00),
    p_file_path, p_file_name, coalesce(p_mime_type, 'application/pdf'), 'em_analise'
  )
  returning id into v_proof_id;

  update public.business_profiles
     set plan_status = 'awaiting_review'
   where user_id = v_uid
     and role <> 'admin';

  return v_proof_id;
end;
$$;

create or replace function public.admin_approve_account(
  p_proof_id uuid,
  p_days int default 30,
  p_monthly_nfse_limit int default 8,
  p_admin_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target_user uuid;
  v_target_email text;
  v_admin_email text;
begin
  if not public.is_admin() then
    raise exception 'Acesso não autorizado';
  end if;

  select user_id, user_email into v_target_user, v_target_email
  from public.payment_proofs
  where id = p_proof_id;

  if v_target_user is null then
    raise exception 'Comprovante não encontrado';
  end if;

  select email into v_admin_email from public.business_profiles where user_id = auth.uid();

  update public.payment_proofs
     set status = 'aprovado',
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_proof_id;

  update public.business_profiles
     set plan_status = 'active',
         plan_expires_at = greatest(coalesce(plan_expires_at, now()), now()) + make_interval(days => greatest(1, p_days)),
         monthly_nfse_limit = greatest(1, p_monthly_nfse_limit),
         admin_notes = coalesce(p_admin_notes, admin_notes)
   where user_id = v_target_user;

  insert into public.admin_audit_logs (admin_id, admin_email, action, target_user_id, target_email, details)
  values (
    auth.uid(),
    coalesce(v_admin_email, ''),
    'approve_payment',
    v_target_user,
    v_target_email,
    format('Comprovante aprovado (+%s dias, limite %s NFS-e/mês).', p_days, p_monthly_nfse_limit)
  );
end;
$$;

create or replace function public.admin_reject_proof(
  p_proof_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target_user uuid;
  v_target_email text;
  v_admin_email text;
begin
  if not public.is_admin() then
    raise exception 'Acesso não autorizado';
  end if;

  select user_id, user_email into v_target_user, v_target_email
  from public.payment_proofs
  where id = p_proof_id;

  if v_target_user is null then
    raise exception 'Comprovante não encontrado';
  end if;

  select email into v_admin_email from public.business_profiles where user_id = auth.uid();

  update public.payment_proofs
     set status = 'rejeitado',
         rejection_reason = nullif(trim(coalesce(p_reason, '')), ''),
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_proof_id;

  update public.business_profiles
     set plan_status = 'pending_payment'
   where user_id = v_target_user
     and plan_status = 'awaiting_review';

  insert into public.admin_audit_logs (admin_id, admin_email, action, target_user_id, target_email, details)
  values (
    auth.uid(),
    coalesce(v_admin_email, ''),
    'reject_payment',
    v_target_user,
    v_target_email,
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Comprovante rejeitado sem motivo informado.')
  );
end;
$$;

create or replace function public.admin_update_account(
  p_user_id uuid,
  p_plan_status text,
  p_plan_expires_at timestamptz,
  p_monthly_nfse_limit int,
  p_admin_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target_email text;
  v_admin_email text;
begin
  if not public.is_admin() then
    raise exception 'Acesso não autorizado';
  end if;

  if p_user_id = auth.uid() and p_plan_status = 'blocked' then
    raise exception 'Não é permitido bloquear a própria conta administradora';
  end if;

  select email into v_target_email from public.business_profiles where user_id = p_user_id;
  select email into v_admin_email from public.business_profiles where user_id = auth.uid();

  update public.business_profiles
     set plan_status = p_plan_status,
         plan_expires_at = p_plan_expires_at,
         monthly_nfse_limit = greatest(0, p_monthly_nfse_limit),
         admin_notes = p_admin_notes
   where user_id = p_user_id;

  insert into public.admin_audit_logs (admin_id, admin_email, action, target_user_id, target_email, details)
  values (
    auth.uid(),
    coalesce(v_admin_email, ''),
    'update_account',
    p_user_id,
    v_target_email,
    format('Status: %s, limite NFS-e: %s.', p_plan_status, p_monthly_nfse_limit)
  );
end;
$$;

create or replace function public.admin_set_account_status(
  p_user_id uuid,
  p_plan_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target_email text;
  v_admin_email text;
begin
  if not public.is_admin() then
    raise exception 'Acesso não autorizado';
  end if;

  if p_user_id = auth.uid() and p_plan_status = 'blocked' then
    raise exception 'Não é permitido bloquear a própria conta administradora';
  end if;

  select email into v_target_email from public.business_profiles where user_id = p_user_id;
  select email into v_admin_email from public.business_profiles where user_id = auth.uid();

  update public.business_profiles
     set plan_status = p_plan_status
   where user_id = p_user_id;

  insert into public.admin_audit_logs (admin_id, admin_email, action, target_user_id, target_email, details)
  values (
    auth.uid(),
    coalesce(v_admin_email, ''),
    'set_account_status',
    p_user_id,
    v_target_email,
    format('Status alterado para %s.', p_plan_status)
  );
end;
$$;

-- 10. Promover conta administradora inicial (execute substituindo se necessário)
update public.business_profiles
   set role = 'admin',
       plan_status = 'active'
 where lower(email) in ('daniel.gama2356@icloud.com', 'contato.businessgama@gmail.com');
