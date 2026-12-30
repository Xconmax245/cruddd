-- =====================================================================
-- 0015 instant library publishing (owner request, 2026-12-30)
--
-- Publishing a pack to the department library no longer waits for a
-- reviewer: crudd_submit_pack freezes the snapshot and immediately creates
-- the live library version (and submission row) as approved by the author.
-- Anyone with an active student/reviewer/admin account can publish their
-- own pack; legacy pending submissions are auto-published during migration.
--
-- The review area in the admin console is now for complaints (reports) and
-- ratings/feedback only. crudd_review_submission remains for compatibility
-- but no longer blocks self-approval.
-- =====================================================================

create or replace function public.crudd_publish_submission(p_submission_id uuid, p_actor uuid)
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
  v_actor uuid;
  v_row public.submissions;
begin
  select * into v_sub from public.submissions where id = p_submission_id for update;
  if not found then
    raise exception 'Submission not found.' using errcode = 'P0002';
  end if;
  if v_sub.status = 'approved' then
    return v_sub;
  end if;
  if v_sub.status <> 'pending' then
    raise exception 'This submission can no longer be published.' using errcode = '23514';
  end if;
  v_actor := coalesce(p_actor, v_sub.submitted_by);

  -- Find or create the library pack for this source pack.
  select id into v_lib_id from public.library_packs where source_pack_id = v_sub.pack_id for update;
  if v_lib_id is null then
    insert into public.library_packs (source_pack_id)
    values (v_sub.pack_id)
    returning id into v_lib_id;
  end if;

  -- Version id is derived from (library pack, content hash) so republishing
  -- identical content reuses the earlier version and its stable card refs.
  v_hash := public.crudd_snapshot_hash(v_sub.snapshot);
  v_version_id := md5(v_lib_id::text || ':' || v_hash)::uuid;

  if not exists (select 1 from public.library_versions where id = v_version_id) then
    insert into public.library_versions (id, library_pack_id, submission_id, snapshot, approved_by)
    values (v_version_id, v_lib_id, v_sub.id, v_sub.snapshot, v_actor);
  end if;

  update public.library_packs
     set current_version_id = v_version_id, hidden = false
   where id = v_lib_id;

  update public.submissions
     set status = 'approved', reason = '', reviewed_by = v_actor, reviewed_at = now()
   where id = p_submission_id
  returning * into v_row;
  return v_row;
end;
$$;

-- Publish immediately: freeze the snapshot, create the submission as pending
-- in the same transaction, then promote it to live in one step.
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
    raise exception 'Sign in with an active student account to publish.' using errcode = '42501';
  end if;

  select * into v_pack from public.packs
   where id = p_pack_id and owner_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception 'Pack not found.' using errcode = 'P0002';
  end if;

  v_snapshot := public.crudd_library_snapshot(p_pack_id);
  v_card_count := jsonb_array_length(v_snapshot -> 'cards');
  if v_card_count = 0 then
    raise exception 'Add at least one text card before publishing.' using errcode = '22023';
  end if;
  if v_card_count > 500 then
    raise exception 'A published pack can hold at most 500 cards.' using errcode = '22023';
  end if;

  v_hash := public.crudd_snapshot_hash(v_snapshot);

  -- Idempotent retry: same pack, same frozen content already approved/pending.
  select * into v_existing
    from public.submissions
   where pack_id = p_pack_id and content_hash = v_hash and status in ('pending', 'approved')
   order by created_at desc
   limit 1;
  if found then
    if v_existing.status = 'pending' then
      return public.crudd_publish_submission(v_existing.id, auth.uid());
    end if;
    return v_existing;
  end if;

  -- Any older legacy pending submission for different content is superseded.
  update public.submissions
     set status = 'withdrawn', reviewed_at = now()
   where pack_id = p_pack_id and status = 'pending';

  insert into public.submissions (pack_id, submitted_by, snapshot, content_hash, status, note)
  values (p_pack_id, auth.uid(), v_snapshot, v_hash, 'pending', left(btrim(coalesce(p_note, '')), 500))
  returning * into v_row;

  return public.crudd_publish_submission(v_row.id, auth.uid());
end;
$$;

-- Compatibility review RPC: publishing is immediate now, and reviewers/admins
-- may publish their own submissions without the old self-approval block.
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

  if p_decision = 'approved' then
    return public.crudd_publish_submission(p_submission_id, auth.uid());
  end if;

  if char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Give a reason when rejecting a submission.' using errcode = '22023';
  end if;
  update public.submissions
     set status = 'rejected', reason = left(btrim(p_reason), 500),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_submission_id
  returning * into v_row;
  return v_row;
end;
$$;

-- Internal helper: only callable from the SECURITY DEFINER RPCs above.
revoke all on function public.crudd_publish_submission(uuid, uuid) from public, anon, authenticated;

-- Auto-publish every legacy pending submission so nothing is stuck waiting.
do $$
declare
  r record;
begin
  for r in select id, submitted_by from public.submissions where status = 'pending' order by created_at loop
    perform public.crudd_publish_submission(r.id, r.submitted_by);
  end loop;
end $$;
