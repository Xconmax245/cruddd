"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  ChevronRight,
  Clock,
  Flame,
  Keyboard,
  Layers,
  RotateCcw,
  Share2,
  Shuffle,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { lagosDateOf } from "@/backend/core/dates";
import { effectiveCorrect } from "@/backend/core/grade";
import {
  buildRetryRun,
  createRunState,
  currentItem,
  nextCard,
  overrideCurrent,
  submitCurrent,
} from "@/backend/core/run-engine";
import {
  orderCardsByPriority,
  shuffle,
  TIMER_CUSTOM_MAX,
  TIMER_CUSTOM_MIN,
  TIMER_PRESETS_SECONDS,
  type OrderingInput,
} from "@/backend/core/study";
import { LIMITS, type Confidence, type PackMode, type StudyOrder } from "@/backend/core/types";
import { api, ApiClientError, type LibraryDetail } from "@/lib/api";
import { useApp, type RunRecordInput, type StudyItem } from "@/lib/app-context";
import type { LocalCard, LocalPack } from "@/lib/guest-store";
import { NumberPopIn, NumberPulse } from "@/components/motion/number-pop-in";
import {
  BackLink,
  Button,
  Dialog,
  EmptyState,
  Label,
  Notice,
  Pill,
  ProgressBar,
  ProgressRing,
  SelectField,
  Surface,
  SwapText,
  toast,
} from "@/components/ui/primitives";
import { formatDuration, pluralize, resultMessage } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { ResultCardPayload } from "@/lib/result-card";
import { ResultCardDialog } from "@/components/share/result-card-dialog";
import { RatingDialog } from "@/components/modals/rating-dialog";
import { SupportDialog } from "@/components/modals/support-dialog";
import {
  getSessionModal,
  loadPromptPrefs,
  markRatingDone,
  markSupportDismissed,
  markSupportFollowed,
  markSupportShown,
  pickSummaryModal,
  promptIdentity,
  savePromptPrefs,
  setSessionModal,
} from "@/lib/prompts";

type StudyChoice = PackMode | "revision";

const MODE_OPTIONS: Array<{ id: StudyChoice; label: string; hint: string }> = [
  { id: "normal", label: "Normal quiz", hint: "See the question, then type the answer." },
  { id: "reverse", label: "Reverse quiz", hint: "See the answer, then type the question." },
  {
    id: "revision",
    label: "Revision · flip cards",
    hint: "See the question, tap to flip for the answer. No typing, score or timer.",
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

interface StudySource {
  packRef: string;
  packId: string;
  packTitle: string;
  cards: LocalCard[];
  isLibrary: boolean;
}

function localCardsToStudyItems(cards: LocalCard[]): StudyItem[] {
  const items: StudyItem[] = [];
  for (const card of cards) {
    if (card.type === "picture" && card.masks && card.masks.length > 0) {
      card.masks.forEach((mask, index) => {
        items.push({
          card_ref: `${card.id}#${mask.id}`,
          cardId: card.id,
          question: card.question || "What is highlighted?",
          answer: mask.answer,
          alternatives: [],
          source: card.source,
          topic: card.topic,
          type: "picture",
          reversible: false,
          imageDataUrl: card.imageDataUrl,
          masks: card.masks,
          highlightMaskId: mask.id,
          boxIndex: index,
          boxCount: card.masks!.length,
        });
      });
    } else if (card.type === "picture") {
      items.push({
        card_ref: card.id,
        cardId: card.id,
        question: card.question || "What is shown?",
        answer: card.answer,
        alternatives: [],
        source: card.source,
        topic: card.topic,
        type: "picture",
        reversible: false,
        imageDataUrl: card.imageDataUrl,
        masks: [],
      });
    } else {
      items.push({
        card_ref: card.id,
        cardId: card.id,
        question: card.question,
        answer: card.answer,
        alternatives: card.alternatives,
        source: card.source,
        topic: card.topic,
        type: "text",
        reversible: card.reversible,
      });
    }
  }
  return items;
}

function libraryToStudyItems(detail: LibraryDetail): StudyItem[] {
  const statsByRef = new Map((detail.card_stats ?? []).map((s) => [s.card_ref, s]));
  return (detail.snapshot.cards ?? []).map((c) => {
    const stat = statsByRef.get(c.id);
    return {
      card_ref: c.id,
      cardId: c.id,
      question: c.question,
      answer: c.answer,
      alternatives: c.alternatives ?? [],
      source: c.source,
      topic: c.topic,
      type: c.type,
      reversible: c.reversible,
      image_path: c.image_path,
      classStats: stat && stat.total >= 5 ? { total: stat.total, wrong: stat.wrong, wrong_pct: stat.wrong_pct } : undefined,
    };
  });
}

function pictureCount(items: StudyItem[]): number {
  return new Set(items.filter((i) => i.type === "picture").map((i) => i.cardId)).size;
}

function itemEligible(item: StudyItem, mode: PackMode): boolean {
  if (mode === "reverse") return item.type === "text" && item.reversible;
  return true;
}

function shuffleItems<T>(items: T[]): T[] {
  return shuffle(items, Math.random);
}

/* ------------------------------------------------------------------ */
/* Flow root                                                            */
/* ------------------------------------------------------------------ */

export function StudyFlow({ summaryData }: { summaryData: RunRecordInput | null }) {
  const { screen, activeRun } = useApp();
  if (screen === "study") return activeRun?.revision ? <RevisionRunScreen /> : <StudyRunScreen />;
  if (screen === "summary") return <SummaryScreen data={summaryData} />;
  return <StudySetupScreen />;
}

/* ------------------------------------------------------------------ */
/* Setup                                                                */
/* ------------------------------------------------------------------ */

function StudySetupScreen() {
  const { packs, params, auth, navigate, review, attempts, beginRun, activeRun, dataVersion } = useApp();
  const requestedPack = params.packId ?? "";

  const [source, setSource] = useState<StudySource | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [libraryDetail, setLibraryDetail] = useState<LibraryDetail | null>(null);
  const [sourceKey, setSourceKey] = useState<string>(() =>
    requestedPack ? requestedPack : (packs[0]?.id ?? "__none__"),
  );
  const [mode, setMode] = useState<PackMode>("normal");
  const [revision, setRevision] = useState(false);
  const [order, setOrder] = useState<StudyOrder>("shuffled");
  const [timerChoice, setTimerChoice] = useState<"off" | "15" | "30" | "60" | "custom">("off");
  const [customTimer, setCustomTimer] = useState("45");
  const [countMode, setCountMode] = useState<"all" | "number">("all");
  const [cardCount, setCardCount] = useState<string>("20");
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // Keep selection valid if packs change.
  useEffect(() => {
    if (sourceKey === "__none__" && packs.length > 0) {
      const id = window.setTimeout(() => setSourceKey(requestedPack || packs[0].id), 0);
      return () => window.clearTimeout(id);
    }
  }, [sourceKey, packs, requestedPack]);

  // Resolve the selected source: local pack or library pack (signed in).
  useEffect(() => {
    let cancelled = false;
    const isLibrary = sourceKey.startsWith("lib:");
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (sourceKey === "__none__") {
        setSource(null);
        setLoadingSource(false);
        return;
      }
      if (!isLibrary) {
        const pack = packs.find((p) => p.id === sourceKey) ?? null;
        setSource(pack ? { packRef: `pack:${pack.id}`, packId: pack.id, packTitle: pack.title, cards: pack.cards, isLibrary: false } : null);
        setLoadingSource(false);
        setSourceError(null);
        return;
      }
      if (!auth) {
        setSource(null);
        setLoadingSource(false);
        setSourceError("Sign in to study library packs.");
        return;
      }
      setLoadingSource(true);
      setSourceError(null);
      api<LibraryDetail>(`/api/library/${sourceKey.slice(4)}`)
        .then((detail) => {
          if (cancelled) return;
          setSource({
            packRef: detail.pack_ref,
            packId: detail.library_pack_id,
            packTitle: detail.snapshot.pack.title,
            cards: [],
            isLibrary: true,
          });
          setLibraryDetail(detail);
          setLoadingSource(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setSourceError(err instanceof ApiClientError ? err.message : "Could not load that library pack.");
          setLoadingSource(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [sourceKey, packs, auth, reloadKey, dataVersion]);

  const allItems: StudyItem[] = useMemo(() => {
    if (sourceKey.startsWith("lib:")) {
      return libraryDetail && libraryDetail.library_pack_id === sourceKey.slice(4) ? libraryToStudyItems(libraryDetail) : [];
    }
    const pack: LocalPack | undefined = packs.find((p) => p.id === sourceKey);
    return pack ? localCardsToStudyItems(pack.cards) : [];
  }, [sourceKey, packs, libraryDetail]);

  const quizMode: PackMode = revision ? "normal" : mode;
  const eligible = useMemo(() => allItems.filter((i) => itemEligible(i, quizMode)), [allItems, quizMode]);
  const eligibleCardCount = useMemo(() => new Set(eligible.map((i) => i.cardId)).size, [eligible]);
  const maxCards = Math.max(1, eligibleCardCount);

  // "All cards" is the default; a custom number is clamped to the pack size.
  const count = countMode === "all" ? maxCards : Math.min(Math.max(1, Number(cardCount) || 1), maxCards || 1);

  const effectiveOrder: StudyOrder = auth ? order : "shuffled";
  const timerSeconds = useMemo<number | null>(() => {
    if (timerChoice === "off") return null;
    if (timerChoice === "custom") {
      const n = Number(customTimer);
      if (Number.isInteger(n) && n >= TIMER_CUSTOM_MIN && n <= TIMER_CUSTOM_MAX) return n;
      return null;
    }
    return Number(timerChoice);
  }, [timerChoice, customTimer]);

  const reverseEligible = useMemo(
    () => allItems.filter((i) => i.type === "text" && i.reversible).length,
    [allItems],
  );

  // Switching to reverse with no reversible cards would leave nothing to study.
  useEffect(() => {
    if (mode === "reverse" && reverseEligible === 0 && allItems.length > 0) {
      const id = window.setTimeout(() => setMode("normal"), 0);
      return () => window.clearTimeout(id);
    }
  }, [mode, reverseEligible, allItems.length]);

  const plainSummary = useMemo(() => {
    const packTitle = source?.packTitle ?? "this pack";
    const howMany = count === 1 ? "1 card" : count === eligibleCardCount ? `all ${count} cards` : `${count} cards`;
    const orderText = effectiveOrder === "priority" ? "mistakes first" : "in random order";
    if (revision) {
      return `${howMany} from ${packTitle}, ${orderText}. Tap each card to flip it over at your own pace.`;
    }
    const timerText = timerSeconds === null ? "no timer" : `${timerSeconds} seconds per card`;
    return `${howMany} from ${packTitle}, ${orderText}, ${timerText}.`;
  }, [count, eligibleCardCount, source, effectiveOrder, timerSeconds, revision]);

  const handleStart = async () => {
    setError(null);
    if (!source) {
      setError("Pick a pack first.");
      return;
    }
    if (eligible.length === 0) {
      setError(
        revision
          ? "This pack has no cards to revise yet. Add a card first."
          : mode === "reverse"
            ? "This pack has no reversible text cards. Switch to normal mode, or turn on reverse mode for some cards in the pack editor."
            : "This pack has no cards to study yet. Add a card first.",
      );
      return;
    }
    if (!revision && timerChoice === "custom" && timerSeconds === null) {
      setError(`Custom timer must be a whole number from ${TIMER_CUSTOM_MIN} to ${TIMER_CUSTOM_MAX} seconds.`);
      return;
    }
    setStarting(true);

    // Ordering: signed-in + priority calls the server, which knows review state.
    let ordered = eligible.slice();
    if (effectiveOrder === "priority" && auth && !source.isLibrary) {
      try {
        const res = await api<{ ordered: string[] }>("/api/progress/priority", {
          method: "POST",
          body: { pack_ref: `pack:${source.packId}`, mode: quizMode },
        });
        const rank = new Map(res.ordered.map((ref, i) => [ref, i]));
        ordered.sort((a, b) => (rank.get(a.card_ref) ?? 9999) - (rank.get(b.card_ref) ?? 9999));
      } catch {
        ordered = orderLocally(ordered, review, attempts, source.isLibrary);
      }
    } else if (effectiveOrder === "priority") {
      ordered = orderLocally(ordered, review, attempts, source.isLibrary);
    } else {
      ordered = shuffleItems(ordered);
    }

    // Count is by card: every box of a selected picture card comes along, text
    // cards count one each, so a run of N cards contains exactly N cards' worth of items.
    const picked: StudyItem[] = [];
    let cardsTaken = 0;
    const takenCards = new Set<string>();
    for (const item of ordered) {
      if (!takenCards.has(item.cardId)) {
        if (cardsTaken >= count) continue;
        takenCards.add(item.cardId);
        cardsTaken += 1;
      }
      picked.push(item);
    }
    const finalItems = picked.slice(0, LIMITS.cardsPerPack);

    const settings = {
      mode: quizMode,
      order: effectiveOrder,
      count: Math.min(count, LIMITS.cardsPerPack),
      timer_seconds: revision ? null : timerSeconds,
    };
    const now = Date.now();
    const state = createRunState({ runId: null, settings, items: finalItems, now });
    beginRun({
      state,
      packId: source.packId,
      packRef: source.packRef,
      packTitle: source.packTitle,
      items: finalItems,
      ...(revision ? { revision: true } : {}),
    });
    setStarting(false);
    navigate("study");
  };

  if (packs.length === 0 && !requestedPack) {
    return (
      <div className="mx-auto max-w-3xl">
        <BackLink onClick={() => navigate("home")}>Home</BackLink>
        <Label>Study</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Study a pack.</h1>
        <div className="mt-10">
          <EmptyState
            tone="playful"
            icon={<Brain className="h-6 w-6" aria-hidden="true" />}
            title="You need a pack first."
            body="A pack is a set of cards: a question on one side, an answer on the other. Make one, then come back to study it."
            action="Paste notes"
            onAction={() => navigate("import")}
            secondaryAction="Type cards by hand"
            onSecondaryAction={() => navigate("create")}
          />
        </div>
      </div>
    );
  }

  const supportsReverse = reverseEligible > 0;
  const countPresets = [10, 20, 50].filter((v) => v < maxCards);

  return (
    <div className="mx-auto max-w-2xl">
      {sourceKey.startsWith("lib:") ? (
        <BackLink onClick={() => navigate("library", { libraryId: sourceKey.slice(4) })}>Back to library pack</BackLink>
      ) : (
        <BackLink onClick={() => navigate("packs")}>Back to packs</BackLink>
      )}

      <Label>Study</Label>
      <h1 className="mt-3 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Study a pack.</h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        Pick a pack. The default settings are already the easiest way to study: every card, in random order, no timer.
      </p>

      {activeRun && activeRun.state.phase !== "finished" && (activeRun.state.attempts.length > 0 || activeRun.revision) ? (
        <Surface tone="lilac" className="mt-6 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <p className="text-sm text-ink">
              {activeRun.revision ? "You stopped revising" : "You stopped partway through"} “{activeRun.packTitle}”.
            </p>
            <p className="mt-0.5 text-xs text-ink/60">
              Card {activeRun.state.index + 1} of {activeRun.items.length} is waiting.
            </p>
          </div>
          <Button onClick={() => navigate("study")}>
            {activeRun.revision ? "Continue revising" : "Continue"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </Surface>
      ) : null}

      <div className="mt-8 space-y-4">
        {/* 1. Pack */}
        <Surface className="p-5 sm:p-6">
          <Label>1. Which pack?</Label>
          <div className="mt-3">
            <SelectField
              label="Pack"
              value={sourceKey}
              onChange={(v) => {
                setSourceKey(v);
                setLibraryDetail(null);
                setError(null);
              }}
              options={[
                ...packs.map((p) => ({
                  value: p.id,
                  label: `${p.title} (${pluralize(p.cards.length, "card")})${p.course ? ` · ${p.course}` : ""}`,
                })),
                ...(sourceKey.startsWith("lib:")
                  ? [{ value: sourceKey, label: `${source?.packTitle ?? "Library pack"} (library)` }]
                  : []),
              ]}
            />
          </div>
          {loadingSource ? (
            <p className="mt-3 text-xs text-ink/50">Loading pack…</p>
          ) : sourceError ? (
            <Notice tone="error" className="mt-3" action={<Button size="sm" variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>}>
              {sourceError}
            </Notice>
          ) : source ? (
            <p className="mt-3 text-xs text-ink/55">
              {pluralize(eligibleCardCount, "card")} ready to study
              {pictureCount(allItems) > 0 ? " · includes picture cards" : ""}
            </p>
          ) : null}
        </Surface>

        {/* 2. How to study */}
        <Surface className="p-5 sm:p-6">
          <Label>2. How do you want to study?</Label>

          {/* Direction */}
          <div className="mt-4">
            <p className="text-sm text-ink">Show me…</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {MODE_OPTIONS.map((option) => {
                const active = option.id === (revision ? "revision" : mode);
                const disabled = option.id === "reverse" && !supportsReverse;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      playUiSound("interaction.tap");
                      if (option.id === "revision") {
                        setRevision(true);
                        setMode("normal");
                      } else {
                        setRevision(false);
                        setMode(option.id);
                      }
                    }}
                    aria-pressed={active}
                    disabled={disabled}
                    className={`flex min-h-[64px] flex-col items-start justify-center rounded-2xl border px-4 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      active ? "border-lavender-deep bg-lilac-mist" : "border-border-soft bg-cloud hover:border-ink/25"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm text-ink">
                      {option.id === "revision" ? (
                        <Layers className="h-4 w-4 shrink-0 text-lavender-deep" aria-hidden="true" />
                      ) : option.id === "reverse" ? (
                        <RotateCcw className="h-4 w-4 shrink-0 text-lavender-deep" aria-hidden="true" />
                      ) : (
                        <Brain className="h-4 w-4 shrink-0 text-lavender-deep" aria-hidden="true" />
                      )}
                      {option.label}
                    </span>
                    <span className="mt-1 text-xs text-ink/55">
                      {disabled ? "None of these cards have reverse mode turned on." : option.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Count */}
          <div className="mt-6">
            <p className="text-sm text-ink">How many cards?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={countMode === "all"}
                onClick={() => {
                  playUiSound("interaction.tap");
                  setCountMode("all");
                }}
                className={`min-h-11 rounded-xl border px-4 text-sm tabular-nums transition ${
                  countMode === "all" ? "border-lavender-deep bg-lilac-mist text-ink" : "border-border-soft bg-cloud text-ink/65 hover:border-ink/25"
                }`}
              >
                All ({maxCards})
              </button>
              {countPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={countMode === "number" && count === preset}
                  onClick={() => {
                    playUiSound("interaction.tap");
                    setCountMode("number");
                    setCardCount(String(preset));
                  }}
                  className={`min-h-11 rounded-xl border px-4 text-sm tabular-nums transition ${
                    countMode === "number" && count === preset
                      ? "border-lavender-deep bg-lilac-mist text-ink"
                      : "border-border-soft bg-cloud text-ink/65 hover:border-ink/25"
                  }`}
                >
                  {preset}
                </button>
              ))}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    setCountMode("number");
                    setCardCount(String(Math.max(1, count - 1)));
                  }}
                  aria-label="Fewer cards"
                  className="grid h-11 w-11 place-items-center rounded-xl border border-border-soft bg-cloud text-lg text-ink transition hover:border-lavender-deep"
                >
                  -
                </button>
                <input
                  type="number"
                  min={1}
                  max={maxCards}
                  value={countMode === "all" ? maxCards : cardCount}
                  onChange={(e) => {
                    setCountMode("number");
                    setCardCount(e.target.value);
                  }}
                  aria-label="Number of cards"
                  className="min-h-11 w-16 rounded-xl border border-border-soft bg-cloud px-2 text-center text-sm tabular-nums text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
                />
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    setCountMode("number");
                    setCardCount(String(Math.min(maxCards, count + 1)));
                  }}
                  aria-label="More cards"
                  className="grid h-11 w-11 place-items-center rounded-xl border border-border-soft bg-cloud text-lg text-ink transition hover:border-lavender-deep"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Timer */}
          {revision ? (
            <div className="mt-6">
              <p className="text-sm text-ink">Relaxed revision</p>
              <p className="mt-2 text-xs leading-5 text-ink/55">
                No timer, no typing and no score. Flip each card when you are ready, at your own pace.
              </p>
            </div>
          ) : (
          <div className="mt-6">
            <p className="text-sm text-ink">Timer per card?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  { id: "off", label: "No timer" },
                  ...TIMER_PRESETS_SECONDS.map((s) => ({ id: String(s) as "15" | "30" | "60", label: `${s}s` })),
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((opt) => {
                const active = timerChoice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      playUiSound("interaction.tap");
                      setTimerChoice(opt.id);
                    }}
                    className={`min-h-11 rounded-xl border px-4 text-sm tabular-nums transition ${
                      active ? "border-lavender-deep bg-lilac-mist text-ink" : "border-border-soft bg-cloud text-ink/65 hover:border-ink/25"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <AnimatePresence initial={false}>
              {timerChoice === "custom" ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
                  className="overflow-hidden"
                >
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      type="number"
                      min={TIMER_CUSTOM_MIN}
                      max={TIMER_CUSTOM_MAX}
                      value={customTimer}
                      onChange={(e) => setCustomTimer(e.target.value)}
                      aria-label="Custom timer seconds"
                      className="min-h-11 w-28 rounded-xl border border-border-soft bg-cloud px-3.5 text-sm tabular-nums text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
                    />
                    <span className="text-xs text-ink/55">seconds per card ({TIMER_CUSTOM_MIN} to {TIMER_CUSTOM_MAX})</span>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
            <p className="mt-2 text-xs text-ink/50">
              {timerSeconds === null
                ? "No pressure. Take as long as you need on each card."
                : "If the time runs out, the card counts as missed."}
            </p>
          </div>
          )}

          {/* Order (secondary) */}
          <div className="mt-6 border-t border-border-soft pt-4">
            <button
              type="button"
              onClick={() => {
                playUiSound(showMore ? "overlay.collapse" : "overlay.expand");
                setShowMore((v) => !v);
              }}
              aria-expanded={showMore}
              className="inline-flex min-h-11 items-center gap-1.5 text-xs text-ink/55 transition hover:text-ink"
            >
              {showMore ? "Hide extra settings" : "Extra settings"}
              <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showMore ? "rotate-90" : ""}`} aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
              {showMore ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
                  className="overflow-hidden"
                >
                  <div className="mt-2">
                    <p className="text-sm text-ink">Order</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {(["shuffled", "priority"] as StudyOrder[]).map((option) => {
                        const disabled = option === "priority" && !auth;
                        const active = effectiveOrder === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            disabled={disabled}
                            aria-pressed={active}
                            onClick={() => {
                              playUiSound("interaction.tap");
                              setOrder(option);
                            }}
                            className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-4 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active ? "border-lavender-deep bg-lilac-mist text-ink" : "border-border-soft bg-cloud text-ink/70 hover:border-ink/25"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              {option === "shuffled" ? <Shuffle className="h-4 w-4 text-lavender-deep" aria-hidden="true" /> : <Target className="h-4 w-4 text-lavender-deep" aria-hidden="true" />}
                              {option === "shuffled" ? "Random order" : "Mistakes first"}
                            </span>
                            {active ? <Check className="h-4 w-4 text-lavender-deep" aria-hidden="true" /> : null}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs leading-5 text-ink/50">
                      {auth
                        ? "Mistakes first puts cards you got sure-but-wrong or recently missed at the top."
                        : "Random order only. Sign in to put your mistakes first."}
                    </p>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </Surface>

        {/* Summary + start */}
        <div className="sticky bottom-[calc(1rem+var(--safe-bottom))] z-10 rounded-[22px] border border-border-soft bg-cloud/95 p-4 shadow-[0_18px_44px_-24px_rgba(25,23,31,0.45)] backdrop-blur-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <Label>{revision ? "You’ll revise" : "You’ll study"}</Label>
              <p className="mt-1.5 text-sm text-ink">
                <SwapText text={plainSummary} />
              </p>
            </div>
            <Button size="lg" onClick={() => void handleStart()} disabled={!source || eligible.length === 0 || loadingSource} loading={starting}>
              {revision ? "Start revising" : "Start studying"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          {error ? (
            <div className="mt-3 animate-crudd-shake">
              <Notice tone="error">{error}</Notice>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function orderLocally(items: StudyItem[], review: Record<string, { stage: 0 | 1 | 2 | 3; due_on: string; in_mistake_deck: boolean }>, attempts: Array<{ cardId: string; strictCorrect: boolean; confidence: Confidence | null; answeredAt: string }>, isLibrary: boolean): StudyItem[] {
  const day = lagosDateOf(Date.now());
  const lastByCard = new Map<string, { confidence: Confidence | null; strict_correct: boolean; overridden: boolean; answered_at: string }>();
  for (const a of attempts) {
    const prev = lastByCard.get(a.cardId);
    if (!prev || a.answeredAt > prev.answered_at) {
      lastByCard.set(a.cardId, { confidence: a.confidence, strict_correct: a.strictCorrect, overridden: false, answered_at: a.answeredAt });
    }
  }
  const inputs = items.map((item, index) => {
    const ref = isLibrary ? item.card_ref : item.cardId;
    const rs = review[ref] ?? review[item.cardId] ?? null;
    const last = lastByCard.get(item.cardId) ?? null;
    return {
      card_ref: item.card_ref,
      review_state: rs ? { stage: rs.stage, due_on: rs.due_on, in_mistake_deck: rs.in_mistake_deck } : null,
      last_attempt: last,
      __index: index,
    } satisfies OrderingInput & { __index: number };
  });
  const ordered = orderCardsByPriority(inputs, day);
  const itemByRef = new Map(items.map((i) => [i.card_ref, i]));
  return ordered.map((o) => itemByRef.get(o.card_ref)).filter((i): i is StudyItem => Boolean(i));
}

/* ------------------------------------------------------------------ */
/* Active run                                                           */
/* ------------------------------------------------------------------ */

function StudyRunScreen() {
  const { activeRun, updateActiveRun, finishRun, navigate, auth } = useApp();
  const reduce = useReducedMotion();
  const { playSound } = useSensoryUI();
  const [typed, setTyped] = useState("");
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [confidenceHint, setConfidenceHint] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [exitOpen, setExitOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timeoutFiredFor = useRef<string | null>(null);

  const run = activeRun;
  const state = run?.state ?? null;
  const item = state ? (currentItem(state) as StudyItem | null) : null;

  const timer = state?.settings.timer_seconds ?? null;
  // Public pack links always use the guest study flow (single Submit button,
  // no confidence or override) even if the visitor happens to be signed in.
  const signedIn = Boolean(auth) && !(run?.packRef.startsWith("public:") ?? false);

  // Timestamp ticker (cheap re-render every 200ms while a timer runs).
  useEffect(() => {
    if (!timer || !state || state.phase !== "question") return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [timer, state]);

  // Focus the answer input whenever a fresh card appears.
  useEffect(() => {
    if (state?.phase === "question") inputRef.current?.focus();
  }, [state?.index, state?.phase]);

  const doSubmit = useCallback(
    (value: string, conf: Confidence | null, at: number) => {
      if (!run || run.state.phase !== "question") return;
      const next = submitCurrent(run.state, { typed: value, confidence: conf, now: at, signedIn });
      updateActiveRun({ ...run, state: next });
    },
    [run, signedIn, updateActiveRun],
  );

  // Auto-submit on timeout.
  useEffect(() => {
    if (!run || !timer || run.state.phase !== "question" || !item) return;
    const key = `${run.state.index}:${run.state.cardShownAt}`;
    if (timeoutFiredFor.current === key) return;
    const remaining = run.state.cardShownAt + timer * 1000 - now;
    if (remaining <= 0) {
      timeoutFiredFor.current = key;
      const id = window.setTimeout(() => {
        doSubmit(typed, confidence, run.state.cardShownAt + timer * 1000 + 1);
        void playSound("notification.warning");
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [now, run, timer, item, typed, confidence, doSubmit, playSound]);

  // Sound on result phase.
  const lastAttempt = state && state.phase === "result" ? state.attempts[state.attempts.length - 1] : null;
  const lastAttemptKey = lastAttempt ? `${state?.index}:${lastAttempt.answered_at}` : null;
  const soundedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!lastAttemptKey || !lastAttempt) return;
    if (soundedFor.current === lastAttemptKey) return;
    soundedFor.current = lastAttemptKey;
    void playSound(lastAttempt.strict_correct ? "notification.success" : "notification.warning");
  }, [lastAttemptKey, lastAttempt, playSound]);

  if (!run || !state || !item) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          title="Nothing to study right now."
          body="Pick a pack and start studying. Each card shows one side and asks you to type the other."
          action="Pick a pack"
          onAction={() => navigate("setup")}
        />
      </div>
    );
  }

  const total = state.items.length;
  const index = state.index;
  const isResult = state.phase === "result";
  const isLast = index + 1 >= total;
  const prompt = state.mode === "reverse" ? item.answer : item.question;
  const expected = state.mode === "reverse" ? item.question : item.answer;
  const remainingMs = timer ? Math.max(0, state.cardShownAt + timer * 1000 - now) : null;
  const secondsLeft = remainingMs !== null ? Math.ceil(remainingMs / 1000) : null;
  const timerFraction = timer && remainingMs !== null ? remainingMs / (timer * 1000) : 0;
  const lowTime = secondsLeft !== null && secondsLeft <= 5;

  const nowMs = () => Date.now();
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isResult) {
      handleNext();
      return;
    }
    if (signedIn && confidence === null && typed.trim() !== "") {
      setConfidenceHint(true);
      window.setTimeout(() => setConfidenceHint(false), 500);
      return;
    }
    doSubmit(typed, signedIn ? (confidence ?? "guessing") : null, nowMs());
  };

  const handleNext = () => {
    if (!run.state || run.state.phase !== "result") return;
    const at = Date.now();
    const next = nextCard(run.state, at);
    if (next.phase === "finished") {
      finishRun({
        runId: run.state.runId ?? `run_${next.startedAt}`,
        packRef: run.packRef,
        packTitle: run.packTitle,
        packId: run.packId,
        mode: next.mode,
        settings: next.settings,
        items: run.items,
        state: next,
        finishedAtMs: at,
        completed: true,
      });
      return;
    }
    updateActiveRun({ ...run, state: next });
    setTyped("");
    setConfidence(null);
    setConfidenceHint(false);
    setNow(at);
    timeoutFiredFor.current = null;
    inputRef.current?.focus();
  };

  const handleOverride = () => {
    if (!run.state) return;
    const next = overrideCurrent(run.state, { signedIn: true });
    updateActiveRun({ ...run, state: next });
    toast({ title: "Marked as correct", description: "Your override is stored separately from the strict result.", tone: "success" });
  };

  const handleLeave = () => {
    setExitOpen(false);
    if (run.state.attempts.length > 0) {
      // Record the partial run honestly, then end the session.
      finishRun({
        runId: run.state.runId ?? `run_${run.state.startedAt}`,
        packRef: run.packRef,
        packTitle: run.packTitle,
        packId: run.packId,
        mode: run.state.mode,
        settings: run.state.settings,
        items: run.items,
        state: run.state,
        finishedAtMs: Date.now(),
        completed: false,
      });
      return;
    }
    updateActiveRun(null);
    navigate("setup");
  };

  const effective = lastAttempt ? effectiveCorrect(lastAttempt.strict_correct, lastAttempt.overridden) : false;
  const highlightMaskId = item.highlightMaskId;
  const masks = item.masks ?? [];

  return (
    <div className="mx-auto max-w-2xl">
      {/* top bar */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            setExitOpen(true);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-ink/55 transition hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Exit
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-ink/55">
            <span className="text-ink">{index + 1}</span> / {total}
          </span>
          {timer && !isResult ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs tabular-nums transition-colors ${
                lowTime ? "bg-error/15 text-error" : "bg-lilac-mist text-ink"
              }`}
              aria-live="off"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <NumberPulse value={`${secondsLeft}s`} />
            </span>
          ) : timer ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-3 py-1.5 text-xs text-ink/50">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {timer}s
            </span>
          ) : null}
        </div>
      </div>

      {/* progress */}
      <div className="mb-6 flex items-center gap-3">
        <ProgressBar value={index + (isResult ? 1 : 0)} max={total} label="Progress" tone={isResult && effective ? "success" : "lavender"} className="flex-1" />
        {timer && remainingMs !== null ? (
          <ProgressRing value={remainingMs} max={timer * 1000} size={30} stroke={3} tone={lowTime ? "var(--color-error)" : "var(--color-info)"} />
        ) : null}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${index}-${state.cardShownAt}`}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 34, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -34, scale: 0.985 }}
          transition={{ duration: 0.3, ease: MOTION_EASE.standard }}
        >
          <div
            className={`relative overflow-hidden rounded-[28px] border bg-cloud p-6 shadow-[0_22px_60px_-32px_rgba(25,23,31,0.35)] transition-colors sm:p-10 ${
              isResult
                ? effective
                  ? "border-success/50"
                  : "animate-crudd-shake border-error/50"
                : "border-border-soft"
            }`}
          >
            {/* timer hairline */}
            {timer && !isResult ? (
              <motion.span
                className={`absolute inset-x-0 top-0 h-1 origin-left ${lowTime ? "bg-error" : "bg-lavender-deep"}`}
                style={{ transform: `scaleX(${timerFraction})` }}
                aria-hidden="true"
              />
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-lilac-mist px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
                  {state.mode === "reverse" ? "Reverse · type the question" : item.type === "picture" ? "Picture · what is highlighted?" : "Type the answer"}
                </span>
                {item.type === "picture" && item.boxCount ? (
                  <span className="rounded-full bg-lime/60 px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink">
                    Box {(item.boxIndex ?? 0) + 1} of {item.boxCount}
                  </span>
                ) : null}
                {item.reversible && state.mode === "normal" && item.type === "text" ? (
                  <span className="rounded-full bg-surface-muted px-3 py-1 text-[10px] text-ink/55">Reversible</span>
                ) : null}
              </div>
              {item.topic ? <span className="text-xs text-ink/50">{item.topic}</span> : null}
            </div>

            {/* Picture card */}
            {item.type === "picture" && (item.imageDataUrl || item.image_path) ? (
              <div className="relative mt-7 overflow-hidden rounded-2xl border border-border-soft bg-surface-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imageDataUrl ?? item.image_path ?? ""}
                  alt="Picture card"
                  className="block max-h-[46vh] w-full object-contain"
                  draggable={false}
                />
                {masks.map((mask) => {
                  const isTarget = mask.id === highlightMaskId;
                  return (
                    <motion.span
                      key={mask.id}
                      className={`absolute rounded-lg border-[3px] ${
                        isTarget
                          ? "border-lime bg-lime/15 shadow-[0_0_0_3px_rgba(199,243,107,0.45)]"
                          : isResult
                            ? "border-cloud/40 border-dashed"
                            : "border-transparent"
                      }`}
                      style={{ left: `${mask.x * 100}%`, top: `${mask.y * 100}%`, width: `${mask.w * 100}%`, height: `${mask.h * 100}%` }}
                      animate={isTarget && !reduce && !isResult ? { opacity: [1, 0.72, 1] } : { opacity: 1 }}
                      transition={isTarget && !reduce && !isResult ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
                    >
                      {isTarget && !isResult ? (
                        <span className="absolute -top-3 left-1/2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-lime shadow-sm" aria-hidden="true" />
                      ) : null}
                      {isResult && isTarget ? (
                        <span className="absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-[11px] text-cloud">
                          {expected}
                        </span>
                      ) : null}
                    </motion.span>
                  );
                })}
              </div>
            ) : null}

            {/* Prompt */}
            <div className={item.type === "picture" && (item.imageDataUrl || item.image_path) ? "mt-6" : "mt-8"}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.h1
                  key={`prompt-${index}`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12 }}
                  transition={{ duration: 0.28, ease: MOTION_EASE.standard }}
                  className="font-display text-3xl leading-[1.12] tracking-[-0.01em] text-ink sm:text-[2.6rem]"
                >
                  {item.type === "picture" && (item.imageDataUrl || item.image_path)
                    ? item.question || "What is highlighted?"
                    : prompt}
                </motion.h1>
              </AnimatePresence>
            </div>

            {/* Confidence (signed-in only) */}
            {signedIn && !isResult ? (
              <div className={`mt-8 rounded-2xl ${confidenceHint ? "animate-crudd-shake" : ""}`}>
                <p className="text-xs text-ink/60">
                  Before you answer: how sure are you?
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Confidence">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={confidence === "sure"}
                    onClick={() => {
                      playUiSound("interaction.toggle");
                      setConfidence("sure");
                      setConfidenceHint(false);
                      inputRef.current?.focus();
                    }}
                    className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border text-sm transition ${
                      confidence === "sure"
                        ? "border-ink bg-ink text-cloud"
                        : "border-border-soft bg-cloud text-ink/70 hover:border-ink/30"
                    }`}
                  >
                    <Flame className="h-4 w-4" aria-hidden="true" />
                    Sure
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={confidence === "guessing"}
                    onClick={() => {
                      playUiSound("interaction.toggle");
                      setConfidence("guessing");
                      setConfidenceHint(false);
                      inputRef.current?.focus();
                    }}
                    className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border text-sm transition ${
                      confidence === "guessing"
                        ? "border-lime bg-lime text-ink"
                        : "border-border-soft bg-cloud text-ink/70 hover:border-ink/30"
                    }`}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Guessing
                  </button>
                </div>
                {confidenceHint ? (
                  <p role="alert" className="mt-2 text-xs text-error">
                    Pick Sure or Guessing first, it decides what gets priority next time.
                  </p>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-7">
              <label htmlFor="study-answer" className="mb-2 flex items-center justify-between text-xs text-ink/70">
                <span>{state.mode === "reverse" ? "Your question" : item.type === "picture" && item.boxCount ? "Name the highlighted structure" : "Your answer"}</span>
                <span className="hidden items-center gap-1 text-[11px] text-ink/40 sm:inline-flex">
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  Enter {isResult ? "for next card" : "to submit"}
                </span>
              </label>
              <div className="relative">
                <input
                  id="study-answer"
                  ref={inputRef}
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  readOnly={isResult}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint={isResult ? "next" : "send"}
                  placeholder={state.mode === "reverse" ? "Type the question…" : "Type your answer…"}
                  aria-invalid={isResult && !effective}
                  className={`min-h-14 w-full rounded-2xl border bg-cloud px-4 text-base text-ink outline-none transition duration-200 placeholder:text-ink/32 focus:ring-4 focus:ring-lilac-mist sm:text-lg ${
                    isResult
                      ? effective
                        ? "border-success/60 bg-success/5"
                        : "border-error/60 bg-error/5"
                      : "border-border-soft hover:border-ink/20 focus:border-lavender-deep"
                  }`}
                />
                {isResult ? (
                  <span
                    className={`pointer-events-none absolute right-4 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full ${
                      effective ? "bg-success text-cloud" : "bg-error text-cloud"
                    }`}
                    aria-hidden="true"
                  >
                    {effective ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  </span>
                ) : null}
              </div>

              {/* Result panel */}
              <AnimatePresence initial={false}>
                {isResult && lastAttempt ? (
                  <motion.div
                    key="feedback"
                    initial={{ opacity: 0, y: 10, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -6, height: 0 }}
                    transition={{ duration: 0.28, ease: MOTION_EASE.standard }}
                    className="overflow-hidden"
                  >
                    <div
                      role="status"
                      className={`mt-4 rounded-2xl border p-4 sm:p-5 ${
                        effective ? "border-success/30 bg-success/8" : "border-error/30 bg-error/8"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-center gap-2 text-sm text-ink">
                          {effective ? (
                            <>
                              <Check className="h-4 w-4 text-success" aria-hidden="true" />
                              {lastAttempt.overridden && !lastAttempt.strict_correct ? "Counted as correct (your override)." : "Correct."}
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="h-4 w-4 text-error" aria-hidden="true" />
                              {lastAttempt.timed_out ? "Time is up." : "Not quite."}
                            </>
                          )}
                        </p>
                        {lastAttempt.timed_out ? <Pill tone="error">Timed out</Pill> : null}
                      </div>

                      <div className="mt-3 text-sm leading-6">
                        <span className="text-[11px] uppercase tracking-[0.14em] text-ink/45">
                          {state.mode === "reverse" ? "Question" : "Correct answer"}{" "}
                        </span>
                        <span className="text-ink">{expected}</span>
                      </div>
                      {state.mode === "normal" && item.alternatives.length > 0 ? (
                        <p className="mt-1 text-xs leading-5 text-ink/60">
                          Also accepted: {item.alternatives.join("; ")}
                        </p>
                      ) : null}
                      {item.source ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-cloud/70 px-2.5 py-1 text-[11px] text-ink/60">
                          <Target className="h-3 w-3" aria-hidden="true" />
                          Source: {item.source}
                        </p>
                      ) : null}

                      {item.classStats && item.classStats.total >= 5 ? (
                        <motion.div
                          initial={{ opacity: 0, y: 8, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ duration: 0.34, ease: MOTION_EASE.spring, delay: 0.08 }}
                          className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-lavender/55 bg-lilac-mist/60 px-3.5 py-2.5 text-xs text-ink"
                        >
                          <span className="inline-flex items-center gap-1.5 text-ink/80">
                            <Users className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
                            Your class missed this
                          </span>
                          <span className="inline-flex items-baseline gap-1 text-ink/75">
                            <span className="font-display text-xl leading-none text-ink">
                              <NumberPopIn value={`${item.classStats.wrong_pct}%`} delay={0.12} />
                            </span>
                            got this wrong
                          </span>
                          <span className="ml-auto rounded-full bg-cloud/75 px-2 py-0.5 text-[10px] text-ink/50">
                            {pluralize(item.classStats.total, "classmate")} · totals only
                          </span>
                        </motion.div>
                      ) : null}

                      {lastAttempt.strict_correct === false && !lastAttempt.overridden && !lastAttempt.timed_out && signedIn ? (
                        <button
                          type="button"
                          onClick={() => {
                            playUiSound("interaction.confirm");
                            handleOverride();
                          }}
                          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg text-xs text-ink/65 underline decoration-ink/25 underline-offset-4 transition hover:text-ink hover:decoration-ink"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
                          I was right (count it)
                        </button>
                      ) : null}
                      {lastAttempt.overridden ? (
                        <p className="mt-3 text-[11px] text-ink/50">Strict grading still records this as a miss on your scoreboard.</p>
                      ) : null}
                      {!signedIn ? (
                        <p className="mt-3 text-[11px] leading-5 text-ink/45">
                          Minor typos are forgiven, but meaningful symbols and word order still count. Sign in to get “I was
                          right” overrides, confidence tracking and spaced review.
                        </p>
                      ) : null}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] leading-5 text-ink/40">
                  {isResult
                    ? isLast
                      ? "Last card. Tap Finish to see how you did."
                      : "Press Enter or tap Next to keep going."
                    : "Type the answer, then press Enter. Minor typos are forgiven."}
                </p>
                <Button type="submit" size="lg">
                  {isResult ? (isLast ? "Finish" : "Next card") : "Check answer"}
                  {isResult ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </div>
            </form>
          </div>
        </motion.div>
      </AnimatePresence>

      <Dialog
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Stop studying?"
        description={
          state.attempts.length > 0
            ? "The cards you already answered are saved. Cards you did not reach will not be counted."
            : "You have not answered any cards yet, so nothing is lost."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setExitOpen(false)}>
              Keep going
            </Button>
            <Button variant="destructive" onClick={handleLeave}>
              Stop studying
            </Button>
          </>
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Revision (ungraded flip cards)                                      */
/* ------------------------------------------------------------------ */

function RevisionRunScreen() {
  const { activeRun, updateActiveRun, navigate } = useApp();
  const reduce = useReducedMotion();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [exitOpen, setExitOpen] = useState(false);

  const run = activeRun;
  const state = run?.state ?? null;
  const items = run?.items ?? [];
  const total = items.length;
  const index = state?.index ?? 0;
  const done = Boolean(state && (state.phase === "finished" || index >= total));
  const item = !done && state ? ((items[index] as StudyItem | undefined) ?? null) : null;
  const cardKey = state ? `${state.index}:${state.startedAt}` : "";
  const revealed = revealedKey === cardKey;

  const goToIndex = useCallback(
    (nextIndex: number) => {
      if (!run || !run.state) return;
      updateActiveRun({
        ...run,
        state: {
          ...run.state,
          index: Math.max(0, Math.min(nextIndex, items.length)),
          phase: nextIndex >= items.length ? "finished" : "question",
          cardShownAt: Date.now(),
        },
      });
      setRevealedKey(null);
    },
    [run, items.length, updateActiveRun],
  );

  const handleNext = useCallback(() => {
    if (done || !state) return;
    goToIndex(index + 1);
  }, [done, state, index, goToIndex]);

  const handlePrev = useCallback(() => {
    if (index <= 0) return;
    goToIndex(index - 1);
  }, [index, goToIndex]);

  const toggleReveal = useCallback(() => {
    if (done) return;
    setRevealedKey((current) => (current === cardKey ? null : cardKey));
  }, [done, cardKey]);

  useEffect(() => {
    if (done) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === " " || event.key === "Enter") {
        if (target?.tagName === "BUTTON") return;
        event.preventDefault();
        playUiSound("interaction.tap");
        toggleReveal();
      } else if (event.key === "ArrowRight") {
        if (!revealed) return;
        event.preventDefault();
        handleNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, revealed, toggleReveal, handleNext, handlePrev]);

  if (!run || !state || items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          title="Nothing to revise right now."
          body="Pick a pack and start a revision session to flip through its cards."
          action="Pick a pack"
          onAction={() => navigate("setup")}
        />
      </div>
    );
  }

  const leave = () => {
    setExitOpen(false);
    updateActiveRun(null);
    navigate("setup");
  };

  if (done) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-ink/55">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Revision
          </span>
          <span className="text-xs tabular-nums text-ink/55">
            {total} / {total}
          </span>
        </div>
        <Surface className="mt-6 flex flex-col items-center px-6 py-12 text-center sm:px-10">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-lime text-ink">
            <Check className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-4xl leading-none tracking-[-0.03em] text-ink sm:text-5xl">
            Revision complete
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-6 text-ink/60">
            You flipped through {pluralize(total, "card")} from “{run.packTitle}”. No score, no pressure.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            <Button onClick={() => goToIndex(0)} iconLeft={<RotateCcw className="h-4 w-4" aria-hidden="true" />}>
              Revise again
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                updateActiveRun(null);
                navigate("setup");
              }}
            >
              Study setup
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                updateActiveRun(null);
                navigate("packs");
              }}
            >
              Back to packs
            </Button>
          </div>
        </Surface>
      </div>
    );
  }

  if (!item) return null;

  const imageSrc = item.type === "picture" ? (item.imageDataUrl ?? item.image_path ?? null) : null;
  const masks = item.masks ?? [];
  const highlightMaskId = item.highlightMaskId;
  const promptText = item.question || "What is highlighted?";

  return (
    <div className="mx-auto max-w-2xl">
      {/* top bar */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            setExitOpen(true);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-ink/55 transition hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Exit
        </button>
        <div className="flex items-center gap-3">
          <Pill tone="outline">Revision</Pill>
          <span className="text-xs tabular-nums text-ink/55">
            <span className="text-ink">{index + 1}</span> / {total}
          </span>
        </div>
      </div>

      <div className="mb-6 flex items-center gap-3">
        <ProgressBar
          value={index + (revealed ? 1 : 0)}
          max={total}
          label="Revision progress"
          tone="lavender"
          className="flex-1"
        />
      </div>

      {/* Flip card */}
      <div style={{ perspective: reduce ? undefined : "1500px" }}>
        <motion.button
          key={index}
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            toggleReveal();
          }}
          aria-label={revealed ? "Hide answer and show the question" : "Reveal the answer"}
          aria-expanded={revealed}
          className="relative block w-full rounded-[28px] text-left outline-none focus-visible:ring-4 focus-visible:ring-lilac-mist"
          style={{ transformStyle: "preserve-3d" }}
          initial={false}
          animate={{ rotateY: revealed ? 180 : 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.55, ease: MOTION_EASE.standard }}
        >
          {/* Front: question only */}
          <div
            aria-hidden={revealed}
            className="relative flex min-h-[340px] flex-col overflow-hidden rounded-[28px] border border-border-soft bg-cloud p-6 shadow-[0_22px_60px_-32px_rgba(25,23,31,0.35)] sm:min-h-[400px] sm:p-9"
            style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-lilac-mist px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
                {item.type === "picture" ? "Picture · question" : "Question"}
              </span>
              {item.topic ? <span className="text-xs text-ink/50">{item.topic}</span> : null}
            </div>

            {imageSrc ? (
              <div className="relative mt-6 overflow-hidden rounded-2xl border border-border-soft bg-surface-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageSrc} alt="Picture card" className="block max-h-[40vh] w-full object-contain" draggable={false} />
                {masks.map((mask) =>
                  mask.id === highlightMaskId ? (
                    <span
                      key={mask.id}
                      className="absolute rounded-lg border-[3px] border-lime bg-lime/15 shadow-[0_0_0_3px_rgba(199,243,107,0.45)]"
                      style={{ left: `${mask.x * 100}%`, top: `${mask.y * 100}%`, width: `${mask.w * 100}%`, height: `${mask.h * 100}%` }}
                      aria-hidden="true"
                    />
                  ) : null,
                )}
              </div>
            ) : null}

            <h1
              className={`${imageSrc ? "mt-5" : "mt-8"} font-display text-3xl leading-[1.12] tracking-[-0.01em] text-ink sm:text-[2.5rem]`}
            >
              {item.type === "picture" ? item.question || "What is highlighted?" : item.question}
            </h1>

            <p className="mt-auto inline-flex items-center gap-2 pt-7 text-xs text-ink/45">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Tap the card to reveal the answer
            </p>
          </div>

          {/* Back: answer */}
          <div
            aria-hidden={!revealed}
            className="absolute inset-0 flex min-h-[340px] flex-col overflow-y-auto rounded-[28px] border border-lavender/60 bg-lilac-mist/45 p-6 shadow-[0_22px_60px_-32px_rgba(25,23,31,0.35)] sm:min-h-[400px] sm:p-9"
            style={{
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
              transform: "rotateY(180deg)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-cloud px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
                Answer
              </span>
              {item.topic ? <span className="text-xs text-ink/50">{item.topic}</span> : null}
            </div>

            <p className="mt-5 text-xs leading-5 text-ink/50">{item.type === "picture" ? promptText : item.question}</p>
            <p className="mt-3 font-display text-3xl leading-[1.14] tracking-[-0.01em] text-ink sm:text-[2.4rem]">
              {item.answer}
            </p>

            {item.alternatives.length > 0 ? (
              <p className="mt-4 text-xs leading-5 text-ink/60">Also accepted: {item.alternatives.join("; ")}</p>
            ) : null}
            {item.source ? (
              <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-cloud/70 px-2.5 py-1 text-[11px] text-ink/60">
                <Target className="h-3 w-3" aria-hidden="true" />
                Source: {item.source}
              </p>
            ) : null}

            <p className="mt-auto inline-flex items-center gap-2 pt-7 text-xs text-ink/45">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Tap the card to flip back to the question
            </p>
          </div>
        </motion.button>
      </div>

      {/* controls */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] leading-5 text-ink/40">
          Tap the card or press Space to flip. Use ← → to move through cards.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            onClick={handlePrev}
            disabled={index === 0}
            iconLeft={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            onClick={toggleReveal}
            iconLeft={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          >
            {revealed ? "Show question" : "Show answer"}
          </Button>
          {revealed ? (
            <Button onClick={handleNext}>
              {index + 1 >= total ? "Finish revision" : "Next card"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>

      <Dialog
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Stop revising?"
        description="Revision mode is just for reading. Nothing needs to be saved."
        footer={
          <>
            <Button variant="ghost" onClick={() => setExitOpen(false)}>
              Keep going
            </Button>
            <Button variant="destructive" onClick={leave}>
              Stop revising
            </Button>
          </>
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Summary                                                              */
/* ------------------------------------------------------------------ */

function SummaryScreen({ data }: { data: RunRecordInput | null }) {
  const { navigate, runs, auth, beginRun } = useApp();
  const [shareOpen, setShareOpen] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const promptIdentityKey = promptIdentity(auth?.user.id);
  const promptLaunchRef = useRef<string | null>(null);
  const promptRunKey = data ? (data.state.runId ?? `${data.state.startedAt}`) : null;
  const userName = auth?.profile.name;
  const { playSound } = useSensoryUI();
  const heroPlayedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !promptRunKey) return;
    if (heroPlayedRef.current === promptRunKey) return;
    heroPlayedRef.current = promptRunKey;
    if (data.completed && data.state.attempts.length > 0) void playSound("hero.complete");
  }, [data, promptRunKey, playSound]);
  const sharePayload = useMemo<ResultCardPayload | null>(() => {
    if (!data) return null;
    const attempts = data.state.attempts;
    if (attempts.length === 0) return null;
    const overridden = attempts.filter((a) => a.strict_correct || a.overridden).length;
    const accuracy = overridden / attempts.length;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return {
      name: userName?.split(/\s+/)[0],
      title: data.packTitle,
      score: overridden,
      total: attempts.length,
      accuracy,
      durationMs: Math.max(0, data.finishedAtMs - data.state.startedAt),
      message: resultMessage(accuracy, attempts.length),
      link: `${origin}/`,
      linkLabel: "Challenge a classmate",
      eyebrow: "Study run",
    };
  }, [data, userName]);

  // One pop-up or share card per browser session, rating first, then support,
  // then share. Never during the run: this only fires on the summary screen.
  useEffect(() => {
    if (!data || !promptRunKey) return;
    if (promptLaunchRef.current === promptRunKey) return;
    promptLaunchRef.current = promptRunKey;
    if (!data.completed || data.state.attempts.length === 0) return;
    const timer = window.setTimeout(() => {
      const prefs = loadPromptPrefs(promptIdentityKey);
      const startedIso = new Date(data.state.startedAt).toISOString();
      const completedLocal = runs.filter((run) => run.completed);
      const alreadyRecorded = completedLocal.some(
        (run) => run.id === (data.state.runId ?? "") || run.startedAt === startedIso,
      );
      const completedRuns = completedLocal.length + (alreadyRecorded ? 0 : 1);
      const modal = pickSummaryModal({
        prefs,
        completedRuns,
        nowMs: Date.now(),
        hasShareCard: Boolean(sharePayload),
        sessionModalUsed: getSessionModal() !== null,
      });
      if (!modal) return;
      setSessionModal(modal);
      if (modal === "rating") {
        setRatingOpen(true);
      } else if (modal === "support") {
        savePromptPrefs(promptIdentityKey, markSupportShown(prefs, Date.now()));
        setSupportOpen(true);
      } else {
        setShareOpen(true);
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [data, promptRunKey, promptIdentityKey, runs, sharePayload]);

  if (!data) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          icon={<Trophy className="h-6 w-6" aria-hidden="true" />}
          title="No summary to show."
          body="Finish a study session and your score, accuracy and missed cards show up here."
          action="Study a pack"
          onAction={() => navigate("setup")}
        />
      </div>
    );
  }

  const { state, items, finishedAtMs, completed, packId, packRef, packTitle } = data;
  const attempts = state.attempts;
  const total = items.length;
  const strictCorrect = attempts.filter((a) => a.strict_correct).length;
  const overriddenCorrect = attempts.filter((a) => a.strict_correct || a.overridden).length;
  const overriddenCount = attempts.filter((a) => a.overridden && !a.strict_correct).length;
  const missed = attempts.filter((a) => !a.strict_correct && !a.overridden);
  const durationMs = Math.max(0, finishedAtMs - state.startedAt);
  const accuracy = attempts.length > 0 ? overriddenCorrect / attempts.length : 0;
  const strictAccuracy = attempts.length > 0 ? strictCorrect / attempts.length : 0;
  const message = resultMessage(accuracy, attempts.length);

  // Personal best: compare strict score (then overridden, then speed) against earlier runs on this pack.
  const earlierSamePack = runs.filter((r) => r.id !== (state.runId ?? "") && r.packTitle === data.packTitle && r.completed && r.startedAt !== new Date(state.startedAt).toISOString());
  const prevBest = earlierSamePack.reduce((best, r) => {
    if (!best) return r;
    if (r.strictScore !== best.strictScore) return r.strictScore > best.strictScore ? r : best;
    if (r.overriddenScore !== best.overriddenScore) return r.overriddenScore > best.overriddenScore ? r : best;
    return r.durationMs < best.durationMs ? r : best;
  }, null as (typeof runs)[number] | null);
  const isPersonalBest =
    completed &&
    attempts.length > 0 &&
    (strictCorrect > 0 || overriddenCorrect > 0) &&
    (!prevBest ||
      strictCorrect > prevBest.strictScore ||
      (strictCorrect === prevBest.strictScore && overriddenCorrect > prevBest.overriddenScore) ||
      (strictCorrect === prevBest.strictScore && overriddenCorrect === prevBest.overriddenScore && durationMs < prevBest.durationMs));

  const itemByRef = new Map(items.map((i) => [i.card_ref, i]));

  const retryMisses = () => {
    const retry = buildRetryRun(state);
    if (retry.items.length === 0) return;
    // buildRetryRun keeps the original RunItem objects, so picture-card extras
    // (image data, masks, highlight) survive; make sure the typed order is the run order.
    const byRef = new Map(items.map((i) => [i.card_ref, i]));
    const retryItems: StudyItem[] = retry.items.map((i) => byRef.get(i.card_ref) ?? { ...i, cardId: i.card_ref });
    const now = Date.now();
    const retryState = createRunState({
      runId: null,
      settings: { ...state.settings, order: "shuffled", count: retryItems.length },
      items: retryItems,
      now,
    });
    beginRun({
      state: retryState,
      packId,
      packRef,
      packTitle,
      items: retryItems,
    });
    navigate("study");
  };

  return (
    <div className="mx-auto max-w-2xl pb-8">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={completed ? "lime" : "warning"}>{completed ? "Finished" : "Stopped early"}</Pill>
        <Pill tone="outline">{data.packTitle}</Pill>
        <Pill tone="outline">{state.mode === "reverse" ? "Reverse" : "Normal"}</Pill>
        {isPersonalBest ? (
          <motion.span
            initial={{ opacity: 0, scale: 0.8, rotate: -6 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ duration: 0.5, ease: MOTION_EASE.spring, delay: 0.25 }}
            className="inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-[11px] text-ink"
          >
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            New personal best
          </motion.span>
        ) : null}
      </div>

      <motion.h1
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: MOTION_EASE.standard }}
        className="mt-4 font-display text-5xl leading-[0.93] tracking-[-0.04em] text-ink sm:text-6xl"
      >
        {message}
      </motion.h1>
      <p className="mt-3 text-sm leading-6 text-ink/60">
        {completed
          ? `You answered all ${pluralize(total, "card")} in ${formatDuration(durationMs)}.`
          : `You answered ${attempts.length} of ${pluralize(total, "card")} before stopping. Here are the numbers for what you did.`}
      </p>

      {/* Score hero */}
      <div className="mt-8 grid gap-4 sm:grid-cols-[1.15fr_0.85fr]">
        <div className="relative overflow-hidden rounded-[28px] bg-ink p-7 text-cloud sm:p-8">
          <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-lavender/25 blur-2xl" aria-hidden="true" />
          <Label className="text-cloud/55">Score</Label>
          <p className="relative mt-3 font-display text-[5.2rem] leading-[0.85] tracking-[-0.03em] text-cloud sm:text-[6rem]">
            <NumberPopIn value={overriddenCorrect} />
            <span className="text-[2.2rem] text-cloud/35 sm:text-[2.6rem]">/{attempts.length}</span>
          </p>
          <p className="relative mt-4 text-sm text-cloud/70">
            {Math.round(accuracy * 100)}% correct{overriddenCount > 0 ? ` (${strictCorrect} strict)` : ""}
          </p>
          <div className="relative mt-5">
            <ProgressBar value={accuracy * 100} tone="lime" label="Accuracy" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Surface className="flex flex-col justify-between p-5">
            <Label>Correct</Label>
            <p className="mt-3 font-display text-4xl leading-none text-success">
              <NumberPopIn value={strictCorrect} delay={0.05} />
            </p>
          </Surface>
          <Surface className="flex flex-col justify-between p-5">
            <Label>Missed</Label>
            <p className="mt-3 font-display text-4xl leading-none text-error">
              <NumberPopIn value={missed.length} delay={0.1} />
            </p>
          </Surface>
          <Surface className="flex flex-col justify-between p-5">
            <Label>Strict</Label>
            <p className="mt-3 font-display text-4xl leading-none text-ink">
              <NumberPopIn value={`${Math.round(strictAccuracy * 100)}%`} delay={0.15} />
            </p>
          </Surface>
          <Surface className="flex flex-col justify-between p-5">
            <Label>Time</Label>
            <p className="mt-3 font-display text-4xl leading-none text-ink">
              <NumberPopIn value={formatDuration(durationMs)} delay={0.2} />
            </p>
          </Surface>
        </div>
      </div>

      {overriddenCount > 0 ? (
        <Notice tone="info" className="mt-4">
          You marked {pluralize(overriddenCount, "answer")} as “I was right”. Scoreboards show both figures: {strictCorrect} strict
          and {overriddenCorrect} with overrides.
        </Notice>
      ) : null}

      {/* Missed list */}
      {missed.length > 0 ? (
        <div className="mt-8">
          <Label>Missed ({missed.length})</Label>
          <ul className="mt-3 space-y-2.5">
            {missed.map((a, idx) => {
              const it = itemByRef.get(a.card_ref);
              const promptText = state.mode === "reverse" ? it?.answer ?? "" : it?.question ?? "";
              const expected = state.mode === "reverse" ? it?.question ?? a.correct_answer : it?.answer ?? a.correct_answer;
              return (
                <motion.li
                  key={`${a.card_ref}-${idx}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * Math.min(idx, 8), duration: 0.3 }}
                  className="rounded-2xl border border-error/20 bg-error/5 px-4 py-3.5 text-sm"
                >
                  <p className="leading-6 text-ink">{promptText || "Card"}</p>
                  <p className="mt-1 text-xs leading-5 text-ink/65">
                    Expected: <span className="text-ink">{expected}</span>
                    {a.timed_out
                      ? " · timed out"
                      : a.typed.trim()
                        ? ` · you typed: ${a.typed}`
                        : " · left blank"}
                  </p>
                  {it?.classStats && it.classStats.total >= 5 ? (
                    <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-full bg-lilac-mist/70 px-2.5 py-1 text-[11px] text-ink/70">
                      <Users className="h-3 w-3 text-lavender-deep" aria-hidden="true" />
                      Your class missed this: <span className="font-medium text-ink">{it.classStats.wrong_pct}%</span> got it wrong
                      <span className="text-ink/45">· {pluralize(it.classStats.total, "classmate")}</span>
                    </p>
                  ) : null}
                </motion.li>
              );
            })}
          </ul>
        </div>
      ) : attempts.length > 0 ? (
        <div className="mt-8 rounded-2xl border border-success/25 bg-success/8 px-5 py-4 text-sm text-ink">
          All correct. Nothing to revisit from this session. These cards will still come back for review later.
        </div>
      ) : null}

      {/* Actions */}
      <div className="mt-9 flex flex-wrap gap-2.5">
        {missed.length > 0 ? (
          <Button onClick={retryMisses} iconLeft={<RotateCcw className="h-4 w-4" />}>
            Retry misses ({missed.length})
          </Button>
        ) : null}
        <Button
          variant={missed.length > 0 ? "secondary" : "primary"}
          onClick={() =>
            navigate("setup", {
              packId: packRef.startsWith("lib:") ? `lib:${packId}` : packId,
            })
          }
        >
          Study again
        </Button>
        {sharePayload ? (
          <Button
            variant="secondary"
            onClick={() => setShareOpen(true)}
            iconLeft={<Share2 className="h-4 w-4 text-lavender-deep" />}
          >
            Share result card
          </Button>
        ) : null}
        {missed.length > 0 ? (
          <Button variant="secondary" onClick={() => navigate("mistakes")}>
            Review mistakes
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => navigate("home")}>
          Home
        </Button>
      </div>

      {!auth && missed.length > 0 ? (
        <p className="mt-5 flex items-start gap-1.5 text-xs leading-5 text-ink/50">
          <Timer className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          On this device, missed cards are saved to your mistake deck so spaced review can bring them back. Sign in to sync that
          across devices.
        </p>
      ) : null}

      <ResultCardDialog open={shareOpen} onClose={() => setShareOpen(false)} payload={sharePayload} />

      <RatingDialog
        open={ratingOpen}
        onClose={() => setRatingOpen(false)}
        onDone={() => {
          savePromptPrefs(promptIdentityKey, markRatingDone(loadPromptPrefs(promptIdentityKey)));
          setRatingOpen(false);
        }}
      />

      <SupportDialog
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        onFollow={() => {
          savePromptPrefs(promptIdentityKey, markSupportFollowed(loadPromptPrefs(promptIdentityKey)));
          setSupportOpen(false);
        }}
        onDismissForever={() => {
          savePromptPrefs(promptIdentityKey, markSupportDismissed(loadPromptPrefs(promptIdentityKey)));
          setSupportOpen(false);
        }}
      />
    </div>
  );
}
