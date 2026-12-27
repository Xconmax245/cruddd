-- Minimal Supabase-compatible harness for running the CRUDD migrations and
-- database tests against a plain local Postgres. NOT used in production.
--
-- Provides: roles (anon, authenticated, service_role, authenticator), the
-- `auth` schema (users table, uid(), role(), jwt()), the `storage` schema
-- (buckets, objects) and the grants + default privileges that Supabase gives
-- to those roles. Deliberately grants table privileges broadly to `anon` and
-- `authenticated` so the tests prove RLS and revokes do the work, not missing
-- GRANTs.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator noinherit login;

grant anon, authenticated, service_role to authenticator;

create schema if not exists auth;
create schema if not exists storage;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  aud varchar(255),
  role varchar(255),
  email varchar(255) unique,
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_sign_in_at timestamptz
);

grant usage on schema auth to anon, authenticated, service_role;
grant select, update on auth.users to authenticated;
grant select, insert, update, delete on auth.users to service_role;

-- Same contract as Supabase's auth.uid(): the "sub" claim of request.jwt.claims.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')
  )::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '')
  )::text;
$$;

create or replace function auth.email()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'), '')
  )::text;
$$;

grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;
grant execute on function auth.email() to anon, authenticated, service_role;

-- POSTGRES has a role named "postgres" (the bootstrap superuser); the
-- Supabase trigger fires as supabase_auth_admin. Our trigger is a regular
-- (non-security-invoker-restricted) trigger function owned by postgres, so
-- auth.users triggers work as-is when run as postgres or service_role.

-- ---- storage (subset of Supabase's schema used by migration 0008) ----
create table storage.buckets (
  id text primary key,
  name text not null,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  owner_id text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  user_metadata jsonb
);

alter table storage.objects enable row level security;

create or replace function storage.foldername(name text)
returns text[]
language plpgsql
immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end;
$$;

create or replace function storage.extension(name text)
returns text
language plpgsql
immutable
as $$
declare
  _parts text[];
  _filename text;
begin
  select string_to_array(name, '/') into _parts;
  select _parts[array_length(_parts, 1)] into _filename;
  return reverse(split_part(reverse(_filename), '.', 1));
end;
$$;

create or replace function storage.filename(name text)
returns text
language plpgsql
immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end;
$$;

grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
grant execute on function storage.extension(text) to anon, authenticated, service_role;
grant execute on function storage.filename(text) to anon, authenticated, service_role;

-- ---- Supabase's default privileges on public ----
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- ---- test helpers (available to every *.test.sql) ----
-- ---------------------------------------------------------------------
-- Helpers: become a given Postgres role and JWT claims. SET LOCAL ROLE makes
-- privileges and RLS apply for real (a superuser session bypasses RLS).
-- Each block that calls this must end with `reset role;`.
-- ---------------------------------------------------------------------
create or replace function public.test_as(p_role text, p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_user)::text, true);
  perform set_config('request.jwt.claim.role', p_role, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  execute format('set local role %I', p_role);
end;
$$;

create or replace function public.test_count(p_sql text)
returns bigint
language plpgsql
as $$
declare
  v bigint;
begin
  execute format('select count(*) from (%s) q', p_sql) into v;
  return v;
end;
$$;

create or replace function public.test_expect_denied(p_sql text, p_label text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    return; -- denied as expected
  end;
  raise exception 'FAIL: expected denial but succeeded: %', p_label;
end;
$$;

grant execute on function public.test_as(text, uuid) to authenticated, anon;
grant execute on function public.test_count(text) to authenticated, anon, service_role;
grant execute on function public.test_expect_denied(text, text) to authenticated, anon;

