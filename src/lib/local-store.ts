"use client";

/**
 * Device-local data stores (guest mode) built on useSyncExternalStore.
 *
 * Why: the app reads localStorage-backed data (packs, attempts, runs, review
 * state, exams, settings) on the client only. useSyncExternalStore gives a
 * hydration-safe snapshot (server snapshot = empty, client snapshot = real
 * data) without calling setState synchronously inside an effect, and every
 * mutation notifies all subscribers in the same tab and across tabs.
 */

import { useSyncExternalStore } from "react";
import type {
  LocalAttempt,
  LocalExam,
  LocalMask,
  LocalPack,
  LocalRun,
} from "@/lib/guest-store";
import type { ReviewState } from "@/backend/core/scheduling";
import { loadSettings, saveSettings, type UserSettings } from "@/lib/settings";

type Listener = () => void;

interface Store<T> {
  subscribe: (listener: Listener) => () => void;
  getSnapshot: () => T;
  getServerSnapshot: () => T;
  read: () => T;
  write: (next: T) => void;
  update: (fn: (prev: T) => T) => void;
}

function createStore<T>(key: string, read: (raw: unknown) => T, empty: T): Store<T> {
  let snapshot: T = empty;
  let loaded = false;
  const listeners = new Set<Listener>();

  const emit = () => listeners.forEach((l) => l());
  const refreshFromStorage = () => {
    snapshot = read(safeParse(key));
    emit();
  };

  const store: Store<T> = {
    subscribe(listener) {
      listeners.add(listener);
      if (!loaded && typeof window !== "undefined") {
        loaded = true;
        snapshot = read(safeParse(key));
        const onStorage = (event: StorageEvent) => {
          if (event.key === key || event.key === null) refreshFromStorage();
        };
        window.addEventListener("storage", onStorage);
      }
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      if (!loaded && typeof window !== "undefined") {
        loaded = true;
        snapshot = read(safeParse(key));
      }
      return snapshot;
    },
    getServerSnapshot() {
      return empty;
    },
    read() {
      return store.getSnapshot();
    },
    write(next) {
      snapshot = next;
      loaded = true;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Quota or privacy mode, keep the in-memory snapshot.
      }
      emit();
    },
    update(fn) {
      store.write(fn(store.getSnapshot()));
    },
  };
  return store;
}

function safeParse(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Parsing helpers (defensive: corrupted storage never crashes the UI) */
/* ------------------------------------------------------------------ */

function parsePacks(raw: unknown): LocalPack[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is LocalPack =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as LocalPack).id === "string" &&
      typeof (item as LocalPack).title === "string" &&
      Array.isArray((item as LocalPack).cards),
  );
}

function parseList<T>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : [];
}

function parseReview(raw: unknown): Record<string, ReviewState> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, ReviewState>) : {};
}

/* ------------------------------------------------------------------ */
/* Stores                                                              */
/* ------------------------------------------------------------------ */

const packsStore = createStore<LocalPack[]>("crudd.guest.packs.v1", parsePacks, []);
const attemptsStore = createStore<LocalAttempt[]>("crudd.guest.attempts.v1", parseList<LocalAttempt>, []);
const runsStore = createStore<LocalRun[]>("crudd.guest.runs.v1", parseList<LocalRun>, []);
const reviewStore = createStore<Record<string, ReviewState>>("crudd.guest.review.v1", parseReview, {});
const examsStore = createStore<LocalExam[]>("crudd.guest.exams.v1", parseList<LocalExam>, []);

const EMPTY_SETTINGS: UserSettings = { sound: false, motion: "system", theme: "system" };
let settingsSnapshot: UserSettings | null = null;
const settingsListeners = new Set<Listener>();
const settingsStore = {
  subscribe(listener: Listener) {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
  },
  getSnapshot(): UserSettings {
    if (!settingsSnapshot) settingsSnapshot = loadSettings();
    return settingsSnapshot;
  },
  getServerSnapshot(): UserSettings {
    return EMPTY_SETTINGS;
  },
};

/* ------------------------------- hooks ------------------------------- */

export function useGuestPacks(): LocalPack[] {
  return useSyncExternalStore(packsStore.subscribe, packsStore.getSnapshot, packsStore.getServerSnapshot);
}

export function useGuestAttempts(): LocalAttempt[] {
  return useSyncExternalStore(attemptsStore.subscribe, attemptsStore.getSnapshot, attemptsStore.getServerSnapshot);
}

export function useGuestRuns(): LocalRun[] {
  return useSyncExternalStore(runsStore.subscribe, runsStore.getSnapshot, runsStore.getServerSnapshot);
}

export function useGuestReview(): Record<string, ReviewState> {
  return useSyncExternalStore(reviewStore.subscribe, reviewStore.getSnapshot, reviewStore.getServerSnapshot);
}

export function useGuestExams(): LocalExam[] {
  return useSyncExternalStore(examsStore.subscribe, examsStore.getSnapshot, examsStore.getServerSnapshot);
}

export function useUserSettings(): UserSettings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getSnapshot, settingsStore.getServerSnapshot);
}

/* ------------------------------ mutations ---------------------------- */

export const localData = {
  packs: {
    read: () => packsStore.read(),
    set: (next: LocalPack[]) => packsStore.write(next),
    update: (fn: (prev: LocalPack[]) => LocalPack[]) => packsStore.update(fn),
  },
  attempts: {
    read: () => attemptsStore.read(),
    set: (next: LocalAttempt[]) => attemptsStore.write(next.slice(-2000)),
    append: (items: LocalAttempt[]) => attemptsStore.update((prev) => [...prev, ...items].slice(-2000)),
  },
  runs: {
    read: () => runsStore.read(),
    set: (next: LocalRun[]) => runsStore.write(next.slice(0, 300)),
    prepend: (run: LocalRun) => runsStore.update((prev) => [run, ...prev].slice(0, 300)),
  },
  review: {
    read: () => reviewStore.read(),
    set: (next: Record<string, ReviewState>) => reviewStore.write(next),
  },
  exams: {
    read: () => examsStore.read(),
    set: (next: LocalExam[]) => examsStore.write(next),
  },
  settings: {
    read: (): UserSettings => settingsStore.getSnapshot(),
    set: (next: UserSettings) => {
      settingsSnapshot = saveSettings(next);
      settingsListeners.forEach((l) => l());
    },
  },
};

/** Sign-out clears the account's device data (BUILD_DIRECTIVE §10). */
export function clearAccountLocalData(): void {
  packsStore.write([]);
  attemptsStore.write([]);
  runsStore.write([]);
  reviewStore.write({});
  examsStore.write([]);
}

export type { LocalMask };
