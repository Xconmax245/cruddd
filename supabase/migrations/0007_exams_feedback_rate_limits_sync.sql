-- =====================================================================
-- 0007 exams, feedback, rate limits, sync receipts, create-sample RPC
-- BUILD_DIRECTIVE §3 (rate limits, feedback), §6 (exam countdown),
-- §8 (data model), §10 (offline sync: repeated sync creates no duplicates)
-- =====================================================================

-- ---------------------------------------------------------------------
-- exams: user sets name, date and packs. Remaining/target are computed
-- from attempts + review_state at read time (recalculate daily).
-- ---------------------------------------------------------------------
create table public.exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  date date not null,
  pack_refs text[] not null check (cardinality(pack_refs) between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint exams_pack_refs_valid check (
    array_position(pack_refs, null) is null
    and array_to_string(pack_refs, ',') ~ '^(pack|lib|sample|challenge):[A-Za-z0-9:_-]+(,(pack|lib|sample|challenge):[A-Za-z0-9:_-]+)*$'
  )
);

create index exams_user_date_idx on public.exams (user_id, date);
create unique index exams_user_name_active_idx on public.exams (user_id, lower(name)) where archived_at is null;

create trigger exams_set_updated_at before update on public.exams
  for each row execute function public.set_updated_at();

alter table public.exams enable row level security;
alter table public.exams force row level security;

create policy exams_select_own on public.exams
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy exams_insert_own on public.exams
  for insert to authenticated
  with check (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy exams_update_own on public.exams
  for update to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password())
  with check (user_id = auth.uid());

create policy exams_delete_own on public.exams
  for delete to authenticated
  using (user_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

grant select, insert, update, delete on public.exams to authenticated;
revoke all on public.exams from anon;

-- Exam plan RPC: computes remaining/daily target for an exam on the server
-- so all clients agree and it recalculates daily.
--   remaining = cards in the selected packs not yet answered correctly
--               since the exam was created, plus cards due (union).
--   daily target = ceil(remaining / days left), minimum 1; archived after date.
create or replace function public.crudd_exam_plan(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
  v_today date := public.lagos_date(now());
  v_days_left integer;
  v_archived boolean;
  v_remaining integer;
  v_due integer;
  v_unseen integer;
  v_total integer;
  v_daily integer;
  v_completed_today integer;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  select * into v_exam from public.exams where id = p_exam_id and user_id = auth.uid();
  if not found then
    raise exception 'Exam not found.' using errcode = 'P0002';
  end if;

  v_days_left := greatest(0, v_exam.date - v_today);
  v_archived := v_exam.archived_at is not null or v_exam.date < v_today;

  -- Cards in scope: private cards owned by the user in selected packs, or
  -- library cards in selected library packs (current approved version).
  with scope as (
    select c.id::text as card_ref
      from public.cards c
      join public.packs pk on pk.id = c.pack_id
     where pk.owner_id = auth.uid()
       and pk.deleted_at is null
       and c.deleted_at is null
       and ('pack:' || pk.id::text) = any (v_exam.pack_refs)
    union all
    -- Library card_ref is the frozen snapshot card id ("<source_pack>:<card>"),
    -- stable across library versions of the same source pack.
    select distinct (card ->> 'id') as card_ref
      from public.library_packs lp
      join public.library_versions lv on lv.id = lp.current_version_id
      cross join lateral jsonb_array_elements(lv.snapshot -> 'cards') as card
     where ('lib:' || lp.id::text) = any (v_exam.pack_refs)
       and not lp.hidden
  ),
  correct_since as (
    select distinct a.card_ref
      from public.attempts a
     where a.user_id = auth.uid()
       and a.card_ref in (select card_ref from scope)
       and (a.strict_correct or a.overridden)
       and a.answered_at >= v_exam.created_at
  ),
  due as (
    select rs.card_ref
      from public.review_state rs
     where rs.user_id = auth.uid()
       and rs.card_ref in (select card_ref from scope)
       and rs.due_on <= v_today
  )
  select
    (select count(*) from scope),
    (select count(*) from scope where card_ref not in (select card_ref from correct_since)),
    (select count(*) from due),
    (select count(distinct card_ref) from (
       select card_ref from scope where card_ref not in (select card_ref from correct_since)
       union
       select card_ref from due
     ) r),
    -- Today's progress: distinct in-scope cards answered correctly today
    -- (strict or overridden), measured on Lagos day boundaries.
    (select count(distinct a.card_ref) from public.attempts a
      where a.user_id = auth.uid()
        and a.answered_at >= public.lagos_day_start(v_today)
        and (a.strict_correct or a.overridden)
        and a.card_ref in (select card_ref from scope))
    into v_total, v_unseen, v_due, v_remaining, v_completed_today;

  if v_archived or v_days_left = 0 then
    v_daily := 0;
  else
    v_daily := greatest(1, ceil(v_remaining::numeric / v_days_left)::integer);
  end if;

  return jsonb_build_object(
    'exam_id', v_exam.id,
    'name', v_exam.name,
    'date', v_exam.date,
    'today', v_today,
    'days_left', v_days_left,
    'archived', v_archived,
    'total_cards', v_total,
    'remaining', v_remaining,
    'due_count', v_due,
    'unseen_since_created', v_unseen,
    'daily_target', v_daily,
    'warn_high_daily', v_daily > 100,
    'completed_today', v_completed_today,
    'remaining_today', greatest(0, v_daily - v_completed_today)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- feedback: simple one-way messages from signed-in users.
-- ---------------------------------------------------------------------
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 5 and 2000),
  status text not null default 'new' check (status in ('new', 'read', 'closed')),
  created_at timestamptz not null default now()
);

create index feedback_user_idx on public.feedback (user_id, created_at desc);
create index feedback_created_idx on public.feedback (created_at desc);

alter table public.feedback enable row level security;
alter table public.feedback force row level security;

create policy feedback_insert_own on public.feedback
  for insert to authenticated
  with check (user_id = auth.uid() and public.crudd_is_student() and not public.crudd_must_change_password());

create policy feedback_select_own on public.feedback
  for select to authenticated
  using (user_id = auth.uid() and public.crudd_is_active());

create policy feedback_select_admin on public.feedback
  for select to authenticated
  using (public.crudd_is_admin() and not public.crudd_must_change_password());

create policy feedback_update_admin on public.feedback
  for update to authenticated
  using (public.crudd_is_admin() and not public.crudd_must_change_password())
  with check (public.crudd_is_admin());

grant select, insert on public.feedback to authenticated;
grant update (status) on public.feedback to authenticated;
revoke all on public.feedback from anon;

-- ---------------------------------------------------------------------
-- Rate limiter table + atomic RPC (service role only). Sliding window
-- implemented by counting hits newer than window start, then inserting.
-- ---------------------------------------------------------------------
create table public.rate_limits (
  id bigserial primary key,
  bucket text not null,
  key text not null,
  created_at timestamptz not null default now()
);

create index rate_limits_lookup_idx on public.rate_limits (key, created_at desc);
create index rate_limits_created_idx on public.rate_limits (created_at);

alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.crudd_rate_limit_hit(
  p_bucket text,
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_limit < 1 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit rule.' using errcode = '22023';
  end if;

  -- Serialise per key.
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));

  select count(*) into v_count
    from public.rate_limits
   where key = p_key
     and created_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return false;
  end if;

  insert into public.rate_limits (bucket, key) values (p_bucket, p_key);
  return true;
end;
$$;

revoke all on function public.crudd_rate_limit_hit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.crudd_rate_limit_hit(text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------
-- Sync receipts: the server records completed sync batch ids so retrying
-- the same batch returns the earlier result instead of re-applying it.
-- ---------------------------------------------------------------------
create table public.sync_receipts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  sync_id uuid not null,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, sync_id)
);

alter table public.sync_receipts enable row level security;
alter table public.sync_receipts force row level security;
revoke all on public.sync_receipts from anon, authenticated;

-- ---------------------------------------------------------------------
-- Sample pack creation: copies the owner-supplied sample (from the
-- server-side seed, never mock data) into a signed-in user's private packs.
-- Idempotent per user: if a pack with the sample key already exists it is
-- returned instead of duplicated.
-- ---------------------------------------------------------------------
create table public.sample_contents (
  key text primary key,
  title text not null,
  course text not null default '',
  description text not null default '',
  cards jsonb not null check (jsonb_typeof(cards) = 'array'),
  created_at timestamptz not null default now()
);

alter table public.sample_contents enable row level security;
alter table public.sample_contents force row level security;
revoke all on public.sample_contents from anon, authenticated;

create or replace function public.crudd_create_sample_pack(p_key text default 'sample')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sample public.sample_contents;
  v_pack_id uuid;
  v_card jsonb;
  v_pos integer := 0;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to save the sample pack.' using errcode = '42501';
  end if;
  select * into v_sample from public.sample_contents where key = p_key;
  if not found then
    raise exception 'Sample pack is not available.' using errcode = 'P0002';
  end if;

  select id into v_pack_id from public.packs
   where owner_id = auth.uid() and deleted_at is null
     and description = v_sample.description and title = v_sample.title and course = v_sample.course
   limit 1;
  if v_pack_id is not null then
    return v_pack_id;
  end if;

  insert into public.packs (owner_id, title, course, description)
  values (auth.uid(), v_sample.title, v_sample.course, v_sample.description)
  returning id into v_pack_id;

  for v_card in select value from jsonb_array_elements(v_sample.cards) loop
    v_pos := v_pos + 1;
    insert into public.cards (pack_id, type, question, answer, alternatives, source, topic, reversible, position)
    values (
      v_pack_id, 'text',
      v_card ->> 'question', v_card ->> 'answer',
      coalesce(array(select jsonb_array_elements_text(coalesce(v_card -> 'alternatives', '[]'::jsonb))), '{}'),
      coalesce(v_card ->> 'source', ''), coalesce(v_card ->> 'topic', ''),
      coalesce((v_card ->> 'reversible')::boolean, false), v_pos
    );
  end loop;
  return v_pack_id;
end;
$$;

revoke all on function public.crudd_create_sample_pack(text) from public, anon;
grant execute on function public.crudd_create_sample_pack(text) to authenticated;
revoke all on function public.crudd_exam_plan(uuid) from public, anon;
grant execute on function public.crudd_exam_plan(uuid) to authenticated;
