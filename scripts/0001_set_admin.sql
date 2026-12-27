-- First admin setup (BUILD_DIRECTIVE §3 & §15).
--
-- Step 1: In Supabase Dashboard > Authentication > Users > Add user, create
--         the admin's email + password and tick "Auto Confirm User".
-- Step 2: Replace the email below and run this statement in the SQL Editor.
--
-- This SQL step is the only way to create the first admin. There is no public
-- admin sign-up and sign-up metadata can never set a role.

update public.profiles p
   set role = 'admin'
  from auth.users u
 where u.id = p.id
   and u.email = 'admin@example.edu.ng';

-- Verify:
-- select p.id, p.name, u.email, p.role, p.disabled from public.profiles p
--   join auth.users u on u.id = p.id where p.role = 'admin';
