"use client";

import { createContext, useContext } from "react";
import type { PackMode, RunSettings } from "@/backend/core/types";
import type { RunItem, RunState } from "@/backend/core/run-engine";
import type {
  AuthSession,
  Profile,
  SessionUser,
} from "@/lib/api";
import type {
  LocalAttempt,
  LocalExam,
  LocalPack,
  LocalRun,
  ReviewStateMap,
  Screen,
} from "@/lib/guest-store";

export interface NavParams {
  libraryId?: string;
  challengeCode?: string;
  /** Pack preselected on the study setup screen. */
  packId?: string;
  /** Pack being edited on the create/edit screen (absent = new pack). */
  editPackId?: string;
  /** Pack the picture editor is adding a card to. */
  picturePackId?: string;
  /** Focus a section on the progress screen. */
  focus?: "history" | "scoreboard" | "mistakes" | "topics" | "calendar" | "exams";
  /** Preselected tab on the auth screen. */
  authMode?: "signup" | "login";
  /** Preselected section on the Reviews screen. */
  reviewTab?: "complaints" | "ratings";
  /** Which mistakes deck to study (card refs). */
  retryRefs?: string[];
  /** AI import screen opened from the guide dialog with the prompt already copied (false = clipboard was blocked). */
  promptCopied?: boolean;
  /**
   * Where to go after a successful sign-in (BUILD_DIRECTIVE §3: "A locked
   * feature explains why, prompts sign-up, then returns the user to it").
   * `intent` resumes the action the guest tapped once they land on the pack.
   */
  afterSignIn?: {
    screen: "library";
    libraryId?: string;
    intent?: "study" | "copy" | "report";
  };
  /** Action to resume once the user lands on a library pack after signing in. */
  resumeIntent?: "study" | "copy" | "report";
}

export interface AuthState {
  session: AuthSession;
  user: SessionUser;
  profile: Profile;
}

export interface StudyItem extends RunItem {
  cardId: string;
  /** Guest picture cards keep their compressed data URL on device. */
  imageDataUrl?: string;
  masks?: Array<{ id: string; x: number; y: number; w: number; h: number; answer: string }>;
  /** Picture-card run: which mask box is being asked about, and its position among the card's boxes. */
  highlightMaskId?: string;
  boxIndex?: number;
  boxCount?: number;
  /** Library cards: class-wide totals once at least 5 people have answered. */
  classStats?: { total: number; wrong: number; wrong_pct: number };
}

export interface ActiveRun {
  state: RunState;
  packId: string;
  /** "pack:<uuid>" for private packs, "lib:<uuid>" for library packs, "local:<id>" for guests. */
  packRef: string;
  packTitle: string;
  items: StudyItem[];
  /** Ungraded flip-card revision session: no attempts, scoring or sync. */
  revision?: boolean;
}

export interface RunRecordInput {
  runId: string;
  packRef: string;
  packTitle: string;
  packId: string;
  mode: PackMode;
  settings: RunSettings;
  items: StudyItem[];
  state: RunState;
  finishedAtMs: number;
  completed: boolean;
}

export interface AppApi {
  screen: Screen;
  params: NavParams;
  navigate: (screen: Screen, params?: NavParams) => void;
  goBack: () => void;
  online: boolean;
  hydrated: boolean;

  /** Packs currently in use: device packs for guests, server packs when signed in. */
  packs: LocalPack[];
  savePack: (pack: LocalPack) => void;
  deletePack: (packId: string) => void;

  attempts: LocalAttempt[];
  runs: LocalRun[];
  review: ReviewStateMap;
  exams: LocalExam[];
  setExams: (exams: LocalExam[]) => void;
  /** Reload device data after a change made outside React state. */
  reloadLocal: () => void;
  /** True after a fresh sign-up when the user has guest packs to import (offered once). */
  pendingGuestImport: boolean;
  dismissGuestImport: () => void;
  /** Import all guest packs into the signed-in account (safe to retry). */
  importGuestPacks: () => Promise<{ ok: boolean; message?: string }>;

  activeRun: ActiveRun | null;
  beginRun: (run: ActiveRun) => void;
  updateActiveRun: (run: ActiveRun | null) => void;
  finishRun: (input: RunRecordInput) => void;

  auth: AuthState | null;
  authLoading: boolean;
  sessionExpired: boolean;
  refreshAuth: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Signed-in server data version counter, screens re-fetch when it changes. */
  dataVersion: number;
  bumpData: () => void;
}

export const AppContext = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("AppContext is missing, render inside CruddApp.");
  return ctx;
}
