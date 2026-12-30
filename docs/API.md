# CRUDD API contract

All API routes live under `src/app/api/**` and speak JSON. They are for **signed-in** users only; guests are device-only (IndexedDB/localStorage) and never call these routes.

**Public page exception (2026-12-29):** `/p/{libraryPackId}` is a server-rendered page (not a JSON API route) for one approved, non-hidden library pack. It reads only that pack's current approved version through `src/backend/server/public-pack.ts`, with no RLS changes and no submitter/user data. Guests study the returned snapshot with the device-local guest flow; nothing is synced or ranked. Invalid or hidden packs render not found.

## Conventions

- **Auth**: `Authorization: Bearer <supabase access_token>`. Get the token from the Supabase JS client (`supabase.auth.getSession()`), configured with `getBrowserAuthConfig()` from `src/backend/server/supabase.ts` (URL + anon key are `NEXT_PUBLIC_*`).
- **Errors** (non-2xx):
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Human readable.", "details": [{ "path": "title", "message": "Title is required." }] } }
  ```
  Codes: `BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` / `ACCOUNT_DISABLED` / `PASSWORD_CHANGE_REQUIRED` (403), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `VALIDATION_ERROR` (422), `RATE_LIMITED` (429, with `Retry-After`), `INTERNAL_ERROR` (500), `SERVICE_UNAVAILABLE` (503).
- **`403 PASSWORD_CHANGE_REQUIRED`**: the user was issued a temporary password. The UI must route them to the change-password screen; only `POST /api/auth/password` (and `GET /api/auth/me`) work until it succeeds.
- All responses are `Cache-Control: no-store`.

## Shared pure logic (import from `@/backend/core/*`)

The UI should use these for instant feedback and guest mode; the server uses the same rules.

| Module | Exports |
| --- | --- |
| `core/types` | `LIMITS`, `Role`, `CardFields`, `RunSettings`, `LibrarySnapshot`, `ChallengeSnapshot` … |
| `core/grade` | `normalizeAnswer`, `gradeAnswer`, `gradeCard`, `effectiveCorrect`, `scoreCounts` |
| `core/paste` | `parsePaste`, `exportCards`, `formatCardLine`, `AI_PROMPT`, `HEADER_ROW`, `PICTURE_EXCLUDED_NOTICE`, `validateCardFields`, `findDuplicateGroups`, `splitAlternatives`, `joinAlternatives` |
| `core/scheduling` | `applyReviewEvent`, `replayReviewEvents`, `isDue`, `isEligibleNextRun` |
| `core/study` | `eligibleForMode`, `orderBucket`, `orderCardsByPriority`, `shuffle`, `selectRunCards`, `effectiveOrder`, `isValidTimerSeconds`, `remainingMs`, `isTimedOut` |
| `core/run-engine` | `createRunState`, `submitCurrent`, `overrideCurrent`, `nextCard`, `summariseRun`, `buildRetryRun`, `resumeRunState`, `gradeChallengeAttempt`, `rankChallengeAttempts` |
| `core/progress` | `computeScoreboard`, `computeWeakTopics`, `computeStreak`, `computeExamPlan` |
| `core/dates` | `lagosDateOf`, `lagosDayRange`, `addDays`, `diffDays`, `isIsoDate` |
| `core/images` | `compressImageInBrowser`, `boxFromPoints`, `clampBox`, `validateImageUpload`, `PATIENT_IMAGE_WARNING`, `sniffImageKind` |
| `core/validation` | Zod schemas for every input (form validation matches the server exactly) |

---

## Auth & profile

### `POST /api/auth/signup`
Body: `{ name, email, password, access_code? }` (password 8+; `access_code` is optional, and if supplied must be a valid unused admin-issued code). Rate-limited per IP (5/h), email (3/h), and supplied code hash.
`201`: `{ user: { id, email, name }, session: { access_token, refresh_token, expires_at }, needsEmailConfirmation: false }`. The code is bound atomically.
`401 INVALID_ACCESS_CODE` missing/expired/revoked/already-used code. `409 CONFLICT` email already registered.
If the Supabase project still has email confirmation on: `201 { user: null, session: null, needsEmailConfirmation: true }` → tell the user to confirm their email.

### `POST /api/auth/access-code`
Body: `{ code, name? }`. Rate-limited per IP and code hash.
Unused code without a name → `200 { state: "name_required" }`; with a name → creates the account (name as profile name) and binds the code: `201 { session, user, profile, must_change_password }`.
Bound code → signs into that account: `200 { session, user, profile, must_change_password }`.
`401 INVALID_ACCESS_CODE` invalid/expired/revoked; `403 ACCOUNT_DISABLED`.

### `POST /api/auth/login`
Body: `{ email, password }`. Rate-limited per IP and email.
`200`: `{ session, user, profile: { id, name, role, disabled, must_change_password, created_at }, must_change_password }`.
If `must_change_password` is true, route to change password.
`401` wrong credentials (generic). `403 ACCOUNT_DISABLED` disabled account.

### `GET /api/auth/me`
`200`: `{ user, profile, must_change_password }`. Works while a password change is pending.

### `POST /api/auth/password`
Body: `{ current_password, new_password }` (new 8+, different). Works while `must_change_password` is set; clears it. Rate-limited.
`200`: `{ ok: true, must_change_password: false }`. `403` wrong current password.

### `POST /api/auth/refresh`
Body: `{ refresh_token }`. Exchanges the stored refresh token for a fresh session; the UI calls this automatically when its access token expires. Rate-limited per IP.
`200`: `{ session: { access_token, refresh_token, expires_at } }`. `401 UNAUTHENTICATED` when the refresh token is invalid/revoked or the account is disabled (the session is revoked).

### `POST /api/auth/logout`
Revokes this device's session. `200 { ok: true }`.

### `POST /api/auth/forgot-password`
Body: `{ email }`. Always `202` with a message telling the user to ask an admin for a temporary password (no self-service reset).

### `GET /api/profile` · `PATCH /api/profile`
`PATCH` body: `{ name }`. Only the name can change. `200 { profile }`.

---

## Packs, cards, images

### `GET /api/packs` → `{ packs: [{ id, title, course, description, updated_at }] }`

### `POST /api/packs`
Body: `{ id?, title, course?, description?, updated_at? }`. Without `id` creates. With `id`: creates or updates; **newest edit wins** — a stale edit returns `200 { pack: null, stale: true }`.
`201 { pack }` or `200 { pack }` / `{ pack: null, stale: true }`.

### `GET /api/packs/[id]`
`{ pack, cards, masks, images: [{ id, url }] }` — live (non-deleted) cards ordered by `position`, all mask boxes (x/y/w/h as 0..1 numbers) and image URLs (`/api/images/[id]`).

### `PATCH /api/packs/[id]` · `DELETE /api/packs/[id]`
PATCH body `{ title, course?, description?, updated_at? }`. DELETE is a soft delete. `200`.

### `POST /api/cards`
Body: `{ id?, pack_id, type: "text" | "picture", question, answer, alternatives?, source?, topic?, reversible?, image_id?, position?, updated_at? }`.
Rules: question ≤ 500, answer ≤ 120, no `|` in any field, picture cards need `image_id` and cannot be reversible, max 500 cards per pack, max 10 alternatives. `201/200 { card }` or `{ card: null, stale: true }`.

### `POST /api/cards/bulk`
Body: `{ pack_id, cards: [{ id, ...card fields }], deleted_card_ids?: uuid[] }` (max 500 cards, max 1 MB). Saves a pack's cards in one request: upserts each card under the same validation, newest-edit-wins and 500-card cap rules as `POST /api/cards`, then soft-deletes any listed cards in that pack. `200 { saved, stale, deleted }`.

### `PATCH /api/cards/[id]` · `DELETE /api/cards/[id]`
Same fields minus `pack_id`. `DELETE` soft-deletes.

### `GET /api/cards/[id]/masks` · `PUT /api/cards/[id]/masks`
PUT body: `{ masks: [{ x, y, w, h, answer }] }` — replaces all boxes. x/y/w/h are fractions of image size (0..1) and must stay inside the image; one answer per box (≤ 120 chars).
`200 { masks: [{ id, card_id, x, y, w, h, answer, position }] }`.

### `POST /api/images`
`multipart/form-data` with field `file`. JPG/PNG/WebP only (detected by bytes), ≤ 1 MB after browser compression (aim ~200 KB with `compressImageInBrowser`). Show `PATIENT_IMAGE_WARNING` (`core/images`) before upload.
`201 { image: { id, path, width, height }, compressed_warning }`. Attach `image.id` as a picture card's `image_id`.

### `GET /api/images/[id]`
`200 { image: { id, url, expires_in } }` — short-lived signed URL for the owner. Picture card URLs from `GET /api/packs/[id]` redirect/serve via this route.

### `DELETE /api/images/[id]`
Only if no submission/library/challenge snapshot uses it; otherwise `409 CONFLICT`.

---

## Study: sync, progress, exams

### `POST /api/sync` — offline queue upload (idempotent)
Body (`syncRequestSchema`):
```json
{
  "sync_id": "<uuid per batch attempt>",
  "packs": [{ "id": "<uuid>", "title": "…", "course": "", "description": "", "updated_at": "<iso>" }],
  "cards": [{ "id": "<uuid>", "pack_id": "<uuid>", "type": "text", "question": "…", "answer": "…", "alternatives": [], "source": "", "topic": "", "reversible": false, "image_id": null, "updated_at": "<iso>" }],
  "images": [{ "id": "<uuid>", "path": "<owner_id>/<image_id>.jpg", "width": 800, "height": 600 }],
  "masks": [{ "id": "<uuid>", "card_id": "<uuid>", "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.1, "answer": "…" }],
  "deleted_card_ids": ["<uuid>"], "deleted_pack_ids": ["<uuid>"],
  "runs": [{ "id": "<uuid>", "pack_ref": "pack:<uuid>" | "lib:<uuid>", "mode": "normal", "settings": { "mode": "normal", "order": "shuffled", "count": 20, "timer_seconds": null }, "started_at": "<iso>", "finished_at": "<iso>|null" }],
  "attempts": [{ "id": "<uuid>", "run_id": "<uuid>", "card_ref": "<card id>", "typed": "…", "overridden": false, "confidence": "sure" | "guessing" | null, "duration_ms": 4200, "answered_at": "<iso>", "card": { "question": "…", "answer": "…", "alternatives": [], "source": "", "topic": "", "type": "text", "reversible": false } }],
  "review_events": []
}
```
- Put **everything un-synced on the device** in one batch with a fresh `sync_id`. Retrying the same `sync_id` returns `replayed: true` with the first result and changes nothing. Re-sending the same rows in a new batch is also safe (dedupe by client uuid).
- Attempts are **never discarded**; the server re-grades them when it has trusted card content (private cards in DB, library snapshot, text card payload) and returns the accepted counts.
- `review_state` is derived on the server from newly accepted attempts (Lagos dates), never from client numbers.
- `200`: `{ synced: true, sync_id, packs: { accepted, stale, rejected }, cards: {...}, images: { accepted }, masks: { accepted }, runs: { accepted }, attempts: { accepted, duplicates, rejected }, review_state_updated, deleted_cards, deleted_packs, server_time, replayed? }`.

### `GET /api/progress/scoreboard`
`{ scoreboard: { runs, cardsAnswered, strictCorrect, overriddenCorrect, accuracy, strictAccuracy, bestRunPerPack: [{ pack_ref, run_id, strictCorrect, overriddenCorrect, answered, durationMs }] } }`.

### `GET /api/progress/history?limit=30&before=<iso>`
`{ history: [{ run_id, pack_ref, pack_title, mode, strict_score, overridden_score, answered, card_count, strict_accuracy, overridden_accuracy, duration_ms, started_at, finished_at, completed }], has_more, next_before }`.

### `GET /api/progress/topics`
`{ topics: [{ topic, attempts, strictCorrect, overriddenCorrect, accuracy }] }` — accuracy over the last 20 attempts per topic, only topics with ≥ 5 attempts, weakest first.

### `GET /api/progress/streak`
`{ today, current, longest, lastActive, activeDates: ["YYYY-MM-DD"] }` — Lagos dates from stored attempts.

### `GET /api/progress/mistakes`
`{ mistakes: [{ card_ref, stage, due_on, correct_days, days_correct_since_miss, last_miss_at, last_correct_at, card: { question, answer, source, topic, type, image_id, pack_id } | null }] }`.

### `POST /api/progress/priority`
Body `{ pack_ref: "pack:<id>" | "lib:<id>", mode?: "normal" | "reverse" }`.
`{ pack_ref, day, ordered: ["<card_ref>", …] }` — sure-but-wrong → other mistakes → due → new → rest. Guests always shuffle on the device (`effectiveOrder("priority", false) === "shuffled"`).

### `GET /api/exams` · `POST /api/exams`
POST body `{ id?, name, date: "YYYY-MM-DD", pack_refs: ["pack:<id>" | "lib:<id>"] }`.
GET returns `{ exams: [{ id, name, date, pack_refs, created_at, updated_at, archived_at, plan }] }` where `plan = { days_left, archived, total_cards, remaining, due_count, unseen_since_created, daily_target, warn_high_daily, completed_today, remaining_today }`.

### `GET|PATCH|DELETE|POST /api/exams/[id]`
GET → `{ exam, plan }`. PATCH edits. DELETE removes. POST archives (`{ exam: { id, archived_at } }`).

---

## Library, submissions, reports

### `GET /api/library?q=&course=&topic=&limit=30&offset=0`
`{ library: [{ library_pack_id, current_version_id, title, course, description, card_count, topics, updated_at }], total, limit, offset }`. Search matches title, course and topics.

### `GET /api/library/[id]`
`{ library_pack_id, version_id, pack_ref: "lib:<id>", approved_at, snapshot }` — `snapshot.cards[i] = { id, type, question, answer, alternatives, source, topic, reversible, image_id, image_path }`. The `id` is the stable card ref for runs/attempts.

### `POST /api/library/[id]/copy`
Body `{ title?, new_pack_id? }` → `201 { pack_id, card_count }` or `200 { pack_id, already_copied: true }`.

### `GET /api/submissions?scope=mine|queue|all&status=pending`
- `mine` (default): `{ role, is_reviewer, submissions: [{ id, pack_id, status, reason, note, reviewed_at, created_at, content_hash, library: { library_pack_id, current_version_id, hidden } | null }] }`.
- `queue` / `all` (reviewer+): legacy submission history for compatibility (`{ submissions: [{ …, snapshot, submitted_by_name }] }`). New publishing is instant, so normal operation never creates pending submissions.

### `POST /api/submissions`
Body `{ pack_id, note? }`. Publishes the pack to the library immediately: snapshots the text cards frozen, records an approved submission attributed to the author, and creates/updates the live library version in one transaction. Identical content is idempotent (returns the existing approved submission).
`201 { submission }` with `status: "approved"`. Errors: `422` empty pack or over 500 cards.

### `PATCH /api/submissions/[id]`
Withdraw your own legacy pending submission. `200 { submission }`.

### `POST /api/submissions/[id]/review` (reviewer+)
Legacy compatibility endpoint. Body `{ decision: "approved" | "rejected", reason? }` (reason required for rejection). Approving publishes immediately and self-approval is allowed; the old live version is kept as history.
`200 { submission }`.

### `GET /api/reports?status=open|resolved|dismissed` (reviewer) or `?scope=mine`
Reviewers: `{ reports: [{ id, card_ref, reporter_id, reason, note, status, resolved_by, resolved_at, resolution_note, created_at, library_pack_id, pack_title, card }] }`. Students: their own reports.

### `POST /api/reports`
Body `{ card_ref, reason, note? }` — `card_ref` is a library snapshot card id (`"<source_pack_id>:<card_id>"`). `201 { report }`.

### `POST /api/reports/[id]/resolve` (reviewer+)
Body `{ status: "resolved" | "dismissed", note? }`. `200 { report }`.

---

## Challenges

### `GET /api/challenges`
`{ challenges: [{ code, title, course, card_count, settings, revoked, created_at }] }` — challenges you created.

### `POST /api/challenges`
Body: `{ pack_ref?: "pack:<id>" | "lib:<id>", settings: { mode, count, timer_seconds, card_ids? } }`.
`201 { challenge: { code, title, course, card_count, settings, revoked, created_at }, notice }`. Show `notice`: anyone signed in with the link can see the cards, and the creator must finish their run first.

### `GET /api/challenges/[code]`
`state`: `"ready" | "not_ready" | "revoked" | "not_found"`.
- `ready`: `{ state, code, title, course, settings, is_creator, creator_done, revoked, created_at, cards: [{ id, type, prompt, question, answer, alternatives, source, topic, image_id, image_url }], my_attempt, leaderboard }`. Before you attempt: `prompt` is what to ask, `answer`/`alternatives` are `null`/`[]`. After you attempt: full card + `my_attempt`.
- `not_ready`: the creator has not finished their run.
- `revoked`: the creator revoked the link.

### `POST /api/challenges/[code]/attempt`
Body `{ id, code, answers: { [cardId]: typed }, item_ms?: { [cardId]: ms }, duration_ms }`.
Server grades (no override), first attempt only (idempotent by `id`).
`201 { attempt: { id, score, total, duration_ms, created_at }, idempotent, review: [{ card_ref, typed, strict_correct, timed_out, question, answer, alternatives, source }], leaderboard }`. `409` already attempted. Answers appear in `review` only now.

### `PATCH /api/challenges/[code]`
Body `{ revoked: true }` — creator only. `200 { revoked: true, code }`.

---

## Feedback & admin

### `GET /api/feedback` · `POST /api/feedback`
POST body `{ message }` (5–2000 chars, rate-limited). `201 { feedback }`.

### `GET /api/admin/users` (admin)
`{ users: [{ id, name, email, role, disabled, must_change_password, created_at, last_sign_in_at }] }`.

### `PATCH /api/admin/users` (admin)
Body `{ user_id, role?, disabled? }`. Last admin cannot be demoted/disabled; you cannot change your own role or disable yourself. `200 { profile }`.

### `POST /api/admin/users` (admin)
Body `{ user_id }` → issues a one-time temporary password. `201 { user_id, temporary_password, must_change_password, notice }`. Show it once to the admin; the user must change it at next login.

### `GET /api/admin/library` · `PATCH` · `DELETE` · `POST` (admin)
- GET: `{ library: [{ id, source_pack_id, current_version_id, hidden, created_at, updated_at, title, course, card_count }] }`.
- PATCH body `{ library_pack_id, hidden }` → hide/show.
- DELETE `?id=<library_pack_id>` → remove from the library.
- POST body `{ kind: "sample_pack" | "admin_pack", payload: { key?, title, course?, description?, cards: [{ question, answer, alternatives?, source?, topic?, reversible? }] } }` → import owner-supplied content.

### `GET|PATCH /api/admin/feedback` (admin)
GET: `{ feedback: [{ id, user_id, message, status, created_at }] }`. PATCH body `{ id, status: "new" | "read" | "closed" }`.

### `GET|POST|PATCH /api/admin/access-codes` (admin)
- GET: `{ codes: [{ id, label, created_at, expires_at, revoked_at, bound_user_id, bound_name, bound_email, last_used_at }] }` (via the role-checked `crudd_admin_list_access_codes` RPC; hashes are never returned).
- POST body `{ label?, expires_in_days?: number | null }` → creates a code. `201 { code: "XXXX-XXXX", access_code }` — the plaintext is shown **once**; only its SHA-256 hash is stored.
- PATCH body `{ id }` → revokes a code (`revoked_at` set). `200 { access_code }`; revoking twice is idempotent.

### `POST /api/sample`
Saves the imported sample pack into your private packs (idempotent). `201 { pack_id, pack_ref }`. `404` if no sample has been imported yet.

### `GET /api/health`
`{ ok: true, service: "crudd", env_configured }` — no auth.
