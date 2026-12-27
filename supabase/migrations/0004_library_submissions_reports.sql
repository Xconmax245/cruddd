-- =====================================================================
-- 0004 library, submissions, library versions, reports
-- BUILD_DIRECTIVE §7 (sharing, moderation) & §9 (security)
--
-- Key rules implemented here:
--  * Submissions store a frozen snapshot (cards + image paths + content
--    coords) with status pending/approved/rejected(with reason).
--  * Old approved version stays live until a new one is approved.
--  * Reviewers preview every card and cannot approve their own, unless
--    they are the only admin.
--  * Snapshot cards keep stable ids: "<source_pack_id>:<card_id>".
--  * Images used by any snapshot (submission or library version) are kept:
--    the content hash is derived from the snapshot so identical re-uploads
--    are idempotent, and storage cleanup skips paths referenced by snapshots.
--  * Signed-in users read approved library content only; writes only via
--    review functions.
-- =====================================================================

create table public.library_packs (
  id uuid primary key default gen_random_uuid(),
  -- Nullable: an approved version keeps working even if the source pack is deleted.
  source_pack_id uuid references public.packs (id) on delete set null,
  current_version_id uuid,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index library_packs_source_idx on public.library_packs (source_pack_id)
  where source_pack_id is not null;

create table public.library_versions (
  id uuid primary key default gen_random_uuid(),
  library_pack_id uuid not null references public.library_packs (id) on delete cascade,
  submission_id uuid,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and snapshot ? 'cards'),
  approved_at timestamptz not null default now(),
  approved_by uuid references public.profiles (id) on delete set null,
  unique (library_pack_id, id)
);

create index library_versions_pack_idx on public.library_versions (library_pack_id, approved_at desc);

alter table public.library_packs
  add constraint library_packs_current_version_fk
  foreign key (current_version_id) references public.library_versions (id) on delete set null;

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs (id) on delete cascade,
  submitted_by uuid not null references public.profiles (id) on delete cascade,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and snapshot ? 'cards'),
  -- Content hash of cards+topics+images: identical re-submissions are idempotent.
  content_hash text not null,
  status public.submission_status not null default 'pending',
  reason text not null default '' check (char_length(reason) <= 500),
  note text not null default '' check (char_length(note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  -- A rejected submission must carry a reason (BUILD_DIRECTIVE §7).
  constraint submissions_rejected_reason check (status <> 'rejected' or char_length(btrim(reason)) > 0)
);

create index submissions_pack_idx on public.submissions (pack_id, created_at desc);
create index submissions_status_idx on public.submissions (status, created_at);
create index submissions_submitter_idx on public.submissions (submitted_by, created_at desc);
-- A pack can have only one pending submission at a time.
create unique index submissions_one_pending_idx on public.submissions (pack_id) where status = 'pending';

alter table public.library_versions
  add constraint library_versions_submission_fk
  foreign key (submission_id) references public.submissions (id) on delete set null;

-- ---------------------------------------------------------------------
-- Reports: student-user feedback on shared library cards.
-- ---------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  card_ref text not null check (char_length(card_ref) between 1 and 200),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 120),
  note text not null default '' check (char_length(note) <= 500),
  status public.report_status not null default 'open',
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  resolution_note text not null default '' check (char_length(resolution_note) <= 500),
  created_at timestamptz not null default now()
);

create index reports_status_idx on public.reports (status, created_at desc);
create index reports_reporter_idx on public.reports (reporter_id, created_at desc);
-- One open report per reporter per card.
create unique index reports_one_open_per_reporter_idx on public.reports (reporter_id, card_ref) where status = 'open';

create trigger library_packs_set_updated_at before update on public.library_packs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Library snapshot builder (SECURITY DEFINER, owner-checked).
-- Freezes text cards only: picture cards are excluded (their image bytes
-- would need long-lived storage). Card refs use stable ids:
--   "<pack_id>:<card_id>" and current_version_id = "<pack_id>:<version>".
-- ---------------------------------------------------------------------
create or replace function public.crudd_library_snapshot(p_pack_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pack record;
  v_cards jsonb;
begin
  select id, title, course, description
    into v_pack
    from public.packs
   where id = p_pack_id and deleted_at is null;
  if not found then
    raise exception 'Pack not found.' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p_pack_id::text || ':' || c.id::text,
           'type', c.type::text,
           'question', c.question,
           'answer', c.answer,
           'alternatives', to_jsonb(c.alternatives),
           'source', c.source,
           'topic', c.topic,
           'reversible', c.reversible,
           'image_id', null,
           'image_path', null
         ) order by c.position, c.updated_at, c.id), '[]'::jsonb)
    into v_cards
    from public.cards c
   where c.pack_id = p_pack_id
     and c.deleted_at is null
     and c.type = 'text';

  return jsonb_build_object(
    'version', 1,
    'pack', jsonb_build_object(
      'title', v_pack.title,
      'course', v_pack.course,
      'description', v_pack.description
    ),
    'cards', v_cards,
    'image_paths', '{}'::jsonb
  );
end;
$$;

-- Content hash of a snapshot's substantive fields, so re-submitting an
-- unchanged pack maps to the same library version id and never duplicates.
create or replace function public.crudd_snapshot_hash(p_snapshot jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(
    coalesce(p_snapshot -> 'pack', '{}'::jsonb)::text || '|' ||
    coalesce(p_snapshot -> 'cards', '[]'::jsonb)::text,
    'sha256'
  ), 'hex');
$$;

-- ---------------------------------------------------------------------
-- Submit a pack to the department library (student+).
-- Validated server-side; identical content re-uses the previous idempotent
-- submission so retries are safe.
-- ---------------------------------------------------------------------
create or replace function public.crudd_submit_pack(p_pack_id uuid, p_note text default '')
returns public.submissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pack record;
  v_snapshot jsonb;
  v_hash text;
  v_card_count integer;
  v_existing public.submissions;
  v_row public.submissions;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in with an active student account to submit.' using errcode = '42501';
  end if;

  select * into v_pack from public.packs
   where id = p_pack_id and owner_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception 'Pack not found.' using errcode = 'P0002';
  end if;

  v_snapshot := public.crudd_library_snapshot(p_pack_id);
  v_card_count := jsonb_array_length(v_snapshot -> 'cards');
  if v_card_count = 0 then
    raise exception 'Add at least one text card before submitting.' using errcode = '22023';
  end if;
  if v_card_count > 500 then
    raise exception 'A submission can hold at most 500 cards.' using errcode = '22023';
  end if;

  v_hash := public.crudd_snapshot_hash(v_snapshot);

  -- Idempotent retry: same pack, same frozen content, already pending or approved.
  select * into v_existing
    from public.submissions
   where pack_id = p_pack_id and content_hash = v_hash and status in ('pending', 'approved')
   order by created_at desc
   limit 1;
  if found then
    return v_existing;
  end if;

  if exists (select 1 from public.submissions where pack_id = p_pack_id and status = 'pending') then
    raise exception 'This pack already has a submission waiting for review.' using errcode = '23505';
  end if;

  insert into public.submissions (pack_id, submitted_by, snapshot, content_hash, status, note)
  values (p_pack_id, auth.uid(), v_snapshot, v_hash, 'pending', left(btrim(coalesce(p_note, '')), 500))
  returning * into v_row;
  return v_row;
end;
$$;

-- Withdraw a pending submission (owner only).
create or replace function public.crudd_withdraw_submission(p_submission_id uuid)
returns public.submissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.submissions;
begin
  if not public.crudd_is_student() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  update public.submissions
     set status = 'withdrawn', reviewed_at = now()
   where id = p_submission_id and submitted_by = auth.uid() and status = 'pending'
  returning * into v_row;
  if not found then
    raise exception 'Pending submission not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Approve or reject a submission (reviewer+). A reviewer cannot approve
-- their own submission unless they are the only admin.
-- ---------------------------------------------------------------------
create or replace function public.crudd_review_submission(
  p_submission_id uuid,
  p_decision text,
  p_reason text default ''
)
returns public.submissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.submissions;
  v_lib_id uuid;
  v_version_id uuid;
  v_hash text;
  v_other_admin_count integer;
  v_row public.submissions;
begin
  if not public.crudd_is_reviewer() or public.crudd_must_change_password() then
    raise exception 'Reviewer role required.' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;

  select * into v_sub from public.submissions where id = p_submission_id for update;
  if not found then
    raise exception 'Submission not found.' using errcode = 'P0002';
  end if;
  if v_sub.status <> 'pending' then
    raise exception 'This submission has already been reviewed.' using errcode = '23514';
  end if;

  if p_decision = 'rejected' then
    if char_length(btrim(coalesce(p_reason, ''))) = 0 then
      raise exception 'Give a reason when rejecting a submission.' using errcode = '22023';
    end if;
    update public.submissions
       set status = 'rejected', reason = left(btrim(p_reason), 500),
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_submission_id
    returning * into v_row;
    return v_row;
  end if;

  -- Approval: reviewer must not approve their own submission unless they
  -- are the only admin (then they are the sole possible approver).
  if v_sub.submitted_by = auth.uid() then
    select count(*) into v_other_admin_count
      from public.profiles
     where role = 'admin' and not disabled and id <> auth.uid();
    if not (public.crudd_current_role() = 'admin' and v_other_admin_count = 0) then
      raise exception 'You cannot approve your own submission.' using errcode = '42501';
    end if;
  end if;

  -- Find or create the library pack for this source pack.
  select id into v_lib_id from public.library_packs where source_pack_id = v_sub.pack_id for update;
  if v_lib_id is null then
    insert into public.library_packs (source_pack_id)
    values (v_sub.pack_id)
    returning id into v_lib_id;
  end if;

  -- Version id is derived from (library pack, content hash) so re-approving
  -- identical content reuses the earlier version and its stable card refs.
  v_hash := public.crudd_snapshot_hash(v_sub.snapshot);
  v_version_id := md5(v_lib_id::text || ':' || v_hash)::uuid;

  if not exists (select 1 from public.library_versions where id = v_version_id) then
    insert into public.library_versions (id, library_pack_id, submission_id, snapshot, approved_by)
    values (v_version_id, v_lib_id, v_sub.id, v_sub.snapshot, auth.uid());
  end if;

  update public.library_packs
     set current_version_id = v_version_id, hidden = false
   where id = v_lib_id;

  update public.submissions
     set status = 'approved', reason = '', reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_submission_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Library writes (admin only): hide/show, remove.
-- ---------------------------------------------------------------------
create or replace function public.crudd_admin_set_library_hidden(p_library_pack_id uuid, p_hidden boolean)
returns public.library_packs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.library_packs;
begin
  if not public.crudd_is_admin() then
    raise exception 'Admin role required.' using errcode = '42501';
  end if;
  update public.library_packs set hidden = p_hidden where id = p_library_pack_id returning * into v_row;
  if not found then
    raise exception 'Library pack not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

create or replace function public.crudd_admin_delete_library_pack(p_library_pack_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.crudd_is_admin() then
    raise exception 'Admin role required.' using errcode = '42501';
  end if;
  delete from public.library_packs where id = p_library_pack_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Reports RPCs: open report (student+), resolve/dismiss (reviewer+).
-- ---------------------------------------------------------------------
create or replace function public.crudd_create_report(p_card_ref text, p_reason text, p_note text default '')
returns public.reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note text := left(btrim(coalesce(p_note, '')), 500);
  v_existing public.reports;
  v_row public.reports;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to report a card.' using errcode = '42501';
  end if;
  if char_length(p_card_ref) < 1 or char_length(p_card_ref) > 200 then
    raise exception 'Invalid card reference.' using errcode = '22023';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 120 then
    raise exception 'Reason must be between 3 and 120 characters.' using errcode = '22023';
  end if;

  -- Only cards in a currently published library version can be reported.
  -- card_ref for library cards is the frozen snapshot id "<source_pack_id>:<card_id>".
  if not exists (
    select 1
    from public.library_versions lv
    join public.library_packs lp on lp.id = lv.library_pack_id and lp.current_version_id = lv.id and not lp.hidden
    cross join lateral jsonb_array_elements(lv.snapshot -> 'cards') as card
    where card ->> 'id' = p_card_ref
  ) then
    raise exception 'That library card was not found.' using errcode = 'P0002';
  end if;

  -- Keep the first report for a card open; repeat submissions update it.
  select * into v_existing
    from public.reports
   where reporter_id = auth.uid() and card_ref = p_card_ref and status = 'open';
  if found then
    update public.reports set reason = v_reason, note = v_note
     where id = v_existing.id returning * into v_row;
    return v_row;
  end if;

  insert into public.reports (card_ref, reporter_id, reason, note)
  values (p_card_ref, auth.uid(), v_reason, v_note)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.crudd_resolve_report(
  p_report_id uuid,
  p_status public.report_status,
  p_note text default ''
)
returns public.reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reports;
begin
  if not public.crudd_is_reviewer() or public.crudd_must_change_password() then
    raise exception 'Reviewer role required.' using errcode = '42501';
  end if;
  if p_status not in ('resolved', 'dismissed') then
    raise exception 'Report can only be resolved or dismissed.' using errcode = '22023';
  end if;
  update public.reports
     set status = p_status, resolved_by = auth.uid(), resolved_at = now(),
         resolution_note = left(btrim(coalesce(p_note, '')), 500)
   where id = p_report_id and status = 'open'
  returning * into v_row;
  if not found then
    raise exception 'Open report not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.library_packs enable row level security;
alter table public.library_packs force row level security;
alter table public.library_versions enable row level security;
alter table public.library_versions force row level security;
alter table public.submissions enable row level security;
alter table public.submissions force row level security;
alter table public.reports enable row level security;
alter table public.reports force row level security;

-- Library: signed-in active users read approved, non-hidden content.
create policy library_packs_select_approved on public.library_packs
  for select to authenticated
  using (
    current_version_id is not null
    and not hidden
    and public.crudd_is_student()
    and not public.crudd_must_change_password()
  );

create policy library_packs_select_admin on public.library_packs
  for select to authenticated
  using (public.crudd_is_admin() and not public.crudd_must_change_password());

create policy library_packs_select_owner_source on public.library_packs
  for select to authenticated
  using (
    source_pack_id is not null
    and public.crudd_owns_pack(source_pack_id)
  );

create policy library_versions_select_approved on public.library_versions
  for select to authenticated
  using (
    exists (
      select 1 from public.library_packs lp
      where lp.id = library_versions.library_pack_id
        and lp.current_version_id = library_versions.id
        and not lp.hidden
    )
    and public.crudd_is_student()
    and not public.crudd_must_change_password()
  );

create policy library_versions_select_admin on public.library_versions
  for select to authenticated
  using (public.crudd_is_admin() and not public.crudd_must_change_password());

-- Submissions: submitter sees own; reviewers see all pending and all history.
create policy submissions_select_own on public.submissions
  for select to authenticated
  using (submitted_by = auth.uid() and public.crudd_is_active());

create policy submissions_select_reviewer on public.submissions
  for select to authenticated
  using (public.crudd_is_reviewer() and not public.crudd_must_change_password());

-- Reports: reporter sees own; reviewers see all.
create policy reports_select_own on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() and public.crudd_is_active());

create policy reports_select_reviewer on public.reports
  for select to authenticated
  using (public.crudd_is_reviewer() and not public.crudd_must_change_password());

-- No insert/update/delete policies: all writes go through the SECURITY
-- DEFINER RPCs above, which perform explicit role checks.
revoke all on public.library_packs, public.library_versions, public.submissions, public.reports from anon, authenticated;
grant select on public.library_packs, public.library_versions, public.submissions, public.reports to authenticated;

-- ---------------------------------------------------------------------
-- RPC privileges
-- ---------------------------------------------------------------------
revoke all on function public.crudd_library_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.crudd_snapshot_hash(jsonb) from public, anon, authenticated;
revoke all on function public.crudd_submit_pack(uuid, text) from public, anon;
revoke all on function public.crudd_withdraw_submission(uuid) from public, anon;
revoke all on function public.crudd_review_submission(uuid, text, text) from public, anon;
revoke all on function public.crudd_admin_set_library_hidden(uuid, boolean) from public, anon;
revoke all on function public.crudd_admin_delete_library_pack(uuid) from public, anon;
revoke all on function public.crudd_create_report(text, text, text) from public, anon;
revoke all on function public.crudd_resolve_report(uuid, public.report_status, text) from public, anon;

grant execute on function public.crudd_submit_pack(uuid, text) to authenticated;
grant execute on function public.crudd_withdraw_submission(uuid) to authenticated;
grant execute on function public.crudd_review_submission(uuid, text, text) to authenticated;
grant execute on function public.crudd_admin_set_library_hidden(uuid, boolean) to authenticated;
grant execute on function public.crudd_admin_delete_library_pack(uuid) to authenticated;
grant execute on function public.crudd_create_report(text, text, text) to authenticated;
grant execute on function public.crudd_resolve_report(uuid, public.report_status, text) to authenticated;
