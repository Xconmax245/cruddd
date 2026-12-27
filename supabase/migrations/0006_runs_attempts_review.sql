-- =====================================================================
-- 0006 study runs, attempts, review state
-- BUILD_DIRECTIVE §5 (study runs, grading, overrides), §6 (spaced review),
-- §8 (data model), §10 (offline sync: idempotent, newest edit wins,
-- never discard attempts).
-- =====================================================================

create table public.runs (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- 'pack:<uuid>', 'lib:<uuid>', 'challenge:<code>' or 'sample' (sample is device-only).
  pack_ref text not null check (char_length(pack_ref) between 1 and 120),
  mode public.pack_mode not null default 'normal',
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  started_at timestamptz not null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  constraint runs_finished_after_start check (finished_at is null or finished_at >= started_at - interval '1 second')
);

create index runs_user_started_idx on public.runs (user_id, started_at desc);
create index runs_user_pack_idx on public.runs (user_id, pack_ref);
create index runs_user_unfinished_idx on public.runs (user_id) where finished_at is null;

create table public.attempts (
  id uuid primary key,
  run_id uuid not null references public.runs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_ref text not null check (char_length(card_ref) between 1 and 200),
  typed text not null default '' check (char_length(typed) <= 2000),
  strict_correct boolean not null default false,
  overridden boolean not null default false check (not (overridden and strict_correct)),
  confidence public.confidence_level,
  duration_ms integer not null check (duration_ms >= 0 and duration_ms <= 86400000),
  answered_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index attempts_run_idx on public.attempts (run_id);
create index attempts_user_answered_idx on public.attempts (user_id, answered_at desc);
create index attempts_user_card_idx on public.attempts (user_id, card_ref, answered_at desc);

-- Note: the same card may legitimately be attempted twice in one run (a miss
-- is "also eligible in the next run"; retry-misses runs repeat cards). Each
-- attempt has its own client-generated id, so idempotency is by primary key.

-- ---------------------------------------------------------------------
-- Review state: one row per (user, card_ref). card_ref is stable for both
-- private cards ("pack:<pack_id>:<card_id>" or "<card_id>" — see below)
-- and library cards ("<library_pack_id>:<card_id>" from the snapshot).
-- The schema stores the opaque stable string.
-- ---------------------------------------------------------------------
create table public.review_state (
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_ref text not null check (char_length(card_ref) between 1 and 200),
  stage smallint not null default 0 check (stage between 0 and 3),
  due_on date not null,
  in_mistake_deck boolean not null default false,
  correct_days date[] not null default '{}'
    check (array_position(correct_days, null) is null),
  last_correct_at timestamptz,
  last_miss_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_ref)
);

create index review_state_due_idx on public.review_state (user_id, due_on);
create index review_state_mistakes_idx on public.review_state (user_id) where in_mistake_deck;

create trigger review_state_set_updated_at before update on public.review_state
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Stable card reference helpers.
--  * Private card: "pack:<run.pack_ref pack uuid>:<card_id>" is overkill;
--    a private card's uuid is globally unique, so card_ref = card id.
--  * Library card: card_ref = "<library_pack_id>:<card_id>" (snapshot id).
--  * Challenge cards are never scheduled (answers hidden; no override).
-- These functions normalise both shapes for joins back to content.
-- ---------------------------------------------------------------------
create or replace function public.crudd_card_ref_pack(p_card_ref text)
returns uuid
language sql
immutable
parallel safe
as $$
  select case
    when p_card_ref ~ '^[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$' then split_part(p_card_ref, ':', 1)::uuid
    else null
  end;
$$;

create or replace function public.crudd_card_ref_card(p_card_ref text)
returns uuid
language sql
immutable
parallel safe
as $$
  select case
    when p_card_ref ~ '^[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$' then split_part(p_card_ref, ':', 2)::uuid
    when p_card_ref ~ '^[0-9a-fA-F-]{36}$' then p_card_ref::uuid
    else null
  end;
$$;

-- ---------------------------------------------------------------------
-- RLS: owners only for private data. Runs and attempts are private to the
-- signed-in user. Disabled accounts and pending-password-change accounts
-- have no access.
-- ---------------------------------------------------------------------
alter table public.runs enable row level security;
alter table public.runs force row level security;
alter table public.attempts enable row level security;
alter table public.attempts force row level security;
alter table public.review_state enable row level security;
alter table public.review_state force row level security;

create policy runs_select_own on public.runs
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy runs_insert_own on public.runs
  for insert to authenticated
  with check (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy runs_update_own on public.runs
  for update to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password())
  with check (user_id = auth.uid());

create policy runs_delete_own on public.runs
  for delete to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy attempts_select_own on public.attempts
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy attempts_insert_own on public.attempts
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.runs r where r.id = run_id and r.user_id = auth.uid())
    and public.crudd_is_active()
    and not public.crudd_must_change_password()
  );

create policy review_state_select_own on public.review_state
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy review_state_insert_own on public.review_state
  for insert to authenticated
  with check (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy review_state_update_own on public.review_state
  for update to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password())
  with check (user_id = auth.uid());

create policy review_state_delete_own on public.review_state
  for delete to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

grant select, insert, update, delete on public.runs to authenticated;
grant select, insert on public.attempts to authenticated;
grant delete on public.attempts to authenticated;
grant select, insert, update, delete on public.review_state to authenticated;
revoke all on public.runs, public.attempts, public.review_state from anon;
