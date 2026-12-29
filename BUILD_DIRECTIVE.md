# BUILD DIRECTIVE: DEPARTMENT FLASHCARD APP "CRUDD"

=== 0. WORKING RULES ===
- Read this whole file, the UI spec and the motion directive before writing code.
- This file decides behaviour, data and security. The UI and motion files decide appearance. Report any conflict.
- Everything ships in one release, built in the phase order in section 14.
- No mock data, fake statistics, placeholder screens, dead buttons or TODO stubs.
- After each phase run typecheck, lint, tests and a production build, report results, then continue.
- Ask before adding a paid service, running a destructive migration or changing scope.
- Keep a DECISIONS.md for any choice not covered here.

=== 1. CONTEXT ===
Users are College of Health Sciences students in one department in Nigeria. They have heavy workloads, little time, mostly phones, and sometimes poor or costly data. The builder is one person on free tiers.
Purpose: turn course material into quick active-recall runs, show what to study next, and let classmates share good packs.
Priorities, in order: correct answers and data, speed, simplicity, delight.
Not included: built-in AI, patient/monitor feature, chat, payments, Google sign-in, invite codes.

=== 2. STACK ===
- Latest stable, patched Next.js (App Router), strict TypeScript, Tailwind, Motion (Framer Motion)
- Supabase free tier: Postgres, Auth, Storage, RPC
- Hosting: Vercel Hobby or Cloudflare
- IndexedDB plus a service worker
- Zod for validation, Vitest for unit tests, Playwright for core flows
- All schema changes as SQL migrations in the repo
- Env: public Supabase URL and anon key; service role key on the server only

=== 3. ROLES AND ACCESS ===
GUEST: create, edit, paste, export and study private packs (timer, typed answers, picture cards, reverse mode), plus the sample pack. Data stays on the device; say so clearly.
STUDENT: all guest features, synced, plus progress and sharing.
REVIEWER: student plus approving submissions and resolving reports.
ADMIN: reviewer plus managing library packs, feedback, users and roles.

- Supabase email and password, email confirmation off. Sign-up asks name, email, password (8+ characters).
- Forgotten password: user contacts an admin, who issues a one-time temporary password through a server route. User must change it at next login.
- First admin is set by a documented SQL step. No public admin sign-up.
- Users cannot edit their own role, disabled flag or must-change-password flag.
- Disabled accounts lose all server access.
- The last admin cannot be demoted or disabled.
- Rate-limit sign-up, login, reset, submissions and feedback.
- On sign-up, offer to import guest data once. Import must be safe to retry.
- A locked feature explains why, prompts sign-up, then returns the user to it.

=== 4. PACKS AND CARDS ===
Pack: title (required), course, description.
Card: type (text or picture), question, answer, alternatives, source, topic, reversible (default off).
Limits: question 500 characters, answer 120, 500 cards per pack.
Create, edit, delete with confirmation. Warn on duplicate questions.

Paste import, one card per line:
question | answer | alt1; alt2 | source | topic
- Only question and answer are required; empty fields are allowed
- Trim fields; ignore blank lines, code fences and a header row
- Show a preview table; flag bad lines with line number and reason
- Let users fix lines in place; save only after confirmation

Copy button with this exact prompt:
"Turn my notes into flashcards. Output only lines in this format:
question | answer | other accepted answers separated by ; | source | topic
One fact per card. Answers of 1 to 5 words. Never use | inside a field. Use only facts in my notes. Leave unknown fields empty.
Notes: [paste here]"
Beside it, tell users to check AI output against their notes.

Export: same format. Exporting then importing must reproduce text cards. Picture cards are excluded, with a notice.

Picture cards: upload JPG, PNG or WebP; compress in the browser to about 200 KB; draw, move and delete boxes by touch; one answer per box. Store box positions as fractions of image size. Study hides all boxes and highlights the one being asked. Warn users not to upload identifiable patient images.

Reverse mode: only reversible text cards; shows the answer and expects the question text as the typed reply.

=== 5. STUDY RUNS ===
Setup: pack or deck, normal or reverse, card count, order (priority or shuffled; guests get shuffled), timer off, 15, 30, 60 seconds or custom.
Flow: card, type, submit, result with correct answer and source, next.
- Signed-in users submit with either "Sure" or "Guessing"; guests have one Submit button
- Timer starts when the card is visible; timeout counts as missed
- Timer is based on timestamps, so backgrounding the tab does not pause it
- Enter submits and advances; the keyboard stays open on mobile
- Interrupted runs can resume
- Summary: correct, missed, accuracy, time, list of misses, retry misses

Grading (one shared, tested function):
- Normalise Unicode, lowercase, trim, collapse spaces, unify quote marks, drop trailing . , ; : ! ?
- Keep meaningful symbols such as + and -
- Exact match against answer or any alternative; no fuzzy matching ("ileum" must not match "ilium")
- "I was right" stores an override separately from the strict result
- Overridden results drive scheduling; scoreboards show strict and overridden figures

=== 6. PROGRESS (signed in) ===
History: date, pack, mode, strict score, overridden score, duration.
Scoreboard (personal only): runs, cards answered, accuracy, best run per pack.

Spaced review:
- Miss: reset to stage 0, due the next day, also eligible in the next run
- First correct on a new card, or correct on a due card: advance; due in 3, then 7, then 14 days, staying at 14
- Correct before due: no stage change

Mistake deck: enters on a miss; leaves after correct answers on 2 different days since the last miss.
Priority order: sure but wrong, other mistakes, due, new, the rest.

Exam countdown: user sets name, date and packs. Daily target = ceiling(remaining cards / days left, minimum 1). Remaining means not yet answered correctly since the exam was created, plus cards due. Recalculate daily. Warn above 100 a day. Archive after the date.

Weak topics: accuracy over the last 20 attempts per topic; rank only topics with 5 or more; show counts.
Streak calendar: a day counts with at least one non-blank answer, using Africa/Lagos dates and the time answered, not synced.

=== 7. SHARING (signed in) ===
Owner exception (2026-12-29) — minimal public pack links: one read-only server-rendered page per approved, non-hidden library pack at /p/{libraryPackId}. The server reads only that pack's current approved version (title, course, description, cards) through a narrow server-side loader; no RLS policy is loosened and no other data (private packs, pending/rejected submissions, submitter names or emails, profiles) is exposed. Guests study with the existing device-local guest flow; nothing is synced, ranked or saved to the server. Picture cards use short-lived signed URLs. Invalid or hidden packs show not found. Challenge links, progress and leaderboards still require an account. See DECISIONS.md.
Library: browse and search by title, course or topic; study directly or copy to own packs.
Submission: stores a frozen snapshot with status pending, approved or rejected (with reason). Later edits need a new submission; the old approved version stays live until then. Reviewers preview every card and cannot approve their own, unless they are the only admin.
Reports: card, reason, note; reviewers resolve or dismiss.

Challenge links:
- Freeze cards, order and timer at creation; challenger completes a run first
- Unguessable code; signed-in users only; WhatsApp share and copy buttons
- Grade on the server; no override; answers shown after the run
- First attempt only counts; rank by correct count, then total time
- Deleting the source pack must not break the link; creator can revoke it
- Tell the creator that anyone signed in with the link can see those cards

=== 8. DATA MODEL ===
profiles(id, name, role, disabled, must_change_password, created_at)
packs(id, owner_id, title, course, description, updated_at, deleted_at)
cards(id, pack_id, type, question, answer, alternatives[], source, topic, reversible, image_id, position, updated_at, deleted_at)
images(id, owner_id, path, width, height)
image_masks(id, card_id, x, y, w, h)
library_packs(id, source_pack_id, current_version_id, hidden)
submissions(id, pack_id, submitted_by, snapshot, status, reason, reviewed_by, created_at)
library_versions(id, library_pack_id, snapshot, approved_at)
runs(id, user_id, pack_ref, mode, settings, started_at, finished_at)
attempts(id, run_id, user_id, card_ref, typed, strict_correct, overridden, confidence, duration_ms, answered_at)
review_state(user_id, card_ref, stage, due_on, in_mistake_deck, correct_days)
exams(id, user_id, name, date, pack_refs[])
challenges(id, code, creator_id, snapshot, settings, revoked, created_at)
challenge_attempts(id, challenge_id, user_id, answers, score, duration_ms)
reports(id, card_ref, reporter_id, reason, note, status)
feedback(id, user_id, message, created_at)

Add keys, constraints and indexes. Card references must stay stable for both private and library cards. Keep images that any snapshot still uses.

=== 9. SECURITY ===
- Row Level Security on every table and bucket
- Owners only for private data
- Signed-in users read approved library content; writes only through review functions
- Role changes, password resets, approvals and challenge grading run server-side with role checks
- Validate all input on the server; render user text as plain text
- Limit upload type and size

=== 10. OFFLINE AND INSTALL ===
- Installable web app with icons and manifest
- Guests work fully offline after first load; signed-in users can download packs
- Attempts queue locally with client-generated IDs; repeated sync creates no duplicates
- Newest edit wins for cards; never discard attempts
- Sharing actions need a connection
- Show offline, pending and synced states
- On sign-out, warn about unsynced data, then clear that account's local data

=== 11. SCREENS ===
Home: due count, exam target, streak, continue run (guests: packs and sample)
Packs, pack detail, card editor, paste import, picture editor
Run setup, study run, run summary
Library, library pack, my submissions
Challenge landing and results
Progress: history, scoreboard, mistakes, topics, calendar, exams
Sign up, login, change password
Review queue, reports, admin users, admin library, feedback
Settings: name, password, sound, motion, install, sign out
Every screen needs loading, empty, error and, where relevant, offline states, each with a clear next action. Bottom navigation on mobile: Home, Packs, Library, Progress.

=== 12. DESIGN ===
Follow the attached UI and motion files. Essentials: light theme, white #FDFCFF, ink #19171F, lavender #B9A7F5, lime #C7F36B as a rare accent; supplied fonts only; soft liquid shapes used sparingly; honour reduced motion; animations never block input.

=== 13. QUALITY ===
- Works from 360px wide, touch targets at least 44px
- Keyboard accessible, labelled fields, readable contrast
- Fast on low-end Android and slow networks; lazy-load editor and admin code
- Sample pack uses only real content supplied by the owner

=== 14. BUILD PHASES ===
1. Setup, tokens, schema, security, auth and roles
2. Local storage, packs, cards, paste, export
3. Study runs and grading
4. History, review, mistakes, countdown, topics, streak
5. Library, moderation, reports, challenges, admin
6. Picture cards, reverse mode
7. Offline, sync, guest import, install
8. Motion, accessibility, performance, deployment

=== 15. DONE MEANS ===
Automated tests prove:
- Users cannot read or change each other's private data or raise their own role
- Guests cannot reach progress, sharing or admin data
- Grading handles case, spaces, punctuation, alternatives, + and -, and near-miss words
- Import handles empty fields, bad lines and round-trips
- Scheduling works across Lagos midnight
- Syncing twice creates no duplicates
Core flows pass end to end: guest study, sign-up with import, submit and approve, challenge, password reset.
README covers setup, env variables, migrations, first admin, deployment and the Supabase free-tier inactivity pause.
