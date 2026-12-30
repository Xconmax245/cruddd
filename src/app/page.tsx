"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { MOTION_EASE } from "@/lib/motion";
import {
  AppContext,
  type ActiveRun,
  type AppApi,
  type AuthState,
  type NavParams,
  type RunRecordInput,
  type StudyItem,
} from "@/lib/app-context";
import type { PublicPackData } from "@/backend/core/public-pack";
import { createRunState } from "@/backend/core/run-engine";
import {
  ApiClientError,
  authApi,
  loadStoredSession,
  saveStoredSession,
} from "@/lib/api";
import type {
  LocalAttempt,
  LocalExam,
  LocalPack,
  LocalRun,
  Screen,
} from "@/lib/guest-store";
import {
  clearAccountLocalData,
  localData,
  useGuestAttempts,
  useGuestExams,
  useGuestPacks,
  useGuestReview,
  useGuestRuns,
} from "@/lib/local-store";
import { applyAttemptsToReview, makeId } from "@/lib/guest-store";
import { pushRunToServer } from "@/lib/run-remote";
import { flushRatingQueue } from "@/lib/rating-queue";
import { createPackToServer } from "@/lib/remote-packs";
import { hasSeenAiGuide, markAiGuideSeen, shouldAutoOpenAiGuide } from "@/lib/ai-guide";
import { AiCardsGuideDialog } from "@/components/modals/ai-cards-guide-dialog";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { AppShell } from "@/components/shell/app-shell";
import { Button, Dialog, Notice, Toaster, toast } from "@/components/ui/primitives";
import { HomeScreen } from "@/components/screens/home-screen";
import { PacksScreen } from "@/components/screens/packs-screen";
import { CreatePackScreen } from "@/components/screens/create-pack-screen";
import { ImportScreen } from "@/components/screens/import-screen";
import { StudyFlow } from "@/components/screens/study-screen";
import { AuthScreen } from "@/components/screens/auth-screen";
import { LibraryScreen, LibraryPackScreen } from "@/components/screens/library-screen";
import { ChallengesScreen, ChallengeLandingScreen } from "@/components/screens/challenge-screen";
import { LeaderboardScreen } from "@/components/screens/leaderboard-screen";
import { MistakesScreen } from "@/components/screens/mistakes-screen";
import { NightBeforeScreen } from "@/components/screens/night-before-screen";
import { ProgressScreen } from "@/components/screens/progress-screen";
import { SettingsScreen } from "@/components/screens/settings-screen";
import { FeedbackScreen } from "@/components/screens/feedback-screen";
import { SupportScreen } from "@/components/screens/support-screen";
import { ChangePasswordScreen } from "@/components/screens/change-password-screen";
import { PictureEditorScreen } from "@/components/screens/picture-editor-screen";
import { AdminAccessCodesScreen } from "@/components/screens/admin-access-codes-screen";
import { AdminOverviewScreen } from "@/components/screens/admin-overview-screen";
import {
  AdminFeedbackScreen,
  AdminLibraryScreen,
  AdminUsersScreen,
  ReportsScreen,
  ReviewsScreen,
} from "@/components/screens/admin-screens";

const SCREEN_TITLES: Partial<Record<Screen, string>> = {
  home: "crudd · active recall",
  packs: "My Packs · crudd",
  create: "Pack editor · crudd",
  import: "Paste import · crudd",
  picture: "Picture card editor · crudd",
  library: "Department Library · crudd",
  challenge: "Challenge · crudd",
  challenges: "Challenges · crudd",
  leaderboard: "Leaderboard · crudd",
  mistakes: "Mistakes · crudd",
  "night-before": "Night-before sheet · crudd",
  progress: "Progress · crudd",
  settings: "Settings · crudd",
  feedback: "Feedback · crudd",
  support: "Support the creator · crudd",
  setup: "Study setup · crudd",
  study: "Studying · crudd",
  summary: "Run summary · crudd",
  auth: "Sign in · crudd",
  "change-password": "Change password · crudd",
  review: "Reviews · crudd",
  reports: "Reports · crudd",
  "admin-users": "Admin · users · crudd",
  "admin-library": "Admin · library · crudd",
  "admin-feedback": "Admin · feedback · crudd",
  "admin-access-codes": "Admin · access codes · crudd",
  "admin-overview": "Admin console · crudd",
};

/** Screens that guests cannot use (BUILD_DIRECTIVE §7, §11). */
const SIGNED_IN_ONLY: Screen[] = [
  "review",
  "reports",
  "admin-users",
  "admin-library",
  "admin-feedback",
  "admin-access-codes",
  "admin-overview",
];

const OFFER_KEY = "crudd.importOffer.v1";

function offerSeen(userId: string): boolean {
  try {
    return window.localStorage.getItem(OFFER_KEY) === userId;
  } catch {
    return false;
  }
}

function markOfferSeen(userId: string): void {
  try {
    window.localStorage.setItem(OFFER_KEY, userId);
  } catch {
    // Private mode: the offer may show again next time, which is harmless.
  }
}

function AuthSkeleton() {
  return (
    <div className="space-y-5 py-4" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-3 w-28 rounded-full" />
      <div className="skeleton h-14 w-2/3 max-w-md rounded-2xl" />
      <div className="grid gap-4 pt-4 sm:grid-cols-2">
        <div className="skeleton h-44 rounded-[22px]" />
        <div className="skeleton h-44 rounded-[22px]" />
      </div>
    </div>
  );
}

/** Build a guest study run from a server-approved public pack snapshot. */
function buildPublicPackRun(pack: PublicPackData): ActiveRun {
  const items: StudyItem[] = pack.cards.map((card) => ({
    card_ref: card.id,
    cardId: card.id,
    question: card.question,
    answer: card.answer,
    alternatives: card.alternatives,
    source: card.source,
    topic: card.topic,
    type: card.type,
    reversible: card.reversible,
    // Short-lived signed URL for picture cards; the study screen renders it as image_path.
    image_path: card.imageUrl,
  }));
  const settings = { mode: "normal" as const, order: "shuffled" as const, count: items.length, timer_seconds: null };
  const now = Date.now();
  return {
    state: createRunState({ runId: null, settings, items, now }),
    packId: pack.libraryPackId,
    packRef: `public:${pack.libraryPackId}`,
    packTitle: pack.title,
    items,
  };
}

export function CruddApp(
  {
    initialChallengeCode,
    initialPublicPack,
  }: { initialChallengeCode?: string; initialPublicPack?: PublicPackData } = {},
) {
  const [screen, setScreenState] = useState<Screen>(
    initialPublicPack ? "study" : initialChallengeCode ? "challenge" : "library",
  );
  const [params, setParams] = useState<NavParams>(initialChallengeCode ? { challengeCode: initialChallengeCode } : {});
  const [, setHistory] = useState<Array<{ screen: Screen; params: NavParams }>>(() =>
    initialChallengeCode ? [{ screen: "challenge" as Screen, params: { challengeCode: initialChallengeCode } }] : [],
  );
  const [hydrated, setHydrated] = useState(false);

  // Sign-in state
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const lastAuthUser = useRef<string | null>(null);

  // One-time guest import offer (BUILD_DIRECTIVE §3)
  const [pendingGuestImport, setPendingGuestImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);

  // One-time "make cards with AI" guide: opens once for a new user with no
  // packs, wherever they land (Library is the default first screen).
  const [aiGuideOpen, setAiGuideOpen] = useState(false);
  const aiGuideChecked = useRef(false);

  // Study run in progress. A public pack link starts directly in the guest
  // study flow with the server-approved snapshot.
  const [activeRun, setActiveRun] = useState<ActiveRun | null>(() =>
    initialPublicPack ? buildPublicPackRun(initialPublicPack) : null,
  );
  const [summaryData, setSummaryData] = useState<RunRecordInput | null>(null);

  // Device stores
  const guestPacks = useGuestPacks();
  const attempts = useGuestAttempts();
  const runs = useGuestRuns();
  const review = useGuestReview();
  const exams = useGuestExams();

  const [online, setOnline] = useState(true);
  const { playSound } = useSensoryUI();

  /* -------------------------- hydration flags ------------------------- */
  useEffect(() => {
    const id = window.setTimeout(() => setHydrated(true), 0);
    const syncOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    // Offline rating queue: retry on mount and whenever the connection returns.
    const flush = () => void flushRatingQueue();
    flush();
    window.addEventListener("online", flush);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
      window.removeEventListener("online", flush);
    };
  }, []);

  /* --------------------------- title per screen ----------------------- */
  useEffect(() => {
    document.title = SCREEN_TITLES[screen] ?? "crudd";
    // Let the motion provider re-scan scroll-reveal targets for the new screen.
    window.dispatchEvent(new CustomEvent("crudd:route"));
  }, [screen, params]);

  // On a shared challenge link (/challenges/<code>), leaving the challenge swaps the URL back.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith("/challenges/") && screen !== "challenge") {
      window.history.replaceState(null, "", "/");
    }
    if (screen === "challenge" && params.challengeCode && window.location.pathname !== `/challenges/${params.challengeCode}`) {
      window.history.replaceState(null, "", `/challenges/${params.challengeCode}`);
    }
    // Public pack links stay on /p/<id> while studying/summary; leaving swaps back to the app root.
    if (
      initialPublicPack &&
      screen !== "study" &&
      screen !== "summary" &&
      window.location.pathname.startsWith("/p/")
    ) {
      window.history.replaceState(null, "", "/");
    }
  }, [screen, params.challengeCode, initialPublicPack]);

  /* ------------------------------ auth boot ---------------------------- */
  const refreshAuth = useCallback(async () => {
    const session = loadStoredSession();
    if (!session) {
      setAuth(null);
      setAuthLoading(false);
      return;
    }
    try {
      const me = await authApi.me();
      setAuth({ session: loadStoredSession() ?? session, user: me.user, profile: me.profile });
      setSessionExpired(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        const stored = loadStoredSession();
        if (stored && stored.access_token === session.access_token) {
          if (err.isUnauthenticated) {
            saveStoredSession(null);
            setAuth(null);
            setSessionExpired(true);
          }
        }
      }
      // Network errors keep whatever auth we had (offline tolerance).
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    const session = loadStoredSession();
    if (!session) {
      const id = window.setTimeout(() => setAuthLoading(false), 0);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => void refreshAuth(), 0);
    return () => window.clearTimeout(id);
  }, [refreshAuth]);

  // The API client emits this when a refresh token stops working (expired or
  // revoked) so the signed-in UI can drop out of its stale auth state.
  useEffect(() => {
    const onExpired = () => {
      setAuth(null);
      setSessionExpired(true);
      setPendingGuestImport(false);
    };
    window.addEventListener("crudd:session-expired", onExpired);
    return () => window.removeEventListener("crudd:session-expired", onExpired);
  }, []);

  /* --------------------- one-time guest import offer ------------------- */
  useEffect(() => {
    if (!auth || !hydrated) return;
    const userId = auth.user.id;
    if (lastAuthUser.current === userId) return;
    lastAuthUser.current = userId;
    if (offerSeen(userId)) return;
    if (localData.packs.read().length === 0) {
      markOfferSeen(userId);
      return;
    }
    const id = window.setTimeout(() => {
      setImportError(null);
      setImportNote(null);
      setPendingGuestImport(true);
    }, 350);
    return () => window.clearTimeout(id);
  }, [auth, hydrated]);

  /* ---------------- one-time "make cards with AI" guide ---------------- */
  useEffect(() => {
    // Wait for local data and auth; never compete with onboarding dialogs or
    // drop over a study run, a shared challenge link or a public pack link.
    if (!hydrated || authLoading || aiGuideChecked.current) return;
    if (pendingGuestImport) return;
    if (initialChallengeCode || initialPublicPack) return;
    if (auth?.profile.must_change_password) return;
    if (screen === "study" || screen === "summary" || screen === "auth" || screen === "change-password") return;
    if (!shouldAutoOpenAiGuide({ hydrated, packCount: localData.packs.read().length, seen: hasSeenAiGuide() })) {
      aiGuideChecked.current = true;
      return;
    }
    // Mark checked only once it actually opened, so a navigation during the
    // short delay doesn't permanently swallow the guide.
    const id = window.setTimeout(() => {
      aiGuideChecked.current = true;
      setAiGuideOpen(true);
    }, 700);
    return () => window.clearTimeout(id);
  }, [hydrated, authLoading, pendingGuestImport, auth, screen, initialChallengeCode, initialPublicPack]);

  const closeAiGuide = useCallback(() => {
    markAiGuideSeen();
    setAiGuideOpen(false);
  }, []);

  /* ------------------------ auto password-change gate ------------------ */
  useEffect(() => {
    if (!auth?.profile.must_change_password) return;
    if (screen !== "change-password" && screen !== "auth") {
      const id = window.setTimeout(() => setScreenState("change-password"), 0);
      return () => window.clearTimeout(id);
    }
  }, [auth, screen]);

  /* ------------------------------- nav --------------------------------- */
  const navigate = useCallback(
    (next: Screen, nextParams?: NavParams) => {
      if (SIGNED_IN_ONLY.includes(next) && !auth) {
        void playSound("navigation.forward");
        setHistory((h) => [...h, { screen, params }].slice(-20));
        setParams({ focus: next === "review" ? "history" : undefined });
        setScreenState("auth");
        return;
      }
      void playSound("navigation.forward");
      setHistory((h) => [...h, { screen, params }].slice(-20));
      setParams(nextParams ?? {});
      setScreenState(next);
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    },
    [screen, params, auth, playSound],
  );

  const startWithAiGuide = useCallback(
    (copied: boolean) => {
      markAiGuideSeen();
      setAiGuideOpen(false);
      navigate("import", { promptCopied: copied });
    },
    [navigate],
  );

  const goBack = useCallback(() => {
    void playSound("navigation.backward");
    setHistory((h) => {
      if (h.length === 0) {
        setParams({});
        setScreenState("home");
        return h;
      }
      const prev = h[h.length - 1];
      setParams(prev.params);
      setScreenState(prev.screen);
      return h.slice(0, -1);
    });
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [playSound]);

  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);

  /* ------------------------------ packs -------------------------------- */
  const packs: LocalPack[] = guestPacks;

  const savePack = useCallback((pack: LocalPack) => {
    localData.packs.update((prev) => {
      const exists = prev.some((p) => p.id === pack.id);
      return exists ? prev.map((p) => (p.id === pack.id ? pack : p)) : [pack, ...prev];
    });
  }, []);

  const deletePack = useCallback((packId: string) => {
    localData.packs.update((prev) => prev.filter((p) => p.id !== packId));
    localData.exams.set(
      localData.exams
        .read()
        .map((exam) => ({ ...exam, packIds: exam.packIds.filter((id) => id !== packId) }))
        .filter((exam) => exam.packIds.length > 0),
    );
  }, []);

  const setExams = useCallback((next: LocalExam[]) => localData.exams.set(next), []);

  const reloadLocal = useCallback(() => {
    // Stores are live through useSyncExternalStore; nothing to do unless a tab
    // storage event fired (which the stores already listen to).
  }, []);

  const dismissGuestImport = useCallback(() => {
    if (auth) markOfferSeen(auth.user.id);
    setPendingGuestImport(false);
    setImportError(null);
  }, [auth]);

  const importGuestPacks = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    const guestPacksNow = localData.packs.read();
    if (guestPacksNow.length === 0) {
      return { ok: true, message: "No guest packs to import." };
    }
    const textPacks = guestPacksNow.filter((p) => p.cards.some((c) => c.type === "text"));
    const pictureCount = guestPacksNow.reduce((n, p) => n + p.cards.filter((c) => c.type === "picture").length, 0);
    const skippedPictureOnly = guestPacksNow.length - textPacks.length;

    for (const pack of textPacks) {
      const result = await createPackToServer(pack, []);
      if (!result.ok) {
        return {
          ok: false,
          message: result.message ?? "Could not import your guest packs. Check your connection and try again.",
        };
      }
    }
    bumpData();
    const pieces: string[] = [];
    if (textPacks.length > 0) pieces.push(`Imported ${textPacks.length} ${textPacks.length === 1 ? "pack" : "packs"}.`);
    if (pictureCount > 0 || skippedPictureOnly > 0) {
      pieces.push(
        `${pictureCount === 1 ? "1 picture card stays" : `${pictureCount} picture cards stay`} on this device${
          skippedPictureOnly > 0 ? ` (${skippedPictureOnly} picture-only ${skippedPictureOnly === 1 ? "pack is" : "packs are"} device-only)` : ""
        }.`,
      );
    }
    if (textPacks.length === 0) pieces.push("Nothing could be imported.");
    return { ok: true, message: pieces.join(" ") };
  }, [bumpData]);

  const confirmGuestImport = useCallback(async () => {
    setImporting(true);
    setImportError(null);
    const result = await importGuestPacks();
    setImporting(false);
    if (!result.ok) {
      setImportError(result.message ?? "Import failed. Please try again.");
      return;
    }
    if (auth) markOfferSeen(auth.user.id);
    setPendingGuestImport(false);
    setImportNote(result.message ?? null);
    toast({ title: "Guest packs imported", description: result.message, tone: "success" });
  }, [auth, importGuestPacks]);

  /* ------------------------------- runs -------------------------------- */
  const beginRun = useCallback((run: ActiveRun) => setActiveRun(run), []);
  const updateActiveRun = useCallback((run: ActiveRun | null) => setActiveRun(run), []);

  const finishRun = useCallback(
    (input: RunRecordInput) => {
      const { state, items, finishedAtMs, completed, packRef, packTitle, packId } = input;
      const strict = state.attempts.filter((a) => a.strict_correct).length;
      const overridden = state.attempts.filter((a) => a.strict_correct || a.overridden).length;
      const finishedAt = new Date(finishedAtMs).toISOString();
      const startedAt = new Date(state.startedAt).toISOString();
      const isPublic = packRef.startsWith("public:");
      const isLibrary = packRef.startsWith("lib:") || isPublic;

      // Record attempts + run locally always (guests work offline; signed-in
      // users get instant history while the same rows sync to the server).
      const localAttempts: LocalAttempt[] = state.attempts.map((a) => {
        const item = items.find((i) => i.card_ref === a.card_ref);
        return {
          cardId: item?.cardId ?? a.card_ref,
          cardRef: isLibrary ? a.card_ref : (item?.cardId ?? a.card_ref),
          packId,
          packTitle,
          mode: state.mode,
          typed: a.typed,
          strictCorrect: a.strict_correct,
          confidence: a.confidence,
          timedOut: a.timed_out,
          durationMs: a.duration_ms,
          answeredAt: a.answered_at,
          question: item?.question ?? "",
          answer: item?.answer ?? a.correct_answer,
          source: item?.source ?? "",
          topic: item?.topic ?? "",
        };
      });
      if (localAttempts.length > 0) {
        localData.attempts.append(localAttempts);
        if (!isLibrary) {
          const nextReview = applyAttemptsToReview(
            localData.review.read(),
            localAttempts.map((a) => ({ cardRef: a.cardRef, correct: a.strictCorrect, answeredAt: a.answeredAt })),
          );
          localData.review.set(nextReview);
        }
      }

      const run: LocalRun = {
        id: state.runId ?? makeId("run"),
        packId,
        packTitle,
        mode: state.mode,
        timerSeconds: state.settings.timer_seconds,
        cardCount: items.length,
        startedAt,
        finishedAt,
        strictScore: strict,
        overriddenScore: overridden,
        answered: state.attempts.length,
        durationMs: Math.max(0, finishedAtMs - state.startedAt),
        completed,
      };
      if (state.attempts.length > 0 || completed) localData.runs.prepend(run);

      setSummaryData(input);
      setActiveRun(null);
      setScreenState("summary");
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });

      // Signed-in runs sync to the server (idempotent by client ids), including
      // library runs so classmates' totals can aggregate class-missed stats.
      // Public pack-link runs stay on the device and are never synced or ranked.
      if (auth && !isPublic) {
        void pushRunToServer(input).catch(() => {
          // Offline or server unavailable: the local copy above keeps history
          // intact and the local review state still drives review on this device.
        });
      }
      bumpData();
    },
    [auth, bumpData],
  );

  /* ------------------------------ auth ops ------------------------------ */
  const signOut = useCallback(async () => {
    setSignOutOpen(true);
  }, []);

  const confirmSignOut = useCallback(async () => {
    setSignOutOpen(false);
    // Delete any pack the user removed from this device while the server still has it.
    const serverPackIds: string[] = [];
    void serverPackIds;
    await authApi.logout();
    clearAccountLocalData();
    lastAuthUser.current = null;
    setAuth(null);
    setDataVersion(0);
    setActiveRun(null);
    setSummaryData(null);
    setPendingGuestImport(false);
    setParams({});
    setScreenState("home");
  }, []);

  const app: AppApi = useMemo(
    () => ({
      screen,
      params,
      navigate,
      goBack,
      online,
      hydrated,
      packs: hydrated ? packs : [],
      savePack,
      deletePack,
      attempts,
      runs,
      review,
      exams,
      setExams,
      reloadLocal,
      pendingGuestImport,
      dismissGuestImport,
      importGuestPacks,
      activeRun,
      beginRun,
      updateActiveRun,
      finishRun,
      auth,
      authLoading,
      sessionExpired,
      refreshAuth,
      signOut,
      dataVersion,
      bumpData,
    }),
    [
      screen,
      params,
      navigate,
      goBack,
      online,
      hydrated,
      packs,
      savePack,
      deletePack,
      attempts,
      runs,
      review,
      exams,
      setExams,
      reloadLocal,
      pendingGuestImport,
      dismissGuestImport,
      importGuestPacks,
      activeRun,
      beginRun,
      updateActiveRun,
      finishRun,
      auth,
      authLoading,
      sessionExpired,
      refreshAuth,
      signOut,
      dataVersion,
      bumpData,
    ],
  );

  /* ----------------------------- rendering ----------------------------- */
  const routeKey = `${screen}:${params.libraryId ?? ""}:${params.challengeCode ?? ""}:${params.focus ?? ""}:${params.packId ?? ""}:${params.editPackId ?? ""}:${params.reviewTab ?? ""}`;

  const content = (() => {
    if (!hydrated || authLoading) return <AuthSkeleton />;

    switch (screen) {
      case "home":
        return <HomeScreen />;
      case "packs":
        return <PacksScreen />;
      case "create":
        return <CreatePackScreen />;
      case "import":
        return <ImportScreen />;
      case "picture":
        return <PictureEditorScreen />;
      case "library":
        return params.libraryId ? <LibraryPackScreen libraryId={params.libraryId} /> : <LibraryScreen />;
      case "challenge":
        return <ChallengeLandingScreen code={params.challengeCode ?? ""} />;
      case "challenges":
        return <ChallengesScreen />;
      case "leaderboard":
        return <LeaderboardScreen />;
      case "mistakes":
        return <MistakesScreen />;
      case "night-before":
        return <NightBeforeScreen />;
      case "progress":
        return <ProgressScreen focus={params.focus} />;
      case "settings":
        return <SettingsScreen />;
      case "feedback":
        return <FeedbackScreen />;
      case "support":
        return <SupportScreen />;
      case "setup":
      case "study":
      case "summary":
        return <StudyFlow summaryData={summaryData} />;
      case "auth":
        return <AuthScreen />;
      case "change-password":
        return <ChangePasswordScreen />;
      case "review":
        return <ReviewsScreen initialTab={params.reviewTab} />;
      case "reports":
        return <ReportsScreen />;
      case "admin-overview":
        return <AdminOverviewScreen />;
      case "admin-users":
        return <AdminUsersScreen />;
      case "admin-library":
        return <AdminLibraryScreen />;
      case "admin-feedback":
        return <AdminFeedbackScreen />;
      case "admin-access-codes":
        return <AdminAccessCodesScreen />;

      default:
        return <HomeScreen />;
    }
  })();

  // Study flow drives its own card/reveal choreography; the CSS cascade
  // would fight its layout, so only light up ordinary screens.
  const isFocusScreen =
    screen === "setup" || screen === "study" || screen === "summary" || screen === "night-before";

  return (
    <AppContext.Provider value={app}>
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={routeKey}
            className={isFocusScreen ? undefined : "screen-intro"}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3, ease: MOTION_EASE.reveal }}
          >
            {content}
          </motion.div>
        </AnimatePresence>
      </AppShell>

      <Toaster />

      {/* Session expired notice */}
      <AnimatePresence>
        {sessionExpired && !auth ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed inset-x-3 bottom-[calc(5.5rem+var(--safe-bottom))] z-50 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-warning/40 bg-cloud px-4 py-3 shadow-[0_20px_48px_-18px_rgba(25,23,31,0.45)] lg:bottom-6"
            role="alert"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">Your session has ended.</p>
              <p className="mt-0.5 text-xs leading-5 text-ink/60">
                Sign in again to keep syncing. Guest packs on this device are still here.
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                size="sm"
                onClick={() => {
                  setSessionExpired(false);
                  navigate("auth");
                }}
              >
                Sign in
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSessionExpired(false)}>
                Dismiss
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Sign out confirm */}
      <Dialog
        open={signOutOpen}
        onClose={() => setSignOutOpen(false)}
        title="Sign out?"
        description="This clears the account's data stored on this device (packs, history and review state). Anything already created as a guest stays on the device."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSignOutOpen(false)}>
              Stay signed in
            </Button>
            <Button variant="destructive" onClick={() => void confirmSignOut()}>
              Sign out
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-2 rounded-xl bg-lilac-mist/60 px-3 py-2 text-xs text-ink/70">
          <CheckCircle2 className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          Packs you created while signed in are already saved to your account.
        </div>
      </Dialog>

      {/* One-time guest import offer after sign-up / first sign-in with guest data */}
      <Dialog
        open={pendingGuestImport && Boolean(auth)}
        onClose={() => {
          if (!importing) dismissGuestImport();
        }}
        title="Bring your guest packs with you?"
        description="You created packs on this device before signing in. Import them once into your account so they sync across devices, safe to try again if the connection drops."
        footer={
          <>
            <Button variant="ghost" disabled={importing} onClick={dismissGuestImport}>
              Not now
            </Button>
            <Button loading={importing} onClick={() => void confirmGuestImport()}>
              Import {packs.length} {packs.length === 1 ? "pack" : "packs"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {importError ? (
            <div className="animate-crudd-shake">
              <Notice tone="error">{importError}</Notice>
            </div>
          ) : null}
          <ul className="max-h-56 space-y-1.5 overflow-y-auto">
            {packs.slice(0, 8).map((pack) => (
              <li
                key={pack.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border-soft bg-cloud px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate text-ink">{pack.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink/50">
                  {pack.cards.length} {pack.cards.length === 1 ? "card" : "cards"}
                </span>
              </li>
            ))}
          </ul>
          {packs.length > 8 ? <p className="text-xs text-ink/50">and {packs.length - 8} more…</p> : null}
          <p className="text-xs leading-5 text-ink/50">
            Text cards import into your account. Picture cards stay on this device for now. Your guest copies remain on the device
            too, so nothing is lost if you change your mind.
          </p>
        </div>
      </Dialog>

      {importNote && !pendingGuestImport ? (
        <span className="sr-only" role="status">
          {importNote}
        </span>
      ) : null}

      <AiCardsGuideDialog open={aiGuideOpen} onClose={closeAiGuide} onContinue={startWithAiGuide} />
    </AppContext.Provider>
  );
}

export default function Page() {
  return <CruddApp />;
}
