-- Migration: Admin Trusted Devices, Admin Sessions & Auto-Revocation Triggers
-- Run this migration in Supabase SQL Editor after 20240109000000_fix_google_signup_trigger.sql.

-- 1. Track security version on profiles (incremented on password/role changes to invalidate stale trusted devices/sessions)
alter table public.profiles
  add column if not exists admin_security_version integer not null default 1;

-- 2. Trusted Devices Table (hashed token only; never stores raw token secrets)
create table if not exists public.admin_trusted_devices (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  role_snapshot text not null,
  security_version integer not null default 1,
  user_agent_summary text not null default 'Unknown browser',
  device_fingerprint text not null default '',
  ip_address text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text
);

create index if not exists idx_admin_trusted_devices_user on public.admin_trusted_devices (user_id, created_at desc);
create index if not exists idx_admin_trusted_devices_hash on public.admin_trusted_devices (token_hash) where revoked_at is null;
create index if not exists idx_admin_trusted_devices_expires on public.admin_trusted_devices (expires_at);

alter table public.admin_trusted_devices enable row level security;

-- Read-only visibility for active admins on their own rows; ALL writes require service_role (server-only)
drop policy if exists "Admins can view own trusted devices" on public.admin_trusted_devices;
create policy "Admins can view own trusted devices"
  on public.admin_trusted_devices for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.role in ('support', 'admin', 'super_admin')
        and profiles.is_suspended = false
        and profiles.is_deleted = false
    )
  );

-- Note: No INSERT/UPDATE/DELETE policies are created for anon or authenticated roles,
-- guaranteeing strictly server-side (service_role) writes.

-- 3. Admin Sessions Table (tracks 2h idle & 12h max lifetime + instant revocation)
create table if not exists public.admin_sessions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  auth_method text not null check (auth_method in ('totp', 'trusted_device', 'dev_bypass')),
  trusted_device_id uuid references public.admin_trusted_devices(id) on delete set null,
  role_snapshot text not null,
  security_version integer not null default 1,
  user_agent_summary text not null default 'Unknown browser',
  ip_address text,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text
);

create index if not exists idx_admin_sessions_user on public.admin_sessions (user_id, created_at desc);
create index if not exists idx_admin_sessions_active on public.admin_sessions (user_id, last_activity_at desc) where revoked_at is null;

alter table public.admin_sessions enable row level security;

drop policy if exists "Admins can view own sessions" on public.admin_sessions;
create policy "Admins can view own sessions"
  on public.admin_sessions for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.role in ('support', 'admin', 'super_admin')
        and profiles.is_suspended = false
        and profiles.is_deleted = false
    )
  );

-- 4. Automatic invalidation triggers when role/suspension/deletion or password changes
create or replace function public.invalidate_admin_security_on_profile_change()
returns trigger as $$
declare
  reason_text text;
begin
  if new.role is distinct from old.role
     or new.is_suspended is distinct from old.is_suspended
     or new.is_deleted is distinct from old.is_deleted then

    reason_text := case
      when new.role is distinct from old.role then 'role_changed'
      else 'account_status_changed'
    end;

    new.admin_security_version := coalesce(old.admin_security_version, 1) + 1;
    new.admin_session_revoked_at := now();

    update public.admin_trusted_devices
       set revoked_at = now(),
           revoked_reason = coalesce(revoked_reason, reason_text)
     where user_id = new.id
       and revoked_at is null;

    update public.admin_sessions
       set revoked_at = now(),
           revoked_reason = coalesce(revoked_reason, reason_text)
     where user_id = new.id
       and revoked_at is null;
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists tr_invalidate_admin_security_on_profile_change on public.profiles;
create trigger tr_invalidate_admin_security_on_profile_change
  before update on public.profiles
  for each row execute procedure public.invalidate_admin_security_on_profile_change();

create or replace function public.invalidate_admin_security_on_password_change()
returns trigger as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update public.profiles
       set admin_security_version = coalesce(admin_security_version, 1) + 1,
           admin_session_revoked_at = now()
     where id = new.id;

    update public.admin_trusted_devices
       set revoked_at = now(),
           revoked_reason = coalesce(revoked_reason, 'password_changed')
     where user_id = new.id
       and revoked_at is null;

    update public.admin_sessions
       set revoked_at = now(),
           revoked_reason = coalesce(revoked_reason, 'password_changed')
     where user_id = new.id
       and revoked_at is null;
  end if;
  return new;
exception when others then
  raise warning 'invalidate_admin_security_on_password_change warning: %', SQLERRM;
  return new;
end;
$$ language plpgsql security definer;

do $$
begin
  drop trigger if exists tr_invalidate_admin_security_on_password_change on auth.users;
  create trigger tr_invalidate_admin_security_on_password_change
    after update on auth.users
    for each row execute procedure public.invalidate_admin_security_on_password_change();
exception when insufficient_privilege then
  raise warning 'Skipping auth.users password trigger due to privilege limit; app-level invalidation remains active.';
end $$;
