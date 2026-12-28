/* 2026-12-28 — progress unification, home vs progress page */
// The home screen (src/components/screens/home-screen.tsx) shows device-local
// streak/accuracy/cards-due from current device data only. The progress page
// (src/components/screens/progress-screen.tsx) shows server synced values when
// signed in. These can diverge when local state is stale, for example after a
// sync or on a new device. This file is a placeholder for the unification
// strategy so the next implementation step has a documented home.
