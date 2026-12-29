# CRUDD — Flashcards for the Department

Active-recall flashcard web app for College of Health Sciences students: quick study runs, spaced review, exam countdowns, a shared department library and challenge links. Built with Next.js (App Router), strict TypeScript, Tailwind, Motion, Supabase (Postgres, Auth, Storage, RPC), Zod and Vitest.

- [BUILD_DIRECTIVE.md](./BUILD_DIRECTIVE.md) — behaviour, data, security (authoritative)
- [UI_AND_MOTION_DIRECTIVE.md](./UI_AND_MOTION_DIRECTIVE.md) — appearance and motion
- [DECISIONS.md](./DECISIONS.md) — choices not covered by the specs
- [API.md](./docs/API.md) — route contract for the UI layer

## Backend layout

| Path | What it is |
| --- | --- |
| `supabase/migrations/` | All schema changes as ordered SQL migrations (0001–0009) |
| `supabase/tests/` | SQL test suite for RLS, roles and server functions (run against a real Postgres) |
| `src/backend/core/` | Dependency-free shared logic: grading, scheduling, paste/export, progress, run engine, images, validation |
| `src/backend/server/` | Server-only helpers: Supabase clients, auth/role guards, rate limiting, sync engine |
| `src/app/api/` | Route handlers (see `docs/API.md`) |
| `tests/unit/` | Vitest unit tests for the shared logic |
| `scripts/` | First-admin SQL, content import, SQL test runner |

## 1. Setup

Requirements: Node 20.19+ (or 22.13+), a Supabase project (free tier), and (for database tests) Postgres or Docker.

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev
```

### Environment variables

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `.env.local` | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `.env.local` | Public anon key; safe in the browser |
| `SUPABASE_SERVICE_ROLE_KEY` | `.env.local`, Vercel env | **Server only.** Never prefix with `NEXT_PUBLIC_`, never import in client components |
| `SUPABASE_IMAGES_BUCKET` | optional | Defaults to `images` |
| `CRUDD_SITE_URL` | optional | Public URL used in messages/links (e.g. `https://crudd.vercel.app`) |

Without the env vars, the pure core modules still work (guest mode in the browser, unit tests); API routes return `503 SERVICE_UNAVAILABLE`.

### Supabase Auth settings (required)

In **Authentication → Providers → Email**:

- Enable **Email** provider.
- Turn **Confirm email** OFF (BUILD_DIRECTIVE §3: no email confirmation step).
- Leave the built-in "Reset password" template unused; there is no self-service email reset. Forgotten passwords are handled by an admin (see below).

## 2. Migrations

All schema changes are SQL migrations in `supabase/migrations/`, applied in order:

| File | Contents |
| --- | --- |
| `0001_foundation.sql` | Enums, `updated_at` trigger, Lagos date helpers, shared SQL grading functions (`crudd_norm_answer`, `crudd_grade`), random token helper |
| `0002_profiles_roles.sql` | `profiles`, role helpers, sign-up trigger, guard trigger, last-admin protection, admin RPCs |
| `0003_packs_cards_images.sql` | `packs`, `cards`, `images`, `image_masks`, limits (500 cards), owner-only RLS |
| `0004_library_submissions_reports.sql` | `library_packs`, `library_versions`, `submissions`, `reports`, submit/review/resolve RPCs |
| `0005_challenges.sql` | `challenges`, `challenge_attempts`, freeze/create/get/submit/revoke RPCs, answer hiding, first-attempt-only, image retention |
| `0006_runs_attempts_review.sql` | `runs`, `attempts`, `review_state`, owner-only RLS |
| `0007_exams_feedback_rate_limits_sync.sql` | `exams`, `feedback`, `rate_limits`, `sync_receipts`, `sample_contents`, exam plan RPC, rate-limit RPC, sample RPC |
| `0008_storage.sql` | Private `images` bucket (1 MB cap, JPG/PNG/WebP only) and owner-only storage policies |
| `0009_attempt_override_rpc.sql` | "I was right" override RPC, read-only attempts hardening |
| `0010_typo_tolerant_grading.sql` | Owner-requested 94% typo tolerance and word-variant matching in `crudd_grade` |
| `0011_access_codes.sql` | Owner-requested access codes: hashed codes, expiry/revocation, single-account binding, RLS lockdown, admin list RPC |

**Via the Supabase CLI (recommended)**

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push          # applies supabase/migrations/*.sql in order
```

**Via the SQL editor**

Open `supabase/migrations/` in order in the Supabase Dashboard → SQL Editor and run each file once.

> The migrations create the private `images` bucket and its policies in `storage`. On a self-hosted Postgres without the `storage` schema, `0008_storage.sql` cannot run (everything else can).

## 3. First admin

There is **no public admin sign-up**. Sign-up always creates a `student` profile regardless of any metadata sent to the API.

1. In Supabase Dashboard → **Authentication → Users → Add user**, create the admin's email + password and tick **Auto Confirm User** (email confirmation is off).
2. Promote that user to admin by SQL (also in `scripts/0001_set_admin.sql`):

```sql
update public.profiles p
   set role = 'admin'
  from auth.users u
 where u.id = p.id
   and u.email = 'admin@example.edu.ng';
```

3. Further roles (student, reviewer, admin) are granted by an admin from the Admin → Users screen (`PATCH /api/admin/users`).
4. Once signed in as admin, open the **user menu → Admin: access codes** (or **More → Access codes** on mobile) to generate codes for students.

Safety rules enforced in SQL and in the API:

- Users cannot edit their own role, disabled flag or must-change-password flag (trigger + column privilege + route checks).
- Disabled accounts lose all server access: every API guard rejects them, every RLS policy requires an active, non-disabled profile, and disabling revokes their live sessions.
- The last admin cannot be demoted or disabled.

## 3b. Access codes (owner-requested sign-up / sign-in method)

Owner override of `BUILD_DIRECTIVE` §1/§3 "no invite codes" (see `DECISIONS.md`). Admins generate single-account codes from **Admin → Access codes** (`src/components/screens/admin-access-codes-screen.tsx`, `/api/admin/access-codes`):

- Each code is stored only as a SHA-256 hash; the plaintext (`XXXX-XXXX`, unambiguous alphabet) is shown **once** at creation.
- A code can have an optional expiry (1–365 days) and can be revoked at any time.
- **Sign up** requires only name, email and password. An access code is optional; when supplied, it is validated and bound to the new account atomically.
- **Code sign-in**: on the sign-in screen, the **Code** tab takes just the code. A bound code signs the account back in (server-issued magic-link session); an unused code asks for a name and creates the account with the code as its credential.
- Codes are rate-limited per IP and per code hash. Disabled accounts are refused even with a valid code.
- Clients can never read or write `access_codes` directly (forced RLS, no policies, no grants); the admin list goes through the role-checked `crudd_admin_list_access_codes` RPC.

## 4. Password reset (admin-issued temporary password)

1. The user asks an admin.
2. The admin calls `POST /api/admin/users` with `{ "user_id": "..." }`. The server generates a one-time temporary password (16 chars, unambiguous alphabet), sets it through the Supabase Admin API, and sets `profiles.must_change_password = true`. The password is returned **once** in the response for the admin to share privately.
3. The user logs in with the temporary password. Every guarded API route refuses them with `403 PASSWORD_CHANGE_REQUIRED` until they call `POST /api/auth/password` with the current (temporary) password and a new password (8+ chars). The flag is cleared on success.

## 5. Admin content: sample pack and library packs

The sample pack uses **only content supplied by the owner** (BUILD_DIRECTIVE §13) — no placeholder or invented medical content is bundled.

```bash
# 1. Import the owner-supplied sample pack into the server (requires an admin account)
CRUDD_ADMIN_EMAIL=admin@example.edu.ng CRUDD_ADMIN_PASSWORD='...' \
  npx tsx scripts/import-content.ts --kind sample_pack --file path/to/sample-pack.json

# 2. Or import a full pack directly as an approved library pack
CRUDD_ADMIN_EMAIL=... CRUDD_ADMIN_PASSWORD='...' \
  npx tsx scripts/import-content.ts --kind admin_pack --file path/to/pack.json
```

The JSON shape is in `docs/API.md` (`POST /api/admin/library`). Signed-in students can save the sample with `POST /api/sample`; guests use the device copy.

## 6. Tests

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # eslint
npm run test          # Vitest unit tests (grading, paste/import, scheduling, progress, run engine)
npm run build         # production build

# Database tests (RLS, roles, RPCs) against a real Postgres — see scripts/test-db.sh
bash scripts/test-db.sh            # uses Docker (postgres:17) if available
# or: DATABASE_URL=postgres://... bash scripts/test-db.sh
```

What the automated tests prove (BUILD_DIRECTIVE §15):

- Users cannot read or change each other's private data or raise their own role (`supabase/tests/01_security.test.sql`)
- Guests cannot reach progress, sharing or admin data (`01_security.test.sql`)
- Grading handles case, spaces, punctuation, alternatives, `+` and `-`, 94% typo tolerance, word variants like ulna/ulnar, and near-miss guards (`tests/unit/grade.test.ts` and the SQL mirror in `02_functions.test.sql`)
- Import handles empty fields, bad lines and round-trips (`tests/unit/paste.test.ts`)
- Scheduling works across Lagos midnight (`tests/unit/scheduling.test.ts` and `02_functions.test.sql`)
- Syncing twice creates no duplicates (`tests/unit/sync.test.ts` with an in-memory store; `03_workflows.test.sql` against Postgres)

Core browser flows (guest study, sign-up with import, submit and approve, challenge, password reset) are covered at the API level by `supabase/tests/03_workflows.test.sql`; browser E2E (Playwright) belongs to the UI layer.

## 7. Deployment (Vercel Hobby)

1. Push the repo to GitHub and import it in Vercel (framework: Next.js, build `npm run build`).
2. Add environment variables in Vercel → Settings → Environment Variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (Production + Preview; server only)
   - `CRUDD_SITE_URL` (your `https://<app>.vercel.app`)
3. Apply migrations to the production Supabase project (`npx supabase db push`).
4. In Supabase → Authentication → URL Configuration set the Site URL to the Vercel URL. (No email links are used, so redirect URLs are not required.)
5. Deploy. Verify with `GET https://<app>.vercel.app/api/health` → `{ "ok": true }`.

### Supabase free-tier inactivity pause

Supabase free projects pause after **7 days without activity**, which makes the API return errors until the project is resumed.

- Resume: Supabase Dashboard → Project → **Restore** (takes a minute or two).
- Avoid it: any request counts as activity. The app's own traffic (sign-ins, syncs, library reads) is usually enough during term.
- Optional keep-alive: a free scheduled job (e.g. GitHub Actions cron or cron-job.org) calling `GET <NEXT_PUBLIC_SUPABASE_URL>/auth/v1/health` with the anon key once a day keeps the project active. See `.github/workflows/keepalive.yml` (disabled until you add the repo variables).

## 8. Security notes

- **RLS on every table**, forced (`force row level security`), with no `anon` grants on data tables. Guests never talk to Supabase; they are device-only.
  - **Exception (2026-12-29): public pack page `/p/{libraryPackId}`.** A server-rendered public page reads only the current approved, non-hidden library version (title, course, description, cards) through the server-only loader after explicit hidden/version checks. RLS and permissions are unchanged; private packs, pending/rejected submissions, submitter emails and other user data are never exposed. Guests study with the device-local guest flow and public runs are never synced or ranked. Picture cards use short-lived signed URLs. See `DECISIONS.md`.
- **Writes that need judgement go through SECURITY DEFINER RPCs** with explicit role checks: submit/approve/reject, report/resolve, challenge create/grade/revoke, admin role changes, temporary-password flag, rate limits.
- **Server routes use the service role key only after `requireAuth`/`requireRoleAuth`**, which verify the bearer token with Supabase Auth, load the profile, and reject disabled or password-change-pending accounts.
- **Grading is server-authoritative** for challenges (SQL `crudd_grade`, updated by `0010_typo_tolerant_grading.sql`) and for synced attempts whenever trusted card content exists; the TypeScript `gradeCard` mirrors the same rules for instant device feedback.
- **Rate limits** for sign-up, login, password change, admin reset, submissions, feedback, reports, challenges, sync and image uploads. Two layers: in-process sliding window + Postgres `crudd_rate_limit_hit` so limits hold across serverless instances. Keys are SHA-256 hashed (no raw emails/IPs stored).
- **Uploads**: only JPG/PNG/WebP by magic-number sniffing, 1 MB hard cap at the bucket and in the route, private bucket, owner-folder-only storage policies; images referenced by any submission/library/challenge snapshot cannot be deleted.
- **User text is rendered as plain text by the UI**; the API never returns HTML.

## 9. Decisions worth knowing

See [DECISIONS.md](./DECISIONS.md) for the full list. Highlights:

- Library snapshots freeze **text cards**; picture cards stay private (images are never copied into snapshots, only referenced for retention).
- Challenge answers are never sent to a signed-in user until their own run is graded.
- A pack can have only one pending submission at a time; identical content is idempotent.
- Scoreboards are personal only.
- Streak is computed from stored answers, never synced as a number.
