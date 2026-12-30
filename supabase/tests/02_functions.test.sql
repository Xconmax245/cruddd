-- =====================================================================
-- 02_functions.test.sql
-- Proves the SQL side of the shared rules (BUILD_DIRECTIVE §5, §6, §15):
--  - crudd_grade mirrors src/backend/core/grade.ts: case, spaces, punctuation,
--    quoted forms, alternatives, + and -, 94% typo tolerance, word variants,
--    near-miss words, blanks
--  - Lagos date helpers: Africa/Lagos midnight boundaries, leap day
--  - limits: card field checks, 500-card cap, picture-card rules, mask boxes
--  - attempt override RPC ("I was right") semantics
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Grading: exact match after normalisation, plus 94% typo tolerance
-- ---------------------------------------------------------------------
do $$
begin
  -- Case, spaces, trailing punctuation
  if not public.crudd_grade('  Nephron!! ', 'nephron', array[]::text[]) then raise exception 'FAIL: case/spacing/punctuation'; end if;
  if not public.crudd_grade('NEPHRON.', 'Nephron', array[]::text[]) then raise exception 'FAIL: trailing period'; end if;
  if not public.crudd_grade('left   ventricle', 'Left Ventricle', array[]::text[]) then raise exception 'FAIL: collapsed spaces'; end if;

  -- Alternatives
  if not public.crudd_grade('renal tubule', 'Nephron', array['Renal tubule', 'nephronic unit']) then raise exception 'FAIL: alternative match'; end if;
  if not public.crudd_grade('NEPHRONIC  UNIT?', 'Nephron', array['Renal tubule', 'nephronic unit']) then raise exception 'FAIL: second alternative'; end if;

  -- Meaningful symbols: + and - are kept, not punctuation
  if not public.crudd_grade('na+', 'Na+', array[]::text[]) then raise exception 'FAIL: Na+ exact'; end if;
  if public.crudd_grade('Na', 'Na+', array[]::text[]) then raise exception 'FAIL: Na should not match Na+'; end if;
  if public.crudd_grade('Na+', 'Na', array[]::text[]) then raise exception 'FAIL: Na+ should not match Na'; end if;
  if not public.crudd_grade('Cl-', 'Cl-', array[]::text[]) then raise exception 'FAIL: Cl- exact'; end if;
  if public.crudd_grade('Cl', 'Cl-', array[]::text[]) then raise exception 'FAIL: Cl should not match Cl-'; end if;
  if not public.crudd_grade('k+', 'K+', array[]::text[]) then raise exception 'FAIL: K+'; end if;

  -- Typos at 94%+ similarity and clear word variants are accepted
  if not public.crudd_grade('electrocardiogrom', 'electrocardiogram', array[]::text[]) then raise exception 'FAIL: 94%% typo should match'; end if;
  if not public.crudd_grade('ulna', 'ulnar', array[]::text[]) then raise exception 'FAIL: ulna should match ulnar'; end if;
  if not public.crudd_grade('ulnar', 'ulna', array[]::text[]) then raise exception 'FAIL: ulnar should match ulna'; end if;
  if not public.crudd_grade('nephrons', 'nephron', array[]::text[]) then raise exception 'FAIL: plural should match singular'; end if;
  if not public.crudd_grade('nephron', 'nephrons', array[]::text[]) then raise exception 'FAIL: singular should match plural'; end if;

  -- Dangerous near-misses and short fragments never match
  if public.crudd_grade('ileum', 'ilium', array[]::text[]) then raise exception 'FAIL: ileum matched ilium'; end if;
  if public.crudd_grade('ilium', 'ileum', array[]::text[]) then raise exception 'FAIL: ilium matched ileum'; end if;
  if public.crudd_grade('median', 'medial', array[]::text[]) then raise exception 'FAIL: median matched medial'; end if;
  if public.crudd_grade('car', 'card', array[]::text[]) then raise exception 'FAIL: car matched card'; end if;

  -- Sentence answers accept a meaningful whole phrase inside them (and vice versa)
  if not public.crudd_grade('polyhydroxyl', 'It contains a polyhydroxyl group on the ring.', array[]::text[]) then raise exception 'FAIL: short answer inside sentence'; end if;
  if not public.crudd_grade('a polyhydroxyl group', 'The molecule has a polyhydroxyl group attached.', array[]::text[]) then raise exception 'FAIL: phrase inside sentence'; end if;
  if not public.crudd_grade('It has a polyhydroxyl group.', 'Polyhydroxyl', array[]::text[]) then raise exception 'FAIL: sentence contains short answer'; end if;
  if public.crudd_grade('ileum', 'The ilium is part of the pelvis.', array[]::text[]) then raise exception 'FAIL: sentence matched near-miss word'; end if;
  if public.crudd_grade('the', 'The heart pumps blood around the body.', array[]::text[]) then raise exception 'FAIL: stopword matched sentence'; end if;
  if public.crudd_grade('polyhydroxyl', 'This has a polyhydroxyl group and Na+ ions.', array[]::text[]) then raise exception 'FAIL: sentence with symbol matched loosely'; end if;
  if public.crudd_grade('polyhydroxyl', 'polyhydroxyl group', array[]::text[]) then raise exception 'FAIL: short two-word fragment matched'; end if;

  -- Quotes unified (curly -> straight in candidate and expected)
  if not public.crudd_grade(U&'\201Ccardiac\201D output', '"cardiac" output', array[]::text[]) then raise exception 'FAIL: curly double quotes'; end if;
  if not public.crudd_grade('woman' || U&'\2019' || 's urine', 'woman''s urine', array[]::text[]) then raise exception 'FAIL: curly apostrophe'; end if;

  -- Unicode NFKC + fullwidth characters
  if not public.crudd_grade(U&'\FF2E\FF45\FF50\FF48\FF52\FF4F\FF4E', 'Nephron', array[]::text[]) then raise exception 'FAIL: fullwidth NFKC'; end if;
  if not public.crudd_grade(U&'cafe\0301', U&'caf\00E9', array[]::text[]) then raise exception 'FAIL: combining accent NFKC'; end if;

  -- Interior punctuation and decimals are preserved
  if not public.crudd_grade('pH 7.4', 'pH 7.4', array[]::text[]) then raise exception 'FAIL: decimal kept'; end if;
  if public.crudd_grade('pH 7', 'pH 7.4', array[]::text[]) then raise exception 'FAIL: truncated decimal matched'; end if;

  -- Blanks never match, even against a blank expected answer
  if public.crudd_grade('', 'nephron', array['renal tubule']) then raise exception 'FAIL: empty typed'; end if;
  if public.crudd_grade('   ', 'nephron', array[]::text[]) then raise exception 'FAIL: blank typed'; end if;
  if public.crudd_grade('...', '', array[]::text[]) then raise exception 'FAIL: punctuation-only typed'; end if;
  if public.crudd_grade('x', '', array['', '  ']) then raise exception 'FAIL: blank answers matched'; end if;

  -- Non-breaking and em spaces collapse; en/em dashes unify to hyphen
  if not public.crudd_grade(U&'beta\00A0' || U&'blockers', 'beta blockers', array[]::text[]) then raise exception 'FAIL: NBSP'; end if;
  if not public.crudd_grade(U&'Na\2013' || 'K pump', 'Na-K pump', array[]::text[]) then raise exception 'FAIL: en dash unified'; end if;
  if public.crudd_grade('Na K pump', 'Na-K pump', array[]::text[]) then raise exception 'FAIL: hyphen dropped'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. Lagos date helpers (Africa/Lagos = UTC+1, no DST)
-- ---------------------------------------------------------------------
do $$
begin
  -- 23:30 UTC on 10 Jan is 00:30 on 11 Jan in Lagos.
  if public.lagos_date('2026-01-10T23:30:00Z'::timestamptz) <> date '2026-01-11' then raise exception 'FAIL: lagos_date after midnight'; end if;
  -- 22:59:59 UTC on 10 Jan is still 23:59:59 on 10 Jan in Lagos.
  if public.lagos_date('2026-01-10T22:59:59Z'::timestamptz) <> date '2026-01-10' then raise exception 'FAIL: lagos_date before midnight'; end if;
  -- Lagos day start is 23:00 UTC the previous day.
  if public.lagos_day_start(date '2026-01-11') <> '2026-01-10T23:00:00Z'::timestamptz then raise exception 'FAIL: lagos_day_start'; end if;
  -- Leap day.
  if public.lagos_date('2028-02-28T23:00:00Z'::timestamptz) <> date '2028-02-29' then raise exception 'FAIL: leap day start'; end if;
  if public.lagos_date('2028-02-29T22:59:59Z'::timestamptz) <> date '2028-02-29' then raise exception 'FAIL: leap day end'; end if;
  if public.lagos_date('2028-02-29T23:00:00Z'::timestamptz) <> date '2028-03-01' then raise exception 'FAIL: after leap day'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. Card rules and limits
-- ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('66666666-6666-6666-6666-666666666666', 'limits@example.edu.ng', '{"name":"Limit Tester"}'),
  ('77777777-7777-7777-7777-777777777777', 'other@example.edu.ng', '{"name":"Other Owner"}'),
  ('88888888-8888-8888-8888-888888888888', 'second@example.edu.ng', '{"name":"Second Tester"}');
insert into public.packs (id, owner_id, title) values
  ('eeeeeeee-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'Limits pack');

do $$
begin
  -- Text card requires question and answer.
  begin
    insert into public.cards (pack_id, type, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'text', '', 'A');
    raise exception 'FAIL: empty question accepted';
  exception when check_violation then null;
  end;

  -- Picture card requires an image and cannot be reversible.
  begin
    insert into public.cards (pack_id, type, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'picture', 'Label', 'Heart');
    raise exception 'FAIL: picture card without image accepted';
  exception when check_violation then null;
  end;

  -- Length limits.
  begin
    insert into public.cards (pack_id, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', repeat('q', 501), 'A');
    raise exception 'FAIL: 501-char question accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.cards (pack_id, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'Q', repeat('a', 121));
    raise exception 'FAIL: 121-char answer accepted';
  exception when check_violation then null;
  end;

  -- "|" inside any field is refused (keeps export/import round-trips intact).
  begin
    insert into public.cards (pack_id, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'A | B', 'C');
    raise exception 'FAIL: pipe in question accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.cards (pack_id, question, answer, source) values ('eeeeeeee-0000-0000-0000-000000000001', 'Q', 'A', 'x | y');
    raise exception 'FAIL: pipe in source accepted';
  exception when check_violation then null;
  end;

  -- More than 10 alternatives refused.
  begin
    insert into public.cards (pack_id, question, answer, alternatives)
    values ('eeeeeeee-0000-0000-0000-000000000001', 'Q', 'A', array(select 'alt' || g from generate_series(1, 11) g));
    raise exception 'FAIL: 11 alternatives accepted';
  exception when check_violation then null;
  end;

  -- Exactly at the limits is accepted.
  insert into public.cards (pack_id, question, answer, alternatives, source, topic)
  values ('eeeeeeee-0000-0000-0000-000000000001', repeat('q', 500), repeat('a', 120),
          array(select 'alt' || g from generate_series(1, 10) g), repeat('s', 200), repeat('t', 80));
end $$;

-- Picture card with an image + masks (fractions of image size)
insert into public.images (id, owner_id, path, width, height) values
  ('f0000000-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666',
   '66666666-6666-6666-6666-666666666666/f0000000-0000-0000-0000-000000000001.jpg', 800, 600);
-- Image path must live under the owner's folder.
do $$
begin
  begin
    insert into public.images (owner_id, path, width, height) values
      ('66666666-6666-6666-6666-666666666666', '77777777-7777-7777-7777-777777777777/f0000000-0000-0000-0000-000000000002.jpg', 10, 10);
    raise exception 'FAIL: foreign-folder image path accepted';
  exception when check_violation then null;
  end;
end $$;

insert into public.cards (id, pack_id, type, question, answer, image_id, reversible) values
  ('f1000000-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'picture', 'Name the highlighted structure', 'Left ventricle',
   'f0000000-0000-0000-0000-000000000001', false);

do $$
begin
  -- Picture card cannot be reversible.
  begin
    update public.cards set reversible = true where id = 'f1000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: reversible picture card accepted';
  exception when check_violation then null;
  end;

  -- Mask boxes: one answer per box, inside the image, positive size.
  insert into public.image_masks (card_id, x, y, w, h, answer, position) values
    ('f1000000-0000-0000-0000-000000000001', 0.10, 0.20, 0.30, 0.10, 'Left ventricle', 0),
    ('f1000000-0000-0000-0000-000000000001', 0.50, 0.50, 0.50, 0.50, 'Apex', 1);
  begin
    insert into public.image_masks (card_id, x, y, w, h, answer) values ('f1000000-0000-0000-0000-000000000001', 0.80, 0.20, 0.30, 0.10, 'Outside');
    raise exception 'FAIL: mask outside image accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.image_masks (card_id, x, y, w, h, answer) values ('f1000000-0000-0000-0000-000000000001', 0.10, 0.20, 0, 0.10, 'Zero');
    raise exception 'FAIL: zero-width mask accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.image_masks (card_id, x, y, w, h, answer) values ('f1000000-0000-0000-0000-000000000001', 0.10, 0.20, 0.10, 0.10, '');
    raise exception 'FAIL: mask without answer accepted';
  exception when check_violation then null;
  end;

  -- A card cannot reference another owner's image.
  begin
    insert into public.images (id, owner_id, path, width, height) values
      ('f0000000-0000-0000-0000-000000000003', '77777777-7777-7777-7777-777777777777',
       '77777777-7777-7777-7777-777777777777/f0000000-0000-0000-0000-000000000003.jpg', 100, 100);
    insert into public.cards (pack_id, type, question, answer, image_id) values
      ('eeeeeeee-0000-0000-0000-000000000001', 'picture', 'Q', 'A', 'f0000000-0000-0000-0000-000000000003');
    raise exception 'FAIL: card referencing another owner''s image accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 500 cards per pack cap (the fixture pack already has 2 cards: 1 text + 1 picture)
insert into public.cards (pack_id, question, answer, position)
select 'eeeeeeee-0000-0000-0000-000000000001', 'Q' || g, 'A' || g, g from generate_series(1, 498) g;

do $$
begin
  begin
    insert into public.cards (pack_id, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'One too many', 'A');
    raise exception 'FAIL: 501st card accepted';
  exception when check_violation then null;
  end;
  -- Exactly 500 is fine.
  if (select count(*) from public.cards where pack_id = 'eeeeeeee-0000-0000-0000-000000000001') <> 500 then
    raise exception 'FAIL: expected 500 cards, found %', (select count(*) from public.cards where pack_id = 'eeeeeeee-0000-0000-0000-000000000001');
  end if;
  -- Soft-deleting one frees a slot again; restoring over the cap is refused.
  update public.cards set deleted_at = now() where id = 'f1000000-0000-0000-0000-000000000001';
  insert into public.cards (pack_id, question, answer) values ('eeeeeeee-0000-0000-0000-000000000001', 'Replacement', 'A');
  begin
    update public.cards set deleted_at = null where id = 'f1000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: restoring a deleted card above the cap accepted';
  exception when check_violation then null;
  end;
end $$;

-- ---------------------------------------------------------------------
-- 4. "I was right" override RPC: only flips overridden on own wrong attempt
-- ---------------------------------------------------------------------
insert into public.runs (id, user_id, pack_ref, mode, settings, started_at) values
  ('66000000-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'pack:eeeeeeee-0000-0000-0000-000000000001',
   'normal', '{"mode":"normal","order":"shuffled","count":2,"timer_seconds":null}', '2026-03-01T10:00:00Z');
insert into public.attempts (id, run_id, user_id, card_ref, typed, strict_correct, overridden, confidence, duration_ms, answered_at) values
  ('66000000-0000-0000-0000-0000000000a1', '66000000-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'f1000000-0000-0000-0000-000000000001', 'left ventrical', false, false, 'sure', 1500, '2026-03-01T10:00:05Z'),
  ('66000000-0000-0000-0000-0000000000a2', '66000000-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'f1000000-0000-0000-0000-000000000001', 'Left ventricle', true, false, 'sure', 1200, '2026-03-01T10:00:10Z');
-- Another user's attempt (Bob) for ownership check.
insert into public.runs (id, user_id, pack_ref, mode, settings, started_at) values
  ('66000000-0000-0000-0000-000000000002', '88888888-8888-8888-8888-888888888888', 'pack:eeeeeeee-0000-0000-0000-000000000001', 'normal', '{}', '2026-03-01T10:00:00Z');
insert into public.attempts (id, run_id, user_id, card_ref, typed, strict_correct, overridden, duration_ms, answered_at) values
  ('66000000-0000-0000-0000-0000000000b1', '66000000-0000-0000-0000-000000000002', '88888888-8888-8888-8888-888888888888', 'f1000000-0000-0000-0000-000000000001', 'wrong', false, false, 800, '2026-03-01T10:00:03Z');

do $$
declare
  v public.attempts;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"66666666-6666-6666-6666-666666666666"}', true);
  set local role authenticated;

  -- Override own wrong attempt: strict stays false, overridden becomes true.
  v := public.crudd_set_attempt_override('66000000-0000-0000-0000-0000000000a1');
  if v.strict_correct or not v.overridden then raise exception 'FAIL: override did not store separately'; end if;

  -- A strict-correct attempt cannot be overridden.
  begin
    perform public.crudd_set_attempt_override('66000000-0000-0000-0000-0000000000a2');
    raise exception 'FAIL: overriding a strict-correct attempt succeeded';
  exception when invalid_parameter_value then null;
  end;

  -- Cannot override someone else's attempt.
  begin
    perform public.crudd_set_attempt_override('66000000-0000-0000-0000-0000000000b1');
    raise exception 'FAIL: overriding another user''s attempt succeeded';
  exception when no_data_found then null;
  end;

  -- Attempts are append-only for users: update/delete privileges were revoked.
  begin
    update public.attempts set strict_correct = true where id = '66000000-0000-0000-0000-0000000000a1';
    raise exception 'FAIL: user updated an attempt directly';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.attempts where id = '66000000-0000-0000-0000-0000000000a1';
    raise exception 'FAIL: user deleted an attempt';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

do $$
begin
  if (select overridden from public.attempts where id = '66000000-0000-0000-0000-0000000000b1') then raise exception 'FAIL: Bob''s attempt was overridden by someone else'; end if;
  if (select strict_correct from public.attempts where id = '66000000-0000-0000-0000-0000000000a1') then raise exception 'FAIL: override changed the strict result'; end if;
end $$;
