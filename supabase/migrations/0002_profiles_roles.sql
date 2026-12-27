-- =====================================================================
-- 0002 profiles, role helpers and admin user management
-- BUILD_DIRECTIVE §3 (roles, last admin, disabled accounts) & §9
-- =====================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  role public.user_role not null default 'student',
  disabled boolean not null default false,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

-- ---------------------------------------------------------------------
-- Role helpers. SECURITY DEFINER so policies can read profiles without
-- recursing into profiles' own RLS. Disabled accounts resolve to NULL /
-- false, which makes every "is active / is role" check fail closed.
-- ---------------------------------------------------------------------
create or replace function public.crudd_current_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid() and not p.disabled;
$$;

create or replace function public.crudd_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and not p.disabled
  );
$$;

create or replace function public.crudd_is_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and not p.disabled and p.role in ('student', 'reviewer', 'admin')
  );
$$;

create or replace function public.crudd_is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and not p.disabled and p.role in ('reviewer', 'admin')
  );
$$;

create or replace function public.crudd_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and not p.disabled and p.role = 'admin'
  );
$$;

-- True when the caller must change a temporary password. Used to gate
-- every data-access policy until the password change completes.
create or replace function public.crudd_must_change_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.must_change_password from public.profiles p where p.id = auth.uid()), true);
$$;

-- ---------------------------------------------------------------------
-- New auth user -> profile. Role is ALWAYS 'student' here: sign-up
-- metadata can never grant a role. First admin is promoted by SQL.
-- ---------------------------------------------------------------------
create or replace function public.crudd_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := btrim(coalesce(new.raw_user_meta_data ->> 'name', ''));
  if char_length(v_name) < 2 then
    v_name := split_part(coalesce(new.email, 'student'), '@', 1);
  end if;
  v_name := left(v_name, 80);

  insert into public.profiles (id, name, role, disabled, must_change_password)
  values (new.id, v_name, 'student', false, false)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.crudd_handle_new_user();

-- ---------------------------------------------------------------------
-- Guard: only admins (or the service role) may change role, disabled or
-- must_change_password. Regular users may only edit their own name.
-- ---------------------------------------------------------------------
create or replace function public.crudd_profiles_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'Profile id cannot be changed.' using errcode = '42501';
  end if;
  if new.role <> old.role
     or new.disabled <> old.disabled
     or new.must_change_password <> old.must_change_password
     or new.created_at <> old.created_at then
    -- Allowed: the service role (server-side admin API), the table owner
    -- (SQL editor / migrations / first-admin step) and active admins.
    if auth.role() is distinct from 'service_role'
       and current_user not in ('postgres', 'supabase_admin')
       and not public.crudd_is_admin() then
      raise exception 'You cannot change your role, disabled state or password flags.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.crudd_profiles_guard();

-- ---------------------------------------------------------------------
-- RLS: users read their own profile; admins read all; nobody writes
-- directly except their own name (column privilege + policy below).
-- ---------------------------------------------------------------------
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy profiles_select_admin on public.profiles
  for select to authenticated
  using (public.crudd_is_admin());

create policy profiles_update_own_name on public.profiles
  for update to authenticated
  using (id = auth.uid() and not public.crudd_must_change_password())
  with check (id = auth.uid());

-- Column-level privileges: authenticated users may only update `name`.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;

-- Also pin the trigger functions so clients cannot call them directly.
revoke all on function public.crudd_handle_new_user() from public, anon, authenticated;
revoke all on function public.crudd_profiles_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: update my display name (validated, works even while a password
-- change is pending so the settings screen is not stuck).
-- ---------------------------------------------------------------------
create or replace function public.crudd_update_my_name(p_name text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.profiles;
begin
  if auth.uid() is null or not public.crudd_is_active() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Name must be between 2 and 80 characters.' using errcode = '22023';
  end if;
  update public.profiles set name = v_name where id = auth.uid() returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Admin RPCs. The last admin can never be demoted or disabled.
-- ---------------------------------------------------------------------
create or replace function public.crudd_admin_set_role(p_user_id uuid, p_role public.user_role)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.profiles;
  v_other_admins integer;
  v_row public.profiles;
begin
  if not public.crudd_is_admin() then
    raise exception 'Admin role required.' using errcode = '42501';
  end if;
  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found.' using errcode = 'P0002';
  end if;
  if v_target.role = 'admin' and p_role <> 'admin' then
    select count(*) into v_other_admins
    from public.profiles
    where role = 'admin' and not disabled and id <> p_user_id;
    if v_other_admins = 0 then
      raise exception 'The last admin cannot be demoted.' using errcode = '23514';
    end if;
  end if;
  update public.profiles set role = p_role where id = p_user_id returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.crudd_admin_set_disabled(p_user_id uuid, p_disabled boolean)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.profiles;
  v_other_admins integer;
  v_row public.profiles;
begin
  if not public.crudd_is_admin() then
    raise exception 'Admin role required.' using errcode = '42501';
  end if;
  if p_disabled and p_user_id = auth.uid() then
    raise exception 'You cannot disable your own account.' using errcode = '23514';
  end if;
  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found.' using errcode = 'P0002';
  end if;
  if p_disabled and v_target.role = 'admin' then
    select count(*) into v_other_admins
    from public.profiles
    where role = 'admin' and not disabled and id <> p_user_id;
    if v_other_admins = 0 then
      raise exception 'The last admin cannot be disabled.' using errcode = '23514';
    end if;
  end if;
  update public.profiles set disabled = p_disabled where id = p_user_id returning * into v_row;
  return v_row;
end;
$$;

-- Admin listing joins auth.users for email + last sign-in (auth schema is
-- not exposed to clients through PostgREST).
create or replace function public.crudd_admin_list_users()
returns table (
  id uuid,
  name text,
  email text,
  role public.user_role,
  disabled boolean,
  must_change_password boolean,
  created_at timestamptz,
  last_sign_in_at timestamptz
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
    select p.id, p.name, u.email::text, p.role, p.disabled, p.must_change_password, p.created_at, u.last_sign_in_at
    from public.profiles p
    join auth.users u on u.id = p.id
    order by p.created_at desc;
end;
$$;

-- ---------------------------------------------------------------------
-- Function privileges: only signed-in users may call these RPCs.
-- ---------------------------------------------------------------------
revoke all on function public.crudd_update_my_name(text) from public, anon;
revoke all on function public.crudd_admin_set_role(uuid, public.user_role) from public, anon;
revoke all on function public.crudd_admin_set_disabled(uuid, boolean) from public, anon;
revoke all on function public.crudd_admin_list_users() from public, anon;
grant execute on function public.crudd_update_my_name(text) to authenticated;
grant execute on function public.crudd_admin_set_role(uuid, public.user_role) to authenticated;
grant execute on function public.crudd_admin_set_disabled(uuid, boolean) to authenticated;
grant execute on function public.crudd_admin_list_users() to authenticated;
grant execute on function public.crudd_current_role() to authenticated;
grant execute on function public.crudd_is_active() to authenticated;
grant execute on function public.crudd_is_student() to authenticated;
grant execute on function public.crudd_is_reviewer() to authenticated;
grant execute on function public.crudd_is_admin() to authenticated;
grant execute on function public.crudd_must_change_password() to authenticated;
grant execute on function public.crudd_norm_answer(text) to anon, authenticated;
grant execute on function public.crudd_grade(text, text, text[]) to anon, authenticated;
grant execute on function public.lagos_date(timestamptz) to anon, authenticated;
grant execute on function public.lagos_day_start(date) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Documented first-admin setup (BUILD_DIRECTIVE §3):
--
--   1. Create the user in Supabase Dashboard > Authentication > Users
--      (email + password; "Auto Confirm User" so email confirmation stays off).
--   2. Promote by email:
--
--      update public.profiles p
--         set role = 'admin'
--        from auth.users u
--       where u.id = p.id and u.email = 'admin@example.edu.ng';
--
--   This SQL step is the ONLY way to create the first admin. There is no
--   public admin sign-up and sign-up metadata can never set a role.
-- ---------------------------------------------------------------------
