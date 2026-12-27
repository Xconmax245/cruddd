-- =====================================================================
-- 0005 challenges (BUILD_DIRECTIVE §7 & §8 & §9)
--
--  * Freeze cards, order and timer at creation.
--  * The creator ("challenger") completes a run first; the link is only
--    playable once that first attempt exists.
--  * Unguessable code (128-bit base64url from pgcrypto, never the row id).
--  * Signed-in users only; graded on the server; no override; answers are
--    shown only after the caller's run.
--  * First attempt only counts (enforced by a unique index + RPC check).
--  * Rank by correct count, then total time.
--  * Deleting the source pack does not break the link (snapshot is self-
--    contained; source_pack_id is ON DELETE SET NULL).
--  * Creator can revoke; anyone signed in with the link can see the cards.
-- =====================================================================

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{20,64}$'),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  source_pack_id uuid references public.packs (id) on delete set null,
  -- Frozen copy of title, course, ordered cards and image paths.
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and snapshot ? 'cards' and snapshot ? 'title'),
  -- Frozen settings: mode, count, timer_seconds, order (card ids array).
  settings jsonb not null check (jsonb_typeof(settings) = 'object' and settings ? 'mode' and settings ? 'count' and settings ? 'timer_seconds'),
  revoked boolean not null default false,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint challenges_code_len check (char_length(code) >= 20)
);

create index challenges_creator_idx on public.challenges (creator_id, created_at desc);
create index challenges_source_pack_idx on public.challenges (source_pack_id);

create table public.challenge_attempts (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  -- Per-card grading detail: [{card_ref, strict_correct, timed_out, typed}]
  results jsonb not null default '[]'::jsonb,
  score integer not null check (score >= 0),
  total integer not null check (total >= 0),
  duration_ms integer not null check (duration_ms >= 0),
  created_at timestamptz not null default now(),
  -- First attempt only counts: one attempt per user per challenge.
  unique (challenge_id, user_id)
);

create index challenge_attempts_rank_idx on public.challenge_attempts (challenge_id, score desc, duration_ms asc);
create index challenge_attempts_user_idx on public.challenge_attempts (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- RLS: only the creator sees the challenge row directly; everyone else
-- (and the creator) goes through the SECURITY DEFINER RPCs, which strip
-- answers until the caller has finished their attempt.
-- ---------------------------------------------------------------------
alter table public.challenges enable row level security;
alter table public.challenges force row level security;
alter table public.challenge_attempts enable row level security;
alter table public.challenge_attempts force row level security;

create policy challenges_select_creator on public.challenges
  for select to authenticated
  using (creator_id = auth.uid() and public.crudd_is_active());

create policy challenge_attempts_select_own on public.challenge_attempts
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active());

create policy challenge_attempts_select_creator on public.challenge_attempts
  for select to authenticated
  using (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_attempts.challenge_id and c.creator_id = auth.uid()
    )
    and public.crudd_is_active()
  );

revoke all on public.challenges, public.challenge_attempts from anon, authenticated;
grant select on public.challenges, public.challenge_attempts to authenticated;

-- ---------------------------------------------------------------------
-- Image retention: keep images that any snapshot still uses.
-- Called by storage cleanup (server) and enforced around image deletion.
-- ---------------------------------------------------------------------
-- image_paths maps image_id -> storage path, so the path is in the VALUES.
create or replace function public.crudd_image_path_in_snapshots(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.submissions s
    where s.status in ('pending', 'approved')
      and exists (select 1 from jsonb_each_text(coalesce(s.snapshot -> 'image_paths', '{}'::jsonb)) t(k, val) where t.val = p_path)
  ) or exists (
    select 1 from public.library_versions v
    where exists (select 1 from jsonb_each_text(coalesce(v.snapshot -> 'image_paths', '{}'::jsonb)) t(k, val) where t.val = p_path)
  ) or exists (
    select 1 from public.challenges ch
    where exists (select 1 from jsonb_each_text(coalesce(ch.snapshot -> 'image_paths', '{}'::jsonb)) t(k, val) where t.val = p_path)
  );
$$;

-- Prevent deleting an image row that a snapshot still references.
create or replace function public.crudd_images_retention_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.crudd_image_path_in_snapshots(old.path) then
    raise exception 'This image is used by a submitted, library or challenge snapshot and must be kept.'
      using errcode = '23503';
  end if;
  return old;
end;
$$;

create trigger images_retention_guard
  before delete on public.images
  for each row execute function public.crudd_images_retention_guard();

revoke all on function public.crudd_images_retention_guard() from public, anon, authenticated;
grant execute on function public.crudd_image_path_in_snapshots(text) to service_role;

-- ---------------------------------------------------------------------
-- Freeze a pack's cards for a challenge. Returns the snapshot JSON.
-- p_kind: 'pack' (private pack, caller must own it) or 'lib' (approved
-- library pack, current version).
-- ---------------------------------------------------------------------
create or replace function public.crudd_challenge_snapshot(
  p_kind text,
  p_pack_id uuid,
  p_mode public.pack_mode,
  p_count integer,
  p_card_ids text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_course text;
  v_lib_version uuid;
  v_all jsonb;
  v_selected jsonb;
  v_ids text[];
  v_paths jsonb := '{}'::jsonb;
  v_card jsonb;
  v_index integer;
  v_output jsonb := '[]'::jsonb;
begin
  if p_kind = 'pack' then
    if not public.crudd_owns_pack(p_pack_id) then
      raise exception 'Pack not found.' using errcode = 'P0002';
    end if;
    select title, course into v_title, v_course from public.packs where id = p_pack_id;
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', c.id::text,
             'type', c.type::text,
             'question', c.question,
             'answer', c.answer,
             'alternatives', to_jsonb(c.alternatives),
             'source', c.source,
             'topic', c.topic,
             'reversible', c.reversible,
             'image_id', c.image_id,
             'image_path', i.path
           ) order by c.position, c.updated_at, c.id), '[]'::jsonb)
      into v_all
      from public.cards c
      left join public.images i on i.id = c.image_id
     where c.pack_id = p_pack_id and c.deleted_at is null;
  elsif p_kind = 'lib' then
    if not (public.crudd_is_student() and not public.crudd_must_change_password()) then
      raise exception 'Not authorised.' using errcode = '42501';
    end if;
    select lp.current_version_id into v_lib_version from public.library_packs lp
     where lp.id = p_pack_id and lp.current_version_id is not null and not lp.hidden;
    if v_lib_version is null then
      raise exception 'Library pack not found.' using errcode = 'P0002';
    end if;
    select v.snapshot -> 'pack' ->> 'title', v.snapshot -> 'pack' ->> 'course', v.snapshot -> 'cards'
      into v_title, v_course, v_all
      from public.library_versions v
     where v.id = v_lib_version;
    v_all := coalesce(v_all, '[]'::jsonb);
  else
    raise exception 'Invalid pack kind.' using errcode = '22023';
  end if;

  -- Mode eligibility: reverse mode offers only reversible text cards.
  select coalesce(jsonb_agg(e order by e_ord), '[]'::jsonb)
    into v_all
    from (
      select e, (ordinality) as e_ord
      from jsonb_array_elements(v_all) with ordinality as t(e, ordinality)
      where (p_mode = 'normal')
         or (e ->> 'type' = 'text' and (e ->> 'reversible')::boolean = true)
    ) s;

  if jsonb_array_length(v_all) = 0 then
    raise exception 'This pack has no cards for the selected mode.' using errcode = '22023';
  end if;

  -- Freeze order: explicit card ids (in that order) when provided, else pack order.
  if p_card_ids is not null and array_length(p_card_ids, 1) > 0 then
    select coalesce(jsonb_agg(e order by pos), '[]'::jsonb)
      into v_selected
      from unnest(p_card_ids) with ordinality as wanted(card_id, pos)
      join lateral (
        select e from jsonb_array_elements(v_all) el(e) where e ->> 'id' = wanted.card_id limit 1
      ) found on true;
  else
    v_selected := v_all;
  end if;

  if jsonb_array_length(v_selected) = 0 then
    raise exception 'None of the selected cards are available for this challenge.' using errcode = '22023';
  end if;

  if p_count < 1 or p_count > 500 then
    raise exception 'Card count must be between 1 and 500.' using errcode = '22023';
  end if;
  if p_count > jsonb_array_length(v_selected) then
    raise exception 'Not enough eligible cards for the requested count.' using errcode = '22023';
  end if;

  -- Build the frozen card list; record image paths for retention + delivery.
  v_index := 0;
  for v_card in select value from jsonb_array_elements(v_selected) limit p_count loop
    v_index := v_index + 1;
    v_output := v_output || jsonb_build_array(jsonb_build_object(
      'id', v_card ->> 'id',
      'type', v_card ->> 'type',
      'question', v_card ->> 'question',
      'answer', v_card ->> 'answer',
      'alternatives', coalesce(v_card -> 'alternatives', '[]'::jsonb),
      'source', v_card ->> 'source',
      'topic', v_card ->> 'topic',
      'reversible', coalesce((v_card ->> 'reversible')::boolean, false),
      'image_id', v_card -> 'image_id',
      'image_path', v_card -> 'image_path'
    ));
    if coalesce(v_card ->> 'image_path', '') <> '' then
      v_paths := v_paths || jsonb_build_object(v_card ->> 'image_id', v_card ->> 'image_path');
    end if;
  end loop;

  return jsonb_build_object(
    'version', 1,
    'title', coalesce(v_title, 'Challenge'),
    'course', coalesce(v_course, ''),
    'cards', v_output,
    'image_paths', v_paths
  );
end;
$$;

create or replace function public.crudd_create_challenge(
  p_kind text,
  p_pack_id uuid,
  p_mode public.pack_mode,
  p_count integer,
  p_timer_seconds integer,
  p_card_ids text[] default null
)
returns public.challenges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_snapshot jsonb;
  v_code text;
  v_row public.challenges;
  v_attempt integer := 0;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to create a challenge.' using errcode = '42501';
  end if;
  if p_kind not in ('pack', 'lib') then
    raise exception 'Invalid pack kind.' using errcode = '22023';
  end if;
  if p_timer_seconds is not null and p_timer_seconds not in (15, 30, 60) and (p_timer_seconds < 5 or p_timer_seconds > 600) then
    raise exception 'Timer must be off, 15, 30, 60 seconds, or a custom 5–600 seconds.' using errcode = '22023';
  end if;

  v_snapshot := public.crudd_challenge_snapshot(p_kind, p_pack_id, p_mode, p_count, p_card_ids);

  loop
    v_attempt := v_attempt + 1;
    v_code := public.crudd_random_token(16);
    begin
      insert into public.challenges (code, creator_id, source_pack_id, snapshot, settings)
      values (
        v_code,
        auth.uid(),
        case when p_kind = 'pack' then p_pack_id else null end,
        v_snapshot,
        jsonb_build_object(
          'mode', p_mode,
          'count', p_count,
          'timer_seconds', p_timer_seconds,
          'card_ids', (select coalesce(jsonb_agg(c ->> 'id'), '[]'::jsonb) from jsonb_array_elements(v_snapshot -> 'cards') c)
        )
      )
      returning * into v_row;
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise exception 'Could not generate a challenge code. Please try again.' using errcode = 'P0001';
      end if;
    end;
  end loop;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Read a challenge by code. Strips the answer key until the caller has
-- finished their own attempt; returns state for revoked / not-yet-ready.
-- ---------------------------------------------------------------------
create or replace function public.crudd_get_challenge(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ch public.challenges;
  v_creator_done boolean;
  v_attempt public.challenge_attempts;
  v_cards jsonb;
  v_card jsonb;
  v_is_creator boolean;
  v_leaderboard jsonb;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to open a challenge.' using errcode = '42501';
  end if;

  select * into v_ch from public.challenges where code = p_code;
  if not found then
    return jsonb_build_object('state', 'not_found');
  end if;

  v_is_creator := v_ch.creator_id = auth.uid();

  if v_ch.revoked then
    return jsonb_build_object('state', 'revoked', 'is_creator', v_is_creator);
  end if;

  select exists (
    select 1 from public.challenge_attempts a where a.challenge_id = v_ch.id and a.user_id = v_ch.creator_id
  ) into v_creator_done;

  select * into v_attempt from public.challenge_attempts a
   where a.challenge_id = v_ch.id and a.user_id = auth.uid();

  if not v_is_creator and not v_creator_done then
    return jsonb_build_object('state', 'not_ready', 'title', v_ch.snapshot ->> 'title', 'is_creator', false);
  end if;

  -- Public view of cards: never include the expected reply before the run.
  select coalesce(jsonb_agg(
    case
      when v_attempt.id is not null then c
      when (v_ch.settings ->> 'mode') = 'reverse' then
        jsonb_build_object(
          'id', c ->> 'id', 'type', c ->> 'type',
          'prompt', c ->> 'answer',
          'question', c ->> 'question', 'answer', null,
          'alternatives', '[]'::jsonb,
          'source', c ->> 'source', 'topic', c ->> 'topic',
          'reversible', c -> 'reversible',
          'image_id', c -> 'image_id', 'image_path', c -> 'image_path'
        )
      else
        jsonb_build_object(
          'id', c ->> 'id', 'type', c ->> 'type',
          'prompt', c ->> 'question',
          'question', c ->> 'question', 'answer', null,
          'alternatives', '[]'::jsonb,
          'source', c ->> 'source', 'topic', c ->> 'topic',
          'reversible', c -> 'reversible',
          'image_id', c -> 'image_id', 'image_path', c -> 'image_path'
        )
    end
    order by ord
  ), '[]'::jsonb)
    into v_cards
    from jsonb_array_elements(v_ch.snapshot -> 'cards') with ordinality as t(c, ord);

  select coalesce(jsonb_agg(row_to_json(lb) order by lb.rank), '[]'::jsonb)
    into v_leaderboard
    from (
      select
        row_number() over (order by a.score desc, a.duration_ms asc, a.created_at asc) as rank,
        a.user_id,
        p.name,
        a.score,
        a.total,
        a.duration_ms,
        (a.user_id = auth.uid()) as is_me,
        (a.user_id = v_ch.creator_id) as is_creator,
        a.created_at as attempted_at
      from public.challenge_attempts a
      join public.profiles p on p.id = a.user_id
      where a.challenge_id = v_ch.id and not p.disabled
    ) lb;

  return jsonb_build_object(
    'state', 'ready',
    'id', v_ch.id,
    'code', v_ch.code,
    'title', v_ch.snapshot ->> 'title',
    'course', v_ch.snapshot ->> 'course',
    'settings', v_ch.settings,
    'is_creator', v_is_creator,
    'creator_done', v_creator_done,
    'revoked', false,
    'created_at', v_ch.created_at,
    'cards', v_cards,
    'my_attempt', case when v_attempt.id is not null then jsonb_build_object(
      'id', v_attempt.id,
      'answers', v_attempt.answers,
      'results', v_attempt.results,
      'score', v_attempt.score,
      'total', v_attempt.total,
      'duration_ms', v_attempt.duration_ms,
      'created_at', v_attempt.created_at
    ) else null end,
    'leaderboard', v_leaderboard
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Submit the caller's (first and only) challenge attempt.
-- Grading is authoritative here; there is no override.
-- ---------------------------------------------------------------------
create or replace function public.crudd_submit_challenge_attempt(
  p_code text,
  p_attempt_id uuid,
  p_answers jsonb,
  p_item_ms jsonb,
  p_duration_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ch public.challenges;
  v_existing public.challenge_attempts;
  v_creator_done boolean;
  v_card jsonb;
  v_mode public.pack_mode;
  v_timer integer;
  v_ref text;
  v_typed text;
  v_item_ms numeric;
  v_timed_out boolean;
  v_correct boolean;
  v_results jsonb := '[]'::jsonb;
  v_clean_answers jsonb := '{}'::jsonb;
  v_score integer := 0;
  v_total integer := 0;
  v_duration integer;
  v_row public.challenge_attempts;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to attempt a challenge.' using errcode = '42501';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Answers must be a JSON object.' using errcode = '22023';
  end if;
  if p_duration_ms is null or p_duration_ms < 0 or p_duration_ms > 86400000 then
    raise exception 'Invalid duration.' using errcode = '22023';
  end if;

  select * into v_ch from public.challenges where code = p_code for update;
  if not found then
    raise exception 'Challenge not found.' using errcode = 'P0002';
  end if;
  if v_ch.revoked then
    raise exception 'This challenge link has been revoked.' using errcode = '22023';
  end if;

  -- Idempotent retry of the same attempt id returns the stored attempt.
  select * into v_existing from public.challenge_attempts where id = p_attempt_id;
  if found then
    if v_existing.user_id <> auth.uid() or v_existing.challenge_id <> v_ch.id then
      raise exception 'Attempt id conflict.' using errcode = '23505';
    end if;
    return jsonb_build_object('attempt', to_jsonb(v_existing), 'idempotent', true);
  end if;

  -- First attempt only counts.
  if exists (select 1 from public.challenge_attempts where challenge_id = v_ch.id and user_id = auth.uid()) then
    raise exception 'You have already attempted this challenge. Only your first attempt counts.' using errcode = '23505';
  end if;

  -- The challenger (creator) completes a run first.
  select exists (
    select 1 from public.challenge_attempts where challenge_id = v_ch.id and user_id = v_ch.creator_id
  ) into v_creator_done;
  if not v_creator_done and v_ch.creator_id <> auth.uid() then
    raise exception 'The challenger has not finished their run yet.' using errcode = '22023';
  end if;

  v_mode := (v_ch.settings ->> 'mode')::public.pack_mode;
  v_timer := nullif(v_ch.settings ->> 'timer_seconds', '')::integer;

  for v_card in select value from jsonb_array_elements(v_ch.snapshot -> 'cards') loop
    v_ref := v_card ->> 'id';
    v_total := v_total + 1;
    v_typed := coalesce(p_answers ->> v_ref, '');
    v_typed := left(v_typed, 2000);
    v_clean_answers := v_clean_answers || jsonb_build_object(v_ref, v_typed);

    v_item_ms := null;
    if p_item_ms is not null and jsonb_typeof(p_item_ms) = 'object' and (p_item_ms ->> v_ref) ~ '^\d+(\.\d+)?$' then
      v_item_ms := (p_item_ms ->> v_ref)::numeric;
    end if;
    v_timed_out := v_timer is not null and v_item_ms is not null and v_item_ms >= v_timer * 1000;

    if v_timed_out or btrim(v_typed) = '' then
      v_correct := false;
    elsif v_mode = 'reverse' then
      v_correct := public.crudd_grade(v_typed, v_card ->> 'question', array[]::text[]);
    else
      v_correct := public.crudd_grade(
        v_typed,
        v_card ->> 'answer',
        array(select jsonb_array_elements_text(coalesce(v_card -> 'alternatives', '[]'::jsonb)))
      );
    end if;

    if v_correct then v_score := v_score + 1; end if;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'card_ref', v_ref,
      'strict_correct', v_correct,
      'timed_out', v_timed_out,
      'typed', v_typed
    ));
  end loop;

  v_duration := least(p_duration_ms, 86400000);

  begin
    insert into public.challenge_attempts (id, challenge_id, user_id, answers, results, score, total, duration_ms)
    values (p_attempt_id, v_ch.id, auth.uid(), v_clean_answers, v_results, v_score, v_total, v_duration)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'You have already attempted this challenge. Only your first attempt counts.' using errcode = '23505';
  end;

  return jsonb_build_object('attempt', to_jsonb(v_row), 'idempotent', false);
end;
$$;

-- Creator revokes a challenge link (by code). Only the creator may revoke.
create or replace function public.crudd_revoke_challenge(p_code text)
returns public.challenges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.challenges;
begin
  if not public.crudd_is_student() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  update public.challenges
     set revoked = true, revoked_at = coalesce(revoked_at, now())
   where code = p_code and creator_id = auth.uid()
  returning * into v_row;
  if not found then
    raise exception 'Challenge not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- Leaderboard for a challenge the caller can see (signed-in only).
create or replace function public.crudd_challenge_leaderboard(p_code text)
returns table (
  rank bigint,
  user_id uuid,
  name text,
  score integer,
  total integer,
  duration_ms integer,
  is_me boolean,
  is_creator boolean,
  attempted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ch public.challenges;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to view the challenge leaderboard.' using errcode = '42501';
  end if;
  select * into v_ch from public.challenges where code = p_code;
  if not found or v_ch.revoked then
    return;
  end if;
  return query
    select
      row_number() over (order by a.score desc, a.duration_ms asc, a.created_at asc),
      a.user_id, p.name, a.score, a.total, a.duration_ms,
      a.user_id = auth.uid(), a.user_id = v_ch.creator_id, a.created_at
    from public.challenge_attempts a
    join public.profiles p on p.id = a.user_id
    where a.challenge_id = v_ch.id and not p.disabled;
end;
$$;

revoke all on function public.crudd_challenge_snapshot(text, uuid, public.pack_mode, integer, text[]) from public, anon, authenticated;
revoke all on function public.crudd_create_challenge(text, uuid, public.pack_mode, integer, integer, text[]) from public, anon;
revoke all on function public.crudd_get_challenge(text) from public, anon;
revoke all on function public.crudd_submit_challenge_attempt(text, uuid, jsonb, jsonb, integer) from public, anon;
revoke all on function public.crudd_revoke_challenge(text) from public, anon;
revoke all on function public.crudd_challenge_leaderboard(text) from public, anon;

grant execute on function public.crudd_create_challenge(text, uuid, public.pack_mode, integer, integer, text[]) to authenticated;
grant execute on function public.crudd_get_challenge(text) to authenticated;
grant execute on function public.crudd_submit_challenge_attempt(text, uuid, jsonb, jsonb, integer) to authenticated;
grant execute on function public.crudd_revoke_challenge(text) to authenticated;
grant execute on function public.crudd_challenge_leaderboard(text) to authenticated;
