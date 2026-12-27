-- =====================================================================
-- 0011 access codes (owner-requested sign-in / sign-up method, 2026-12-27)
--
-- Owner override of BUILD_DIRECTIVE §1/§3 "invite codes excluded" (recorded
-- in DECISIONS.md): admins issue single-account access codes from the admin
-- dashboard. A code is required for email/password sign-up, can create an
-- account on its own (name + code), and can sign the bound account back in.
--
-- Codes are stored ONLY as SHA-256 hashes (plaintext is shown once at
-- creation). Each code can be bound to one account, can expire and can be
-- revoked at any time. All reads/writes happen through server routes using
-- the service role after an admin role check, or the admin list RPC below.
-- =====================================================================

create table public.access_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  label text not null default '' check (char_length(label) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  bound_user_id uuid unique references auth.users (id) on delete set null,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index access_codes_created_at_idx on public.access_codes (created_at desc);

alter table public.access_codes enable row level security;
alter table public.access_codes force row level security;

-- No RLS policies: clients can never select/insert/update/delete codes.
-- Only the service role (server routes) and the admin list RPC touch them.
revoke all on public.access_codes from public, anon, authenticated;
grant select, insert, update, delete on public.access_codes to service_role;

-- Admin list joins the bound account and creator names without exposing
-- code hashes or the auth schema. SECURITY DEFINER with an admin check.
create or replace function public.crudd_admin_list_access_codes()
returns table (
  id uuid,
  label text,
  created_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  bound_user_id uuid,
  bound_name text,
  bound_email text,
  last_used_at timestamptz,
  created_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.crudd_is_admin() then
    raise exception 'Admin role required.' using errcode = '42501';
  end if;
  return query
    select c.id, c.label, c.created_at, c.expires_at, c.revoked_at, c.bound_user_id,
           p.name, u.email::text, c.last_used_at, cb.name
    from public.access_codes c
    left join public.profiles p on p.id = c.bound_user_id
    left join auth.users u on u.id = c.bound_user_id
    left join public.profiles cb on cb.id = c.created_by
    order by c.created_at desc;
end;
$$;

revoke all on function public.crudd_admin_list_access_codes() from public, anon;
grant execute on function public.crudd_admin_list_access_codes() to authenticated;
