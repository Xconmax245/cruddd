-- =====================================================================
-- 04_access_codes.test.sql
-- Proves the access-code table is locked down and the admin list RPC is
-- role-gated (owner decision, see DECISIONS.md):
--  - guests and signed-in users cannot read or write access_codes
--  - the admin RPC is refused for anon, students and reviewers
--  - admins can list codes with bound-account and creator details
--  - code hashes must be 64 lowercase hex characters
-- =====================================================================

insert into auth.users (id, email, raw_user_meta_data) values
  ('c1111111-1111-1111-1111-111111111111', 'code-admin@example.edu.ng', '{"name":"Code Admin"}'),
  ('c2222222-2222-2222-2222-222222222222', 'code-student@example.edu.ng', '{"name":"Code Student"}'),
  ('c3333333-3333-3333-3333-333333333333', 'code-reviewer@example.edu.ng', '{"name":"Code Reviewer"}');

update public.profiles set role = 'admin' where id = 'c1111111-1111-1111-1111-111111111111';
update public.profiles set role = 'reviewer' where id = 'c3333333-3333-3333-3333-333333333333';

insert into public.access_codes (id, code_hash, label, created_by, bound_user_id, expires_at, last_used_at) values
  (
    'd1111111-0000-0000-0000-000000000001',
    repeat('a', 64),
    'Code Student',
    'c1111111-1111-1111-1111-111111111111',
    'c2222222-2222-2222-2222-222222222222',
    '2027-01-31T00:00:00Z',
    '2026-12-27T10:00:00Z'
  ),
  (
    'd1111111-0000-0000-0000-000000000002',
    repeat('b', 64),
    'Unused code',
    'c1111111-1111-1111-1111-111111111111',
    null,
    null,
    null
  );

do $$
begin
  -- Guests have no privilege on the table and cannot call the RPC.
  perform public.test_as('anon', null);
  perform public.test_expect_denied('select * from public.access_codes', 'anon reads access codes');
  perform public.test_expect_denied(
    'insert into public.access_codes (code_hash) values (repeat(''c'', 64))',
    'anon inserts access code');
  perform public.test_expect_denied('select * from public.crudd_admin_list_access_codes()', 'anon lists access codes');
  reset role;

  -- Students cannot read or change codes, nor list them.
  perform public.test_as('authenticated', 'c2222222-2222-2222-2222-222222222222');
  perform public.test_expect_denied('select * from public.access_codes', 'student reads access codes');
  perform public.test_expect_denied(
    'update public.access_codes set label = ''hacked''',
    'student updates access codes');
  perform public.test_expect_denied(
    'insert into public.access_codes (code_hash) values (repeat(''d'', 64))',
    'student inserts access code');
  perform public.test_expect_denied('select * from public.crudd_admin_list_access_codes()', 'student lists access codes');
  reset role;

  -- Reviewers are not admins.
  perform public.test_as('authenticated', 'c3333333-3333-3333-3333-333333333333');
  perform public.test_expect_denied('select * from public.access_codes', 'reviewer reads access codes');
  perform public.test_expect_denied('select * from public.crudd_admin_list_access_codes()', 'reviewer lists access codes');
  reset role;

  -- Admins list through the RPC only; direct table reads stay blocked.
  perform public.test_as('authenticated', 'c1111111-1111-1111-1111-111111111111');
  perform public.test_expect_denied('select * from public.access_codes', 'admin direct reads access codes');
  if public.test_count('select * from public.crudd_admin_list_access_codes()') <> 2 then
    raise exception 'FAIL: admin access code list should return 2 rows';
  end if;
  if public.test_count($q$select * from public.crudd_admin_list_access_codes() where label = 'Code Student' and bound_name = 'Code Student' and bound_email = 'code-student@example.edu.ng' and created_by_name = 'Code Admin'$q$) <> 1 then
    raise exception 'FAIL: admin access code list is missing bound/creator details';
  end if;
  reset role;

  -- Hash format is enforced.
  begin
    insert into public.access_codes (code_hash) values ('not-a-hash');
    raise exception 'FAIL: malformed code hash accepted';
  exception when check_violation then null;
  end;
end $$;
