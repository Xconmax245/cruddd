-- =====================================================================
-- 03_workflows.test.sql
-- End-to-end server workflows through the SECURITY DEFINER RPCs, run as the
-- real Postgres roles (SET LOCAL ROLE authenticated) with JWT claims:
--   submit -> review -> library visibility -> copy/study refs
--   reports -> resolve/dismiss
--   challenges: freeze order/timer, creator-first, answer hiding, server
--     grading, first attempt only, ranking, revoke, survives source delete
--   exam plan (Lagos dates, remaining/due/target)
--   rate limits, sync receipts, image retention
-- =====================================================================

-- ---------------------------------------------------------------------
-- Fixture users: Amina (author, student), Ruth (reviewer), Ada (admin),
-- Chidi (student/challenger), Tolu (student).
-- ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'amina@example.edu.ng', '{"name":"Amina Author"}'),
  ('a0000000-0000-4000-8000-000000000002', 'ruth@example.edu.ng',  '{"name":"Ruth Reviewer"}'),
  ('a0000000-0000-4000-8000-000000000003', 'ada@example.edu.ng',   '{"name":"Ada Admin"}'),
  ('a0000000-0000-4000-8000-000000000004', 'chidi@example.edu.ng', '{"name":"Chidi Challenger"}'),
  ('a0000000-0000-4000-8000-000000000005', 'tolu@example.edu.ng',  '{"name":"Tolu Taker"}');

update public.profiles set role = 'reviewer' where id = 'a0000000-0000-4000-8000-000000000002';
update public.profiles set role = 'admin' where id = 'a0000000-0000-4000-8000-000000000003';

-- Amina's pack: three text cards (one reversible), a picture card, cards in a known order.
insert into public.images (id, owner_id, path, width, height) values
  ('a1000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-0000000000f1.png', 600, 400);
insert into public.packs (id, owner_id, title, course, description) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Renal Basics', 'Physiology', 'Amina''s notes on the kidney.');
insert into public.cards (id, pack_id, type, question, answer, alternatives, source, topic, reversible, position) values
  ('a1000000-0000-4000-8000-0000000000c1', 'a1000000-0000-4000-8000-000000000001', 'text', 'Functional unit of the kidney?', 'Nephron', '{"Renal tubule"}', 'Guyton', 'Kidney', true, 1),
  ('a1000000-0000-4000-8000-0000000000c2', 'a1000000-0000-4000-8000-000000000001', 'text', 'Main cation of ECF?', 'Na+', '{}', 'Guyton', 'Ions', false, 2),
  ('a1000000-0000-4000-8000-0000000000c3', 'a1000000-0000-4000-8000-000000000001', 'text', 'Site of erythropoietin?', 'Kidney', '{}', 'Guyton', 'Kidney', true, 3);
insert into public.cards (id, pack_id, type, question, answer, image_id, position) values
  ('a1000000-0000-4000-8000-0000000000c4', 'a1000000-0000-4000-8000-000000000001', 'picture', 'What is highlighted?', 'Nephron', 'a1000000-0000-4000-8000-0000000000f1', 4);
insert into public.image_masks (card_id, x, y, w, h, answer, position) values
  ('a1000000-0000-4000-8000-0000000000c4', 0.1, 0.1, 0.2, 0.2, 'Nephron', 0);

-- =====================================================================
-- 1. Submit -> review -> library visibility
-- =====================================================================

-- Students cannot submit someone else's pack, and no one can read the library yet.
do $$
declare
  v public.submissions;
  n bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;

  begin
    perform public.crudd_submit_pack('a1000000-0000-4000-8000-000000000001', '');
    raise exception 'FAIL: Tolu submitted Amina''s pack';
  exception when no_data_found then null;
  end;

  -- Tolu tries to approve a submission directly via the RPC: denied before anything exists.
  begin
    perform public.crudd_review_submission('00000000-0000-4000-8000-000000000000', 'approved', '');
    raise exception 'FAIL: student called review';
  exception when insufficient_privilege then null;
  end;

  select count(*) into n from public.library_packs;
  if n <> 0 then raise exception 'FAIL: library visible before approval'; end if;
  reset role;
end $$;

-- Amina submits her pack (twice: idempotent, same pending submission returned).
do $$
declare
  v1 public.submissions;
  v2 public.submissions;
  v3 public.submissions;
  n int;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;

  v1 := public.crudd_submit_pack('a1000000-0000-4000-8000-000000000001', 'Kidney notes');
  if v1.status <> 'pending' then raise exception 'FAIL: new submission not pending'; end if;
  if (v1.snapshot -> 'pack' ->> 'title') <> 'Renal Basics' then raise exception 'FAIL: snapshot missing pack title'; end if;
  -- Picture cards are not frozen into library snapshots: 3 text cards only.
  if jsonb_array_length(v1.snapshot -> 'cards') <> 3 then raise exception 'FAIL: expected 3 text cards in snapshot, got %', jsonb_array_length(v1.snapshot -> 'cards'); end if;
  -- Stable card refs: "<source_pack_id>:<card_id>".
  if (v1.snapshot -> 'cards' -> 0 ->> 'id') <> 'a1000000-0000-4000-8000-000000000001:a1000000-0000-4000-8000-0000000000c1' then
    raise exception 'FAIL: snapshot card id is not the stable ref';
  end if;

  v2 := public.crudd_submit_pack('a1000000-0000-4000-8000-000000000001', 'Kidney notes');
  if v2.id <> v1.id then raise exception 'FAIL: identical resubmission was not idempotent'; end if;

  select count(*) into n from public.submissions where pack_id = 'a1000000-0000-4000-8000-000000000001' and status = 'pending';
  if n <> 1 then raise exception 'FAIL: expected exactly one pending submission'; end if;

  -- Frozen snapshot: editing the source card after submission does not change it.
  update public.cards set answer = 'CHANGED AFTER SUBMIT' where id = 'a1000000-0000-4000-8000-0000000000c1';
  select * into v3 from public.submissions where id = v1.id;
  if (v3.snapshot -> 'cards' -> 0 ->> 'answer') <> 'Nephron' then raise exception 'FAIL: snapshot was not frozen'; end if;
  -- Restore the source card.
  update public.cards set answer = 'Nephron' where id = 'a1000000-0000-4000-8000-0000000000c1';
  reset role;
end $$;

-- Library still empty while pending; Amina sees her own submission; Tolu sees none.
do $$
declare
  n bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  select count(*) into n from public.library_packs;
  if n <> 0 then raise exception 'FAIL: pending submission is visible in library'; end if;
  select count(*) into n from public.library_versions;
  if n <> 0 then raise exception 'FAIL: bibliary_versions visible before approval'; end if;
  select count(*) into n from public.submissions;
  if n <> 0 then raise exception 'FAIL: Tolu can read Amina''s submission'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  select count(*) into n from public.submissions where submitted_by = auth.uid();
  if n <> 1 then raise exception 'FAIL: Amina cannot read her own submission'; end if;
  -- Amina (not a reviewer) cannot see anything in the library yet.
  select count(*) into n from public.library_packs;
  if n <> 0 then raise exception 'FAIL: author sees unapproved library pack'; end if;
  reset role;
end $$;

-- Reviewer rejects without a reason -> refused. Rejection with a reason works, status stored.
do $$
declare
  v public.submissions;
  v_id uuid;
  n bigint;
begin
  select id into v_id from public.submissions where pack_id = 'a1000000-0000-4000-8000-000000000001' and status = 'pending';

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;

  -- Reviewer sees the queue.
  select count(*) into n from public.submissions where status = 'pending';
  if n <> 1 then raise exception 'FAIL: reviewer cannot see pending queue'; end if;

  begin
    perform public.crudd_review_submission(v_id, 'rejected', '   ');
    raise exception 'FAIL: rejection without reason accepted';
  exception when invalid_parameter_value then null;
  end;

  v := public.crudd_review_submission(v_id, 'rejected', 'Please cite a source for card 3.');
  if v.status <> 'rejected' or v.reason <> 'Please cite a source for card 3.' then raise exception 'FAIL: rejection not stored with reason'; end if;

  -- Reviewing again is refused.
  begin
    perform public.crudd_review_submission(v_id, 'approved', '');
    raise exception 'FAIL: reviewing an already-reviewed submission succeeded';
  exception when check_violation then null;
  end;
  reset role;
end $$;

-- Amina edits, resubmits and approves: wait, Amina cannot approve. Ruth approves.
do $$
declare
  v public.submissions;
  v_id uuid;
  v_lib_id uuid;
  v_version_id uuid;
  n bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  update public.cards set source = 'Guyton, ch. 26' where id = 'a1000000-0000-4000-8000-0000000000c3';
  v := public.crudd_submit_pack('a1000000-0000-4000-8000-000000000001', 'Updated source');
  if v.status <> 'pending' then raise exception 'FAIL: resubmission after rejection not pending'; end if;
  v_id := v.id;

  -- Amina cannot approve her own submission.
  begin
    perform public.crudd_review_submission(v_id, 'approved', '');
    raise exception 'FAIL: student approved a submission';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Ruth (reviewer) approves.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;
  v := public.crudd_review_submission(v_id, 'approved', '');
  if v.status <> 'approved' then raise exception 'FAIL: approval failed'; end if;

  select id, current_version_id into v_lib_id, v_version_id from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001';
  if v_lib_id is null or v_version_id is null then raise exception 'FAIL: library pack/version not created'; end if;
  reset role;
end $$;

-- Now signed-in students read the approved library content; the snapshot is the new version.
do $$
declare
  n bigint;
  v_snap jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;

  select count(*) into n from public.library_packs where hidden = false and current_version_id is not null;
  if n <> 1 then raise exception 'FAIL: Tolu cannot see the approved library pack'; end if;

  select snapshot into v_snap from public.library_versions limit 1;
  if jsonb_array_length(v_snap -> 'cards') <> 3 then raise exception 'FAIL: library snapshot should hold 3 text cards'; end if;
  if (v_snap -> 'cards' -> 2 ->> 'source') <> 'Guyton, ch. 26' then raise exception 'FAIL: approved version is not the newest snapshot'; end if;

  -- Students cannot write library tables directly.
  begin
    insert into public.library_packs (source_pack_id) values (null);
    raise exception 'FAIL: student inserted a library pack';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.library_versions (library_pack_id, snapshot) values ('a1000000-0000-4000-8000-000000000001', '{}'::jsonb);
    raise exception 'FAIL: student inserted a library version';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.library_packs set hidden = true;
    raise exception 'FAIL: student hid a library pack';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.submissions set status = 'approved';
    raise exception 'FAIL: student edited a submission';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- =====================================================================
-- 2. Old approved version stays live until a new one is approved
-- =====================================================================
do $$
declare
  v_old_version uuid;
  v_new_sub public.submissions;
  v_live uuid;
begin
  select current_version_id into v_old_version from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001';

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  update public.cards set answer = 'Nephron (edited)' where id = 'a1000000-0000-4000-8000-0000000000c1';
  v_new_sub := public.crudd_submit_pack('a1000000-0000-4000-8000-000000000001', 'Fix answer wording');
  reset role;

  -- While pending, the old version is still live.
  select current_version_id into v_live from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001';
  if v_live <> v_old_version then raise exception 'FAIL: live version changed before approval'; end if;

  -- Reviewer sees both the live version and the pending snapshot.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;
  if (select snapshot -> 'cards' -> 0 ->> 'answer' from public.library_versions where id = v_old_version) <> 'Nephron' then
    raise exception 'FAIL: live version content changed while new one is pending';
  end if;
  perform public.crudd_review_submission(v_new_sub.id, 'approved', '');
  reset role;

  select current_version_id into v_live from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001';
  if v_live = v_old_version then raise exception 'FAIL: new version did not become live after approval'; end if;
  if (select snapshot -> 'cards' -> 0 ->> 'answer' from public.library_versions where id = v_live) <> 'Nephron (edited)' then
    raise exception 'FAIL: new live version has wrong content';
  end if;
  -- Old version row is kept as history.
  if not exists (select 1 from public.library_versions where id = v_old_version) then raise exception 'FAIL: old version deleted'; end if;
end $$;

-- A reviewer cannot approve their own submission unless they are the only admin.
do $$
declare
  v_sub public.submissions;
  v_ada uuid := 'a0000000-0000-4000-8000-000000000003';
begin
  -- Give Ruth a pack and a pending submission. Ruth is a reviewer, not an admin.
  insert into public.packs (id, owner_id, title) values ('a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Ruth pack');
  insert into public.cards (pack_id, question, answer) values ('a2000000-0000-4000-8000-000000000001', 'Q1', 'A1');

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;
  v_sub := public.crudd_submit_pack('a2000000-0000-4000-8000-000000000001', '');
  begin
    perform public.crudd_review_submission(v_sub.id, 'approved', '');
    raise exception 'FAIL: reviewer approved own submission';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Make Ada the only admin (demote anyone else), then Ada submits and approves own pack.
  update public.profiles set role = 'student' where role = 'admin' and id <> v_ada;
  insert into public.packs (id, owner_id, title) values ('a3000000-0000-4000-8000-000000000001', v_ada, 'Ada pack');
  insert into public.cards (pack_id, question, answer) values ('a3000000-0000-4000-8000-000000000001', 'Q', 'A');
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  v_sub := public.crudd_submit_pack('a3000000-0000-4000-8000-000000000001', '');
  v_sub := public.crudd_review_submission(v_sub.id, 'approved', '');
  if v_sub.status <> 'approved' then raise exception 'FAIL: sole admin could not approve own submission'; end if;
  reset role;
end $$;

-- =====================================================================
-- 3. Admin hides / removes library packs; hidden packs vanish for students
-- =====================================================================
do $$
declare
  v_lib uuid;
  n bigint;
begin
  select id into v_lib from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001';

  -- Reviewer cannot hide.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;
  begin
    perform public.crudd_admin_set_library_hidden(v_lib, true);
    raise exception 'FAIL: reviewer hid a library pack';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  perform public.crudd_admin_set_library_hidden(v_lib, true);
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  select count(*) into n from public.library_packs where id = v_lib;
  if n <> 0 then raise exception 'FAIL: hidden pack still visible to students'; end if;
  select count(*) into n from public.library_versions lv join public.library_packs lp on lp.id = lv.library_pack_id where lp.id = v_lib;
  if n <> 0 then raise exception 'FAIL: versions of hidden pack visible to students'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  perform public.crudd_admin_set_library_hidden(v_lib, false);
  reset role;
end $$;

-- =====================================================================
-- 4. Reports: only library cards, one open per reporter, resolve/dismiss
-- =====================================================================
do $$
declare
  v_report public.reports;
  v_ref text := 'a1000000-0000-4000-8000-000000000001:a1000000-0000-4000-8000-0000000000c2';
  n bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;

  -- Invalid card ref: belonging to a pack that is not in the library.
  begin
    perform public.crudd_create_report('a1000000-0000-4000-8000-000000000001:00000000-0000-0000-0000-000000000000', 'Wrong answer', '');
    raise exception 'FAIL: report for unknown card accepted';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  v_report := public.crudd_create_report(v_ref, 'Wrong answer', 'Na+ is the main extracellular cation, not K+.');
  if v_report.status <> 'open' then raise exception 'FAIL: report not open'; end if;
  -- Repeat report by same user updates the same open report (no duplicate).
  v_report := public.crudd_create_report(v_ref, 'Answer unclear', 'Still unclear.');
  select count(*) into n from public.reports where reporter_id = auth.uid() and card_ref = v_ref;
  if n <> 1 then raise exception 'FAIL: duplicate open reports allowed'; end if;

  -- Students cannot resolve.
  begin
    perform public.crudd_resolve_report(v_report.id, 'resolved', '');
    raise exception 'FAIL: student resolved a report';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Another student cannot see Tolu's report.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  select count(*) into n from public.reports;
  if n <> 0 then raise exception 'FAIL: Chidi can see Tolu''s report'; end if;
  -- Chidi cannot mark a report resolved by direct update.
  begin
    update public.reports set status = 'resolved';
    raise exception 'FAIL: student updated a report';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Reviewer resolves.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000002"}', true);
  set local role authenticated;
  select count(*) into n from public.reports where status = 'open';
  if n <> 1 then raise exception 'FAIL: reviewer cannot see open reports'; end if;
  v_report := public.crudd_resolve_report(v_report.id, 'resolved', 'Fixed in next version.');
  if v_report.status <> 'resolved' or v_report.resolved_by <> auth.uid() then raise exception 'FAIL: resolve not recorded'; end if;
  -- Resolving again fails (not open any more).
  begin
    perform public.crudd_resolve_report(v_report.id, 'dismissed', '');
    raise exception 'FAIL: re-resolved a closed report';
  exception when no_data_found then null;
  end;
  reset role;
end $$;

-- =====================================================================
-- 5. Challenges
-- =====================================================================
-- Chidi creates a challenge from his own pack with a frozen order and timer.
insert into public.packs (id, owner_id, title, course) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'Chidi Cardio', 'Medicine');
insert into public.cards (id, pack_id, type, question, answer, alternatives, source, topic, reversible, position) values
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'text', 'Pacemaker of the heart?', 'SA node', '{"Sinoatrial node"}', '', 'Heart', true, 1),
  ('c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'text', 'Ion for phase 0 in ventricular myocytes?', 'Na+', '{}', '', 'Heart', false, 2),
  ('c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'text', 'Which valve separates LA and LV?', 'Mitral', '{"Bicuspid", "Left atrioventricular"}', '', 'Heart', true, 3);

do $$
declare
  v_ch public.challenges;
  v_code text;
  v_snap jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;

  -- Freeze order: c3, c1, c2; timer 15s; 3 cards; normal mode.
  v_ch := public.crudd_create_challenge('pack', 'c0000000-0000-4000-8000-000000000001', 'normal', 3, 15,
    array['c1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002']);
  v_code := v_ch.code;
  if char_length(v_code) < 20 or v_code !~ '^[A-Za-z0-9_-]+$' then raise exception 'FAIL: weak or malformed code %', v_code; end if;
  if (v_ch.settings ->> 'timer_seconds')::int <> 15 then raise exception 'FAIL: timer not frozen'; end if;
  if (v_ch.settings -> 'card_ids') <> '["c1000000-0000-4000-8000-000000000003","c1000000-0000-4000-8000-000000000001","c1000000-0000-4000-8000-000000000002"]'::jsonb then
    raise exception 'FAIL: card order not frozen: %', v_ch.settings -> 'card_ids';
  end if;
  if (v_ch.snapshot -> 'cards' -> 0 ->> 'id') <> 'c1000000-0000-4000-8000-000000000003' then raise exception 'FAIL: snapshot order wrong'; end if;
  reset role;

  -- Tolu opening the link before the creator finished -> not_ready, no cards.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  v_snap := public.crudd_get_challenge(v_code);
  if (v_snap ->> 'state') <> 'not_ready' then raise exception 'FAIL: expected not_ready, got %', v_snap ->> 'state'; end if;
  if v_snap ? 'cards' then raise exception 'FAIL: cards leaked before creator run'; end if;

  -- Tolu tries to submit before the creator finished -> refused.
  begin
    perform public.crudd_submit_challenge_attempt(v_code, gen_random_uuid(), '{}'::jsonb, '{}'::jsonb, 1000);
    raise exception 'FAIL: attempt accepted before creator finished';
  exception when invalid_parameter_value then null;
  end;
  reset role;

  -- Creator (Chidi) opens: answers are hidden from him too before his run.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  v_snap := public.crudd_get_challenge(v_code);
  if (v_snap ->> 'state') <> 'ready' then raise exception 'FAIL: creator should see ready'; end if;
  if (v_snap -> 'cards' -> 0 ->> 'answer') is not null then raise exception 'FAIL: answer visible before creator attempt'; end if;
  if (v_snap -> 'cards' -> 0 ->> 'prompt') <> 'Which valve separates LA and LV?' then raise exception 'FAIL: prompt wrong'; end if;
  if (v_snap -> 'cards' -> 0 -> 'alternatives') <> '[]'::jsonb then raise exception 'FAIL: alternatives leaked before attempt'; end if;
  reset role;
end $$;

-- Creator completes the run (first attempt). Tolu then sees the challenge.
do $$
declare
  v_ch public.challenges;
  v_code text;
  v_res jsonb;
  v_snap jsonb;
  v_id uuid := 'd0000000-0000-4000-8000-000000000001';
begin
  select * into v_ch from public.challenges limit 1;
  v_code := v_ch.code;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  -- c3 Mitral (via alternative "Bicuspid"), c1 saa node (wrong, near miss), c2 Na+ correct.
  v_res := public.crudd_submit_challenge_attempt(
    v_code, v_id,
    jsonb_build_object('c1000000-0000-4000-8000-000000000003', 'bicuspid.', 'c1000000-0000-4000-8000-000000000001', 'saa node', 'c1000000-0000-4000-8000-000000000002', 'Na+'),
    jsonb_build_object('c1000000-0000-4000-8000-000000000003', 2000, 'c1000000-0000-4000-8000-000000000001', 3000, 'c1000000-0000-4000-8000-000000000002', 4000),
    9000);
  if (v_res -> 'attempt' ->> 'score')::int <> 2 then raise exception 'FAIL: creator score should be 2, got %', v_res -> 'attempt' ->> 'score'; end if;
  if (v_res -> 'attempt' ->> 'total')::int <> 3 then raise exception 'FAIL: creator total should be 3'; end if;
  if (v_res -> 'idempotent')::boolean then raise exception 'FAIL: first attempt flagged idempotent'; end if;

  -- Same attempt id retried -> idempotent, same score.
  v_res := public.crudd_submit_challenge_attempt(
    v_code, v_id,
    '{"c1000000-0000-4000-8000-000000000003":"mitral"}'::jsonb, '{}'::jsonb, 1000);
  if not (v_res -> 'idempotent')::boolean then raise exception 'FAIL: retry not idempotent'; end if;
  if (v_res -> 'attempt' ->> 'score')::int <> 2 then raise exception 'FAIL: retry changed stored score'; end if;

  -- A second, different attempt is refused: first attempt only counts.
  begin
    perform public.crudd_submit_challenge_attempt(v_code, gen_random_uuid(), '{"c1000000-0000-4000-8000-000000000003":"mitral","c1000000-0000-4000-8000-000000000001":"sa node","c1000000-0000-4000-8000-000000000002":"Na+"}'::jsonb, '{}'::jsonb, 5000);
    raise exception 'FAIL: second attempt accepted';
  exception when unique_violation then null;
  end;
  reset role;

  -- Creator's own view now reveals answers and his attempt.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  v_snap := public.crudd_get_challenge(v_code);
  if (v_snap -> 'cards' -> 0 ->> 'answer') <> 'Mitral' then raise exception 'FAIL: creator cannot see answers after attempt'; end if;
  if v_snap -> 'my_attempt' is null then raise exception 'FAIL: my_attempt missing after attempt'; end if;
  reset role;
end $$;

-- Tolu attempts; server grading; answers shown only after her run; ranking.
do $$
declare
  v_ch public.challenges;
  v_code text;
  v_before jsonb;
  v_after jsonb;
  v_res jsonb;
  v_board jsonb;
begin
  select * into v_ch from public.challenges limit 1;
  v_code := v_ch.code;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;

  -- Before attempting: no answers, no alternatives, leaderboard present.
  v_before := public.crudd_get_challenge(v_code);
  if (v_before ->> 'state') <> 'ready' then raise exception 'FAIL: Tolu should see ready after creator finished'; end if;
  if (v_before -> 'cards' -> 0 ->> 'answer') is not null then raise exception 'FAIL: Tolu can see answers before attempting'; end if;
  if (v_before -> 'cards' -> 0 -> 'alternatives') <> '[]'::jsonb then raise exception 'FAIL: Tolu can see alternatives before attempting'; end if;
  if v_before -> 'my_attempt' <> 'null'::jsonb then raise exception 'FAIL: my_attempt present before attempting'; end if;

  -- Grading is authoritative: client tries to claim a wrong answer is correct.
  -- Tolu: c3 "Mitral" correct, c1 "SA node" correct, c2 "Na" wrong (missing +), item over 15s for c1 -> timeout.
  v_res := public.crudd_submit_challenge_attempt(
    v_code, gen_random_uuid(),
    jsonb_build_object(
      'c1000000-0000-4000-8000-000000000003', 'mitral',
      'c1000000-0000-4000-8000-000000000001', 'SA node',
      'c1000000-0000-4000-8000-000000000002', 'Na'),
    jsonb_build_object(
      'c1000000-0000-4000-8000-000000000003', 1500,
      'c1000000-0000-4000-8000-000000000001', 15000,   -- exactly the 15s timer -> missed
      'c1000000-0000-4000-8000-000000000002', 2000),
    18500);
  if (v_res -> 'attempt' ->> 'score')::int <> 1 then raise exception 'FAIL: Tolu score should be 1 (timeout + Na), got %', v_res -> 'attempt' ->> 'score'; end if;

  -- After attempting: answers appear, including the correct answer for misses.
  v_after := public.crudd_get_challenge(v_code);
  if (v_after -> 'cards' -> 0 ->> 'answer') <> 'Mitral' then raise exception 'FAIL: answers not revealed after attempt'; end if;
  if v_after -> 'my_attempt' -> 'results' -> 1 ->> 'timed_out' <> 'true' then raise exception 'FAIL: timeout not recorded'; end if;
  if v_after -> 'my_attempt' -> 'results' -> 2 ->> 'strict_correct' <> 'false' then raise exception 'FAIL: Na should not match Na+'; end if;

  -- Leaderboard: creator 2 correct first (rank 1), Tolu 1 correct (rank 2).
  v_board := v_after -> 'leaderboard';
  if (v_board -> 0 ->> 'score')::int <> 2 or (v_board -> 1 ->> 'score')::int <> 1 then raise exception 'FAIL: leaderboard order wrong: %', v_board; end if;
  if (v_board -> 0 ->> 'is_creator') <> 'true' or (v_board -> 1 ->> 'is_me') <> 'true' then raise exception 'FAIL: leaderboard flags wrong'; end if;

  -- Challenge attempts are not directly writable or readable across users.
  begin
    insert into public.challenge_attempts (challenge_id, user_id, answers, score, total, duration_ms)
    values (v_ch.id, auth.uid(), '{}'::jsonb, 3, 3, 1);
    raise exception 'FAIL: direct insert into challenge_attempts allowed';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- Rank tie-break by total time; revoke; source pack deletion does not break the link.
do $$
declare
  v_ch public.challenges;
  v_code text;
  v_res jsonb;
  v_snap jsonb;
begin
  select * into v_ch from public.challenges limit 1;
  v_code := v_ch.code;

  -- Same correct count (2) as Chidi, faster total time (8000ms vs 9000ms):
  -- the tie-break by total time must rank this attempt first.
  insert into public.challenge_attempts (challenge_id, user_id, answers, results, score, total, duration_ms) values
    (v_ch.id, 'a0000000-0000-4000-8000-000000000002', '{}'::jsonb, '[]'::jsonb, 2, 3, 8000);

  -- Ada (admin, not the creator) views the leaderboard.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  select count(*) into v_res from public.crudd_challenge_leaderboard(v_code) where score = 2;
  if (v_res ->> 'count')::int <> 2 then raise exception 'FAIL: expected two users with score 2'; end if;
  if (select user_id from public.crudd_challenge_leaderboard(v_code) where score = 2 order by rank limit 1) <> 'a0000000-0000-4000-8000-000000000002' then
    raise exception 'FAIL: tie-break by total time wrong';
  end if;
  reset role;

  -- Only the creator can revoke.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  begin
    perform public.crudd_revoke_challenge(v_code);
    raise exception 'FAIL: non-creator revoked the challenge';
  exception when no_data_found then null;
  end;
  reset role;

  -- Delete the source pack: cards are gone, but the challenge link still works.
  delete from public.cards where pack_id = 'c0000000-0000-4000-8000-000000000001';
  delete from public.packs where id = 'c0000000-0000-4000-8000-000000000001';

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  v_snap := public.crudd_get_challenge(v_code);
  if (v_snap ->> 'state') = 'not_found' or (v_snap -> 'cards' -> 0 ->> 'prompt') <> 'Which valve separates LA and LV?' then
    raise exception 'FAIL: deleting the source pack broke the challenge link: %', v_snap;
  end if;
  reset role;

  -- Creator revokes -> link is dead for everyone.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  perform public.crudd_revoke_challenge(v_code);
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  v_snap := public.crudd_get_challenge(v_code);
  if (v_snap ->> 'state') <> 'revoked' then raise exception 'FAIL: revoked challenge still playable'; end if;
  if v_snap ? 'cards' then raise exception 'FAIL: cards leaked from revoked challenge'; end if;
  begin
    perform public.crudd_submit_challenge_attempt(v_code, gen_random_uuid(), '{}'::jsonb, '{}'::jsonb, 1000);
    raise exception 'FAIL: attempt accepted on revoked challenge';
  exception when invalid_parameter_value then null;
  end;
  reset role;
end $$;

-- Reverse-mode challenge: only reversible text cards; expected reply is the question.
do $$
declare
  v_ch public.challenges;
  v_snap jsonb;
  v_res jsonb;
begin
  insert into public.packs (id, owner_id, title) values ('c2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'Chidi Mixed');
  insert into public.cards (id, pack_id, type, question, answer, reversible, position) values
    ('c2100000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'text', 'Unit of kidney?', 'Nephron', true, 1),
    ('c2100000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000001', 'text', 'Main cation of ECF?', 'Na+', false, 2);

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000004"}', true);
  set local role authenticated;
  -- Asking for 2 reverse cards fails: only 1 reversible text card exists.
  begin
    perform public.crudd_create_challenge('pack', 'c2000000-0000-4000-8000-000000000001', 'reverse', 2, null, null);
    raise exception 'FAIL: reverse challenge counted non-reversible cards';
  exception when invalid_parameter_value then null;
  end;
  v_ch := public.crudd_create_challenge('pack', 'c2000000-0000-4000-8000-000000000001', 'reverse', 1, null, null);
  if jsonb_array_length(v_ch.snapshot -> 'cards') <> 1 then raise exception 'FAIL: reverse challenge should freeze 1 card'; end if;
  v_snap := public.crudd_get_challenge(v_ch.code);
  if (v_snap -> 'cards' -> 0 ->> 'prompt') <> 'Nephron' then raise exception 'FAIL: reverse prompt should be the answer'; end if;
  if (v_snap -> 'cards' -> 0 ->> 'answer') is not null then raise exception 'FAIL: reverse answer leaked'; end if;

  v_res := public.crudd_submit_challenge_attempt(v_ch.code, gen_random_uuid(), jsonb_build_object('c2100000-0000-4000-8000-000000000001', 'unit of kidney'), '{}'::jsonb, 4000);
  if (v_res -> 'attempt' ->> 'score')::int <> 1 then raise exception 'FAIL: reverse grading should expect question text'; end if;
  reset role;

  -- Reverse mode on a library pack: uses the approved frozen snapshot.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  v_ch := public.crudd_create_challenge('lib', (select id from public.library_packs where source_pack_id = 'a1000000-0000-4000-8000-000000000001'), 'reverse', 2, 30, null);
  if jsonb_array_length(v_ch.snapshot -> 'cards') <> 2 then raise exception 'FAIL: library reverse challenge should freeze 2 reversible cards'; end if;
  if (v_ch.snapshot -> 'cards' -> 0 ->> 'id') not like 'a1000000-0000-4000-8000-000000000001:%' then raise exception 'FAIL: library challenge card ref not stable'; end if;
  reset role;
end $$;

-- =====================================================================
-- 6. Exam plan: Lagos dates, remaining = unseen since creation + due
-- =====================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-4000-8000-000000000001', 'exam@example.edu.ng', '{"name":"Exam User"}');
insert into public.packs (id, owner_id, title) values
  ('e1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'Exam pack');
insert into public.cards (id, pack_id, question, answer, position) values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'Q1', 'A1', 1),
  ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'Q2', 'A2', 2),
  ('e2000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000001', 'Q3', 'A3', 3),
  ('e2000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000001', 'Q4', 'A4', 4);

do $$
declare
  v_plan jsonb;
  v_today date := public.lagos_date(now());
  v_exam_id uuid;
  v_run uuid := gen_random_uuid();
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;

  -- Exam 10 days from today.
  insert into public.exams (user_id, name, date, pack_refs)
  values (auth.uid(), 'Anatomy CA', v_today + 10, array['pack:e1000000-0000-4000-8000-000000000001'])
  returning id into v_exam_id;

  -- Created just now (created_at = now()). Mark c1 correct since creation, c2 due today, c3/c4 unseen.
  insert into public.runs (id, user_id, pack_ref, started_at, finished_at)
  values (v_run, auth.uid(), 'pack:e1000000-0000-4000-8000-000000000001', now() + interval '1 second', now() + interval '2 minutes');
  insert into public.attempts (id, run_id, user_id, card_ref, typed, strict_correct, duration_ms, answered_at) values
    (gen_random_uuid(), v_run, auth.uid(), 'e2000000-0000-4000-8000-000000000001', 'A1', true, 500, now() + interval '1 second'),
    (gen_random_uuid(), v_run, auth.uid(), 'e2000000-0000-4000-8000-000000000002', 'A2', false, 500, now() + interval '2 second');
  insert into public.review_state (user_id, card_ref, stage, due_on, in_mistake_deck) values
    (auth.uid(), 'e2000000-0000-4000-8000-000000000002', 0, v_today, true),
    (auth.uid(), 'e2000000-0000-4000-8000-000000000003', 1, v_today, false);

  v_plan := public.crudd_exam_plan(v_exam_id);
  if (v_plan ->> 'days_left')::int <> 10 then raise exception 'FAIL: days_left %', v_plan ->> 'days_left'; end if;
  if (v_plan ->> 'total_cards')::int <> 4 then raise exception 'FAIL: total_cards %', v_plan ->> 'total_cards'; end if;
  if (v_plan ->> 'unseen_since_created')::int <> 3 then raise exception 'FAIL: unseen %', v_plan ->> 'unseen_since_created'; end if;
  if (v_plan ->> 'due_count')::int <> 2 then raise exception 'FAIL: due %', v_plan ->> 'due_count'; end if;
  if (v_plan ->> 'remaining')::int <> 3 then raise exception 'FAIL: remaining %', v_plan ->> 'remaining'; end if; -- c2, c3, c4 (c1 done)
  if (v_plan ->> 'daily_target')::int <> 1 then raise exception 'FAIL: daily target should be ceil(3/10)=1'; end if;
  if (v_plan ->> 'warn_high_daily')::boolean then raise exception 'FAIL: unexpected high-daily warning'; end if;
  if (v_plan ->> 'completed_today')::int <> 1 then raise exception 'FAIL: completed_today should be 1 (c1 correct today), got %', v_plan ->> 'completed_today'; end if;

  -- Exam day has passed -> archived.
  update public.exams set date = v_today - 1 where id = v_exam_id;
  v_plan := public.crudd_exam_plan(v_exam_id);
  if not (v_plan ->> 'archived')::boolean then raise exception 'FAIL: exam after date not archived'; end if;
  if (v_plan ->> 'daily_target')::int <> 0 then raise exception 'FAIL: archived exam should have zero target'; end if;

  -- Another user cannot see this exam's plan.
  reset role;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000005"}', true);
  set local role authenticated;
  begin
    perform public.crudd_exam_plan(v_exam_id);
    raise exception 'FAIL: other user read exam plan';
  exception when no_data_found then null;
  end;
  reset role;
end $$;

-- High daily target warning (> 100/day) with many unseen cards.
do $$
declare
  v_plan jsonb;
  v_today date := public.lagos_date(now());
  v_exam_id uuid;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  -- 101 due cards today and the exam is tomorrow -> target 101 > 100.
  insert into public.exams (user_id, name, date, pack_refs)
  values (auth.uid(), 'Big exam', v_today + 1, array['pack:e1000000-0000-4000-8000-000000000001'])
  returning id into v_exam_id;
  reset role;
  -- Add 101 more cards to the pack and mark them all due today.
  insert into public.cards (pack_id, question, answer, position)
  select 'e1000000-0000-4000-8000-000000000001', 'Big Q' || g, 'A' || g, 100 + g from generate_series(1, 101) g;
  insert into public.review_state (user_id, card_ref, stage, due_on, in_mistake_deck)
  select 'e0000000-0000-4000-8000-000000000001', c.id, 0, v_today, true from public.cards c where c.pack_id = 'e1000000-0000-4000-8000-000000000001'
  on conflict (user_id, card_ref) do update set due_on = excluded.due_on;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  v_plan := public.crudd_exam_plan(v_exam_id);
  if (v_plan ->> 'daily_target')::int < 101 then raise exception 'FAIL: expected daily target >= 101, got %', v_plan ->> 'daily_target'; end if;
  if not (v_plan ->> 'warn_high_daily')::boolean then raise exception 'FAIL: expected high-daily warning'; end if;
  reset role;
end $$;

-- =====================================================================
-- 7. Rate limits, sync receipts, sample pack, feedback
-- =====================================================================
do $$
declare
  ok boolean;
begin
  -- Sliding window: limit 3 per window.
  if not public.crudd_rate_limit_hit('test', 'key-1', 3, 60) then raise exception 'FAIL: hit 1 denied'; end if;
  if not public.crudd_rate_limit_hit('test', 'key-1', 3, 60) then raise exception 'FAIL: hit 2 denied'; end if;
  if not public.crudd_rate_limit_hit('test', 'key-1', 3, 60) then raise exception 'FAIL: hit 3 denied'; end if;
  if public.crudd_rate_limit_hit('test', 'key-1', 3, 60) then raise exception 'FAIL: hit 4 allowed'; end if;
  -- Different key unaffected.
  if not public.crudd_rate_limit_hit('test', 'key-2', 3, 60) then raise exception 'FAIL: other key denied'; end if;

  -- Clients cannot call the limiter directly.
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  begin
    perform public.crudd_rate_limit_hit('test', 'key-3', 3, 60);
    raise exception 'FAIL: authenticated user called the rate limiter';
  exception when insufficient_privilege then null;
  end;

  -- Clients cannot read or write rate-limit rows or sync receipts.
  perform public.test_expect_denied('select * from public.rate_limits', 'client reads rate_limits');
  perform public.test_expect_denied('insert into public.sync_receipts (user_id, sync_id) values (auth.uid(), gen_random_uuid())', 'client writes sync_receipts');
  perform public.test_expect_denied('select * from public.sample_contents', 'client reads sample_contents');
  reset role;

  -- Invalid rules are rejected.
  begin
    ok := public.crudd_rate_limit_hit('test', 'key-4', 0, 60);
    raise exception 'FAIL: zero limit accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Sample pack RPC: only content imported by an admin; guests cannot call it; idempotent per user.
do $$
declare
  v_id1 uuid;
  v_id2 uuid;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  begin
    perform public.crudd_create_sample_pack('sample');
    raise exception 'FAIL: sample pack created before import';
  exception when no_data_found then null;
  end;
  reset role;

  insert into public.sample_contents (key, title, course, description, cards) values
    ('sample', 'Sample pack', 'Demo', 'Owner-supplied sample', '[{"question":"Owner Q","answer":"Owner A","alternatives":[],"source":"","topic":""}]');

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  v_id1 := public.crudd_create_sample_pack('sample');
  v_id2 := public.crudd_create_sample_pack('sample');
  if v_id1 <> v_id2 then raise exception 'FAIL: sample pack duplicated on second call'; end if;
  if (select count(*) from public.cards where pack_id = v_id1) <> 1 then raise exception 'FAIL: sample cards not copied'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"anon","sub":null}', true);
  perform public.test_expect_denied('select public.crudd_create_sample_pack(''sample'')', 'anon sample pack');
end $$;

-- Feedback: user writes only as themselves; only admins read all.
do $$
declare
  n bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000000000001"}', true);
  set local role authenticated;
  insert into public.feedback (user_id, message) values (auth.uid(), 'Love the streak calendar');
  begin
    insert into public.feedback (user_id, message) values ('a0000000-0000-4000-8000-000000000005', 'Spoofed feedback');
    raise exception 'FAIL: feedback inserted for another user';
  exception when insufficient_privilege then null;
  end;
  -- Status cannot be changed by a non-admin (RLS hides the row: zero rows updated).
  update public.feedback set status = 'closed';
  if (select status from public.feedback) <> 'new' then raise exception 'FAIL: user changed feedback status'; end if;
  select count(*) into n from public.feedback;
  if n <> 1 then raise exception 'FAIL: user sees % feedback rows', n; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000000000003"}', true);
  set local role authenticated;
  update public.feedback set status = 'read' where user_id = 'e0000000-0000-4000-8000-000000000001';
  if (select status from public.feedback where user_id = 'e0000000-0000-4000-8000-000000000001') <> 'read' then raise exception 'FAIL: admin could not mark feedback read'; end if;
  reset role;
end $$;

-- =====================================================================
-- 8. Image retention: snapshots keep images; unreferenced images delete
-- =====================================================================
do $$
begin
  -- Amina's picture image: not part of the text-only snapshot, so not referenced.
  if public.crudd_image_path_in_snapshots('a0000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-0000000000f1.png') then
    raise exception 'FAIL: text-only snapshot should not reference the picture image';
  end if;

  -- A challenge snapshot that includes a picture path keeps it.
  insert into public.challenges (code, creator_id, snapshot, settings)
  values ('retention-test-code-0000000001', 'a0000000-0000-4000-8000-000000000001',
    '{"version":1,"title":"t","course":"","cards":[],"image_paths":{"x":"a0000000-0000-4000-8000-000000000001/keep-me.jpg"}}'::jsonb,
    '{"mode":"normal","count":1,"timer_seconds":null}');
  if not public.crudd_image_path_in_snapshots('a0000000-0000-4000-8000-000000000001/keep-me.jpg') then
    raise exception 'FAIL: challenge snapshot image not detected';
  end if;

  -- Deleting an image row whose path is in a snapshot is refused by the trigger.
  insert into public.images (id, owner_id, path, width, height) values
    ('a1000000-0000-4000-8000-0000000000f2', 'a0000000-0000-4000-8000-000000000001',
     'a0000000-0000-4000-8000-000000000001/keep-me.jpg', 10, 10);
  begin
    delete from public.images where id = 'a1000000-0000-4000-8000-0000000000f2';
    raise exception 'FAIL: image used by a snapshot was deleted';
  exception when foreign_key_violation then null;
  end;

  -- An image no snapshot uses can be deleted.
  insert into public.images (id, owner_id, path, width, height) values
    ('a1000000-0000-4000-8000-0000000000f3', 'a0000000-0000-4000-8000-000000000001',
     'a0000000-0000-4000-8000-000000000001/disposable.jpg', 10, 10);
  delete from public.images where id = 'a1000000-0000-4000-8000-0000000000f3';
  if exists (select 1 from public.images where id = 'a1000000-0000-4000-8000-0000000000f3') then raise exception 'FAIL: unused image not deleted'; end if;
end $$;
