# AGENTS.md — CRUDD Flashcard App

Before writing any code, read both project specifications:
- [BUILD_DIRECTIVE.md](./BUILD_DIRECTIVE.md) — behaviour, data, security, and phase order.
- [UI_AND_MOTION_DIRECTIVE.md](./UI_AND_MOTION_DIRECTIVE.md) — visual identity, layout, components, and motion.

## Precedence
- `BUILD_DIRECTIVE.md` decides **behaviour, data, and security**.
- `UI_AND_MOTION_DIRECTIVE.md` decides **appearance and motion**.
- Report any conflict before implementing.

## Mandatory Stack (DO NOT USE PLAIN HTML/CSS/JS)
- **Framework:** Next.js (App Router) + React + strict TypeScript (`.ts` / `.tsx`).
- **Styling:** Tailwind CSS (configured with the project design tokens and local `@font-face` fonts).
- **Motion & Scroll Animations:** Motion (Framer Motion) + **AOS (Animate On Scroll)** where appropriate for scroll reveals, always respecting `prefers-reduced-motion`.
- **Data / Backend / Validation / Testing:** Supabase (Postgres, Auth, Storage, RPC), IndexedDB + service worker, Zod, Vitest, Playwright.
- **Forbidden:** Do **NOT** build this app as standalone vanilla `index.html`, `styles.css`, and `app.js` files. Every screen and component must live inside the Next.js App Router project (`src/app/` or `app/`).

## Known Conflicts (BUILD_DIRECTIVE.md wins unless the owner changes it)
- **Auth:** `UI_AND_MOTION_DIRECTIVE.md` §5.2 mentions department invite codes; `BUILD_DIRECTIVE.md` §1 & §3 explicitly exclude invite codes and use Supabase email/password sign-up + admin-issued temporary password resets.
- **Paste/import format:** `UI_AND_MOTION_DIRECTIVE.md` §5.9 omits `topic`; `BUILD_DIRECTIVE.md` §4 requires 5 fields: `question | answer | alt1; alt2 | source | topic`.
- **Mobile bottom nav:** `UI_AND_MOTION_DIRECTIVE.md` §3 lists `Home, Study, Packs, Progress`; `BUILD_DIRECTIVE.md` §11 lists `Home, Packs, Library, Progress`.
- **Confidence selection:** `BUILD_DIRECTIVE.md` §5 gives `Sure` / `Guessing` to signed-in users only; guests have a single Submit button.
- **Fonts:** Both fonts are self-hosted in `public/fonts/` — `Manosque` (`Regular` 400 display/script) and `Chillax` (`Medium` 500 body/UI/numeric, downloaded from Fontshare). Register both via local `@font-face`; do not load Google Fonts or external font CDNs (see [DECISIONS.md](./DECISIONS.md)).

## Working Rules
- Everything ships in one release, built in the phase order in section 14 of `BUILD_DIRECTIVE.md`.
- No mock data, fake statistics, placeholder screens, dead buttons, or TODO stubs.
- After each phase run typecheck, lint, tests, and a production build, report results, then continue.
- Ask before adding a paid service, running a destructive migration, or changing scope.
- Record any choice not covered by the spec in `DECISIONS.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
