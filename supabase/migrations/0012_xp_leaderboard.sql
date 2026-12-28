-- =====================================================================
-- 0012 XP + department leaderboard
--
-- XP is never stored as a mutable counter. It is derived (src/backend/core/xp.ts)
-- from real activity rows so it cannot be forged or drift:
--   sign-in days (this migration's `sign_ins` ledger), completed study
--   sessions, correct answers, challenge attempts, created challenges,
--   created packs and approved library submissions.
--
-- `sign_ins` keeps one row per user per Lagos day; the app records it when a
-- signed-in user opens the app or signs in. `crudd_leaderboard()` returns
-- the aggregate counts for every active account; the server turns them into
-- XP and ranks with the shared TypeScript rules.
-- =====================================================================

create table public.sign_ins (
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Africa/Lagos calendar day (same helpers as review scheduling and streaks).
  day date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.sign_ins enable row level security;
alter table public.sign_ins force row level security;
revoke all on public.sign_ins from anon, authenticated;

-- Record today's sign-in for the caller. Idempotent per day.
create or replace function public.crudd_record_sign_in()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day date;
  v_rows integer := 0;
  v_days integer := 0;
begin
  if v_uid is null or not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to earn XP.' using errcode = '42501';
  end if;

  v_day := public.lagos_date(now());
  insert into public.sign_ins (user_id, day)
  values (v_uid, v_day)
  on conflict (user_id, day) do nothing;
  get diagnostics v_rows = row_count;

  select count(*) into v_days from public.sign_ins where user_id = v_uid;

  return jsonb_build_object('recorded', v_rows > 0, 'day', v_day, 'days', v_days);
end;
$$;

revoke all on function public.crudd_record_sign_in() from public, anon;
grant execute on function public.crudd_record_sign_in() to authenticated;

-- Aggregate activity for every active account (signed-in callers only).
-- Returns an array of raw counts; XP and ranking happen in TypeScript.
create or replace function public.crudd_leaderboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to see the leaderboard.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
    into v_result
    from (
      select
        p.id as user_id,
        p.name,
        p.created_at,
        au.last_sign_in_at,
        coalesce((
          select jsonb_agg(s.day order by s.day)
            from public.sign_ins s
           where s.user_id = p.id
        ), '[]'::jsonb) as sign_in_days,
        coalesce((
          select count(*)
            from public.runs r
           where r.user_id = p.id
             and r.finished_at is not null
             and exists (select 1 from public.attempts a where a.run_id = r.id)
        ), 0) as completed_runs,
        coalesce((
          select count(*) from public.attempts a
           where a.user_id = p.id and a.strict_correct
        ), 0) as strict_correct,
        coalesce((
          select count(*) from public.attempts a
           where a.user_id = p.id and a.overridden and not a.strict_correct
        ), 0) as override_correct,
        coalesce((
          select jsonb_agg(ca.score order by ca.created_at)
            from public.challenge_attempts ca
           where ca.user_id = p.id
        ), '[]'::jsonb) as challenge_scores,
        coalesce((
          select count(*) from public.challenges c where c.creator_id = p.id
        ), 0) as challenges_created,
        coalesce((
          select count(*) from public.packs pk where pk.owner_id = p.id
        ), 0) as packs_created,
        coalesce((
          select count(*) from public.submissions s
           where s.submitted_by = p.id and s.status = 'approved'
        ), 0) as library_approved,
        greatest(
          (select max(a.answered_at) from public.attempts a where a.user_id = p.id),
          (select max(ca.created_at) from public.challenge_attempts ca where ca.user_id = p.id),
          au.last_sign_in_at
        ) as last_active_at
      from public.profiles p
      left join auth.users au on au.id = p.id
      where not p.disabled
        and p.role in ('student', 'reviewer', 'admin')
    ) x;

  return v_result;
end;
$$;

revoke all on function public.crudd_leaderboard() from public, anon;
grant execute on function public.crudd_leaderboard() to authenticated;
