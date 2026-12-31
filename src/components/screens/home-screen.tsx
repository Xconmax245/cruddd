"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CalendarClock,
  CheckCircle2,
  ClipboardPaste,
  Flame,
  ImagePlus,
  Layers,
  PencilLine,
  Plus,
  Sparkles,
  Swords,
  Target,
  Trophy,
  Wand2,
} from "lucide-react";
import { useApp } from "@/lib/app-context";
import { computeStreak, type Scoreboard } from "@/backend/core/progress";
import { api, type StreakResponse } from "@/lib/api";
import { useRemote } from "@/lib/use-remote";
import { computeLocalExamPlan } from "@/lib/guest-store";
import { NumberPopIn } from "@/components/motion/number-pop-in";
import { Button, Label, ProgressBar, Surface } from "@/components/ui/primitives";
import { firstName, formatDuration, greetingForNow, pluralize, resultMessage, timeAgo, todayLagos, weekdayName } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";
import { markAiGuideSeen } from "@/lib/ai-guide";
import { AiCardsGuideDialog } from "@/components/modals/ai-cards-guide-dialog";

export function HomeScreen() {
  const { packs, attempts, runs, review, exams, auth, navigate, dataVersion } = useApp();

  // "How AI makes cards" guide: auto-opens once at app level (CruddApp); this
  // screen keeps a manual reopen link on the start card.
  const [guideOpen, setGuideOpen] = useState(false);

  const dismissGuide = () => {
    markAiGuideSeen();
    setGuideOpen(false);
  };

  const startFromGuide = (copied: boolean) => {
    markAiGuideSeen();
    setGuideOpen(false);
    navigate("import", { promptCopied: copied });
  };

  const today = todayLagos();
  const studyable = useMemo(() => packs.filter((p) => p.cards.length > 0), [packs]);
  const totalCards = packs.reduce((sum, pack) => sum + pack.cards.length, 0);

  const localStreak = useMemo(
    () => computeStreak(attempts.map((a) => ({ typed: a.typed, answered_at: a.answeredAt })), today),
    [attempts, today],
  );

  const correctCount = attempts.filter((a) => a.strictCorrect).length;
  const localAccuracy = attempts.length > 0 ? correctCount / attempts.length : 0;

  // Signed in: use the same server-backed scoreboard and streak as the Progress
  // page (the one source of truth), refreshing whenever dataVersion bumps. Until
  // the first response arrives, or if the request fails, fall back to the local
  // numbers rather than showing zeros. Guests always use the local counts.
  const scoreboard = useRemote<{ scoreboard: Scoreboard }>(
    () => api("/api/progress/scoreboard"),
    [auth?.user.id, dataVersion],
    Boolean(auth),
  );
  const streakRemote = useRemote<StreakResponse>(
    () => api("/api/progress/streak"),
    [auth?.user.id, dataVersion],
    Boolean(auth),
  );

  const serverScoreboard = auth ? scoreboard.data?.scoreboard ?? null : null;
  const serverStreak = auth ? streakRemote.data ?? null : null;

  const streak = serverStreak
    ? { current: serverStreak.current, longest: serverStreak.longest }
    : { current: localStreak.current, longest: localStreak.longest };
  const cardsStudied = serverScoreboard ? serverScoreboard.cardsAnswered : attempts.length;
  const sessions = serverScoreboard ? serverScoreboard.runs : runs.length;
  const accuracy = serverScoreboard ? serverScoreboard.accuracy : localAccuracy;
  const wrongCards = useMemo(() => {
    const refs = new Set<string>();
    const ok = new Set<string>();
    for (const a of attempts) {
      if (a.strictCorrect) ok.add(a.cardRef);
      else refs.add(a.cardRef);
    }
    for (const r of ok) refs.delete(r);
    return refs.size;
  }, [attempts]);
  const dueCount = useMemo(
    () => Object.values(review).filter((s) => s.due_on <= today && !s.in_mistake_deck).length,
    [review, today],
  );

  const activeExam = useMemo(() => {
    const live = exams
      .map((exam) => ({ exam, plan: computeLocalExamPlan(exam, packs, attempts, review, today) }))
      .filter(({ plan }) => !plan.archived);
    return live.sort((a, b) => a.exam.date.localeCompare(b.exam.date))[0] ?? null;
  }, [exams, packs, attempts, review, today]);

  const lastRun = runs[0] ?? null;
  const displayName = auth ? firstName(auth.profile.name) : "";
  const hasHistory = attempts.length > 0;
  const inProgress = runs.find((r) => !r.completed && r.answered > 0) ?? null;
  const stillWaiting = Math.max(0, totalCards - new Set(attempts.map((a) => a.cardRef)).size);

  // Suggest the pack the user touched most recently that still has cards.
  const nextPack = useMemo(() => {
    if (studyable.length === 0) return null;
    const lastRunPack = lastRun ? studyable.find((p) => p.id === lastRun.packId) : null;
    return lastRunPack ?? studyable.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  }, [studyable, lastRun]);

  const nextPackCards = nextPack?.cards.length ?? 0;
  const statsFailed = Boolean(auth) && (scoreboard.error !== null || streakRemote.error !== null);
  const [statsRetrying, setStatsRetrying] = useState(false);
  const retryStats = () => {
    setStatsRetrying(true);
    scoreboard.reload();
    streakRemote.reload();
    window.setTimeout(() => setStatsRetrying(false), 900);
  };

  return (
    <div className="space-y-8 pb-4 sm:space-y-10">
      {/* ------------------------------ Greeting ------------------------------ */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: MOTION_EASE.reveal }}
      >
        <Label>
          {weekdayName(today)}
          {hasHistory && displayName ? ` · ${greetingForNow()}, ${displayName}` : " · Active recall for busy days"}
        </Label>
        <h1 className="mt-3 max-w-[680px] font-display text-[clamp(2.4rem,5vw,3.6rem)] font-normal leading-[0.95] tracking-[-0.03em] text-ink">
          {!hasHistory ? (
            <>
              Make it <span className="highlight-lime highlight-draw">stick</span>.
            </>
          ) : inProgress ? (
            <>
              Pick up where you <span className="highlight-lime highlight-draw">left off</span>.
            </>
          ) : wrongCards > 0 ? (
            <>
              A few cards still need <span className="highlight-lime highlight-draw">another look</span>.
            </>
          ) : (
            <>
              You&apos;re on a roll. Keep <span className="highlight-lime highlight-draw">going</span>.
            </>
          )}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-ink/60">
          {!hasHistory
            ? "crudd shows you one card at a time and asks you to type the answer. That is it. Your packs stay on this device until you sign in."
            : inProgress
              ? `You answered ${inProgress.answered} of ${inProgress.cardCount} cards in “${inProgress.packTitle}” before stopping.`
              : `${resultMessage(accuracy, 1)} ${
                  stillWaiting > 0
                    ? `${pluralize(stillWaiting, "card")} in your packs are still waiting to be answered.`
                    : "Every card in your packs has been answered at least once."
                }`}
        </p>
      </motion.section>

      {/* --------------------------- Primary study card --------------------------- */}
      {packs.length === 0 ? (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: MOTION_EASE.reveal, delay: 0.06 }}
          className="rounded-[28px] bg-ink p-6 text-cloud sm:p-9"
        >
          <Label className="text-cloud/55">Start here</Label>
          <h2 className="mt-3 max-w-[520px] font-display text-4xl leading-[0.98] tracking-[-0.02em] sm:text-5xl">
            How crudd works
          </h2>
          <ol className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { n: "1", title: "Make a pack", body: "A pack is a set of cards with a question and an answer." },
              { n: "2", title: "Study it", body: "See a card, type the answer, find out straight away." },
              { n: "3", title: "Fix mistakes", body: "Missed cards come back until they stick." },
            ].map((step) => (
              <li key={step.n} className="rounded-2xl bg-cloud/10 p-4">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-lime font-display text-base text-ink">
                  {step.n}
                </span>
                <p className="mt-3 text-sm text-cloud">{step.title}</p>
                <p className="mt-1 text-xs leading-5 text-cloud/60">{step.body}</p>
              </li>
            ))}
          </ol>
          <div className="mt-7 flex flex-wrap gap-2.5">
            <Button variant="lime" size="lg" onClick={() => navigate("import")} iconLeft={<ClipboardPaste className="h-4 w-4" />}>
              Turn notes into cards
            </Button>
            <Button
              size="lg"
              variant="secondary"
              className="border-cloud/20 bg-transparent !text-cloud hover:border-cloud/40 hover:bg-cloud/10"
              onClick={() => navigate("create")}
              iconLeft={<PencilLine className="h-4 w-4" />}
            >
              Type cards by hand
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-xs text-cloud/50">Pasting notes is the fastest way. One line per card.</p>
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg text-xs text-cloud/70 underline decoration-cloud/25 underline-offset-4 transition hover:text-cloud"
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              How AI makes cards
            </button>
          </div>
        </motion.section>
      ) : (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: MOTION_EASE.reveal, delay: 0.06 }}
          aria-label="Study next"
        >
          <div className="relative overflow-hidden rounded-[28px] bg-ink px-6 py-7 text-cloud sm:px-9 sm:py-8">
            <span className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 animate-crudd-float rounded-full bg-lavender/25 blur-2xl" aria-hidden="true" />
            <div className="relative grid gap-7 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <Label className="text-cloud/55">{inProgress ? "Still open" : "Study next"}</Label>
                <h2 className="mt-3 max-w-[540px] font-display text-4xl leading-[0.95] tracking-[-0.02em] sm:text-5xl">
                  {inProgress ? inProgress.packTitle : nextPack?.title}
                </h2>
                <p className="mt-3 max-w-md text-sm leading-6 text-cloud/65">
                  {inProgress
                    ? "Pick up the same session. Your answered cards are already saved."
                    : wrongCards > 0
                      ? `${pluralize(nextPackCards, "card")} ready. ${pluralize(wrongCards, "card")} you got wrong before are mixed in.`
                      : `${pluralize(nextPackCards, "card")} ready. One card at a time: read it, type the answer, check.`}
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="rounded-full bg-cloud/10 px-3 py-1 text-[11px] text-cloud/75">
                    {pluralize(nextPackCards, "card")}
                  </span>
                  {dueCount > 0 && !inProgress ? (
                    <span className="rounded-full bg-lime/20 px-3 py-1 text-[11px] text-lime">{dueCount} due for review</span>
                  ) : null}
                  {nextPack?.course ? (
                    <span className="rounded-full bg-cloud/10 px-3 py-1 text-[11px] text-cloud/75">{nextPack.course}</span>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="lime"
                  size="lg"
                  onClick={() => (inProgress && nextPack?.id === inProgress.packId ? navigate("study") : navigate("setup", { packId: nextPack?.id }))}
                >
                  <Brain className="h-4 w-4" aria-hidden="true" />
                  {inProgress ? "Continue studying" : "Start studying"}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                {inProgress && nextPack?.id !== inProgress.packId ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    className="border-cloud/20 bg-transparent !text-cloud hover:border-cloud/40 hover:bg-cloud/10"
                    onClick={() => navigate("study")}
                  >
                    Resume “{inProgress.packTitle}”
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </motion.section>
      )}

      {/* --------------------------- Quick actions -------------------------- */}
      <section data-aos="fade-up" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Quick actions">
        {[
          {
            label: "Start a study run",
            hint: nextPack ? `Pick up ${nextPack.title}` : "Pick a pack and go",
            icon: Brain,
            onClick: () => navigate("setup"),
            tone: "bg-ink text-cloud",
          },
          {
            label: "Create a pack",
            hint: "From a blank card or paste",
            icon: Plus,
            onClick: () => navigate("create"),
            tone: "bg-lavender text-ink",
          },
          {
            label: "Review mistakes",
            hint: wrongCards > 0 ? `${pluralize(wrongCards, "card")} to revisit` : "Nothing waiting right now",
            icon: Sparkles,
            onClick: () => navigate("mistakes"),
            tone: "border border-lavender/40 bg-lilac-mist text-ink",
          },
          {
            label: "Department library",
            hint: auth ? "Published packs from classmates" : "Browse published packs",
            icon: Layers,
            onClick: () => navigate("library"),
            tone: "border border-border-soft bg-surface-muted text-ink",
          },
        ].map((action, index) => {
          const Icon = action.icon;
          return (
            <motion.button
              key={action.label}
              type="button"
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: index * 0.05, duration: 0.38, ease: MOTION_EASE.standard }}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.98 }}
              onClick={action.onClick}
              className={`group flex min-h-[118px] flex-col justify-between rounded-[22px] p-5 text-left transition-shadow hover:shadow-[0_18px_36px_-22px_rgba(25,23,31,0.5)] ${action.tone}`}
            >
              <span className="flex items-center justify-between">
                <Icon
                  className="h-5 w-5 opacity-80 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <ArrowRight className="h-4 w-4 -translate-x-1 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-70" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm">{action.label}</span>
                <span className="mt-0.5 block text-xs opacity-60">{action.hint}</span>
              </span>
            </motion.button>
          );
        })}
      </section>

      {/* ------------------------- Add content row ------------------------- */}
      <section data-aos="fade-up" data-aos-delay="60" aria-label="Add cards" className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs text-ink/45">Add a pack:</span>
        <Button size="sm" variant="secondary" onClick={() => navigate("import")} iconLeft={<ClipboardPaste className="h-4 w-4" />}>
          Turn notes into cards
        </Button>
        <Button size="sm" variant="secondary" onClick={() => navigate("create")} iconLeft={<PencilLine className="h-4 w-4" />}>
          Type by hand
        </Button>
        <Button size="sm" variant="secondary" onClick={() => navigate("picture")} iconLeft={<ImagePlus className="h-4 w-4" />}>
          Picture card
        </Button>
        <Button size="sm" variant="ghost" onClick={() => navigate("challenges")} iconLeft={<Swords className="h-4 w-4" />}>
          Challenge a classmate
        </Button>
      </section>

      {/* ----------------------------- Statistics --------------------------- */}
      <section
        className="grid gap-5 border-y border-border-soft py-6 sm:grid-cols-2 lg:grid-cols-4"
        aria-label={auth ? "Your stats" : "Your stats on this device"}
      >
        <div>
          <div className="flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
            <Label>Current streak</Label>
          </div>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            <NumberPopIn value={streak.current} />
            <span className="ml-1.5 text-base text-ink/50">{streak.current === 1 ? "day" : "days"}</span>
          </p>
          <p className="mt-2 text-xs text-ink/55">
            {streak.current > 0
              ? `Longest: ${pluralize(streak.longest, "day")} · Lagos time`
              : "Answer one card today to start a streak."}
          </p>
        </div>

        <div className="sm:border-l sm:border-border-soft sm:pl-6">
          <Label>Cards studied</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            <NumberPopIn value={cardsStudied} delay={0.05} />
          </p>
          <p className="mt-2 text-xs text-ink/55">
            Across {pluralize(sessions, auth ? "run" : "session")}
            {auth ? " on your account." : " on this device."}
          </p>
        </div>

        <div className="sm:border-l sm:border-border-soft sm:pl-6">
          <Label>Accuracy</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            <NumberPopIn value={`${Math.round(accuracy * 100)}%`} delay={0.1} />
          </p>
          <div className="mt-3 max-w-[160px]">
            <ProgressBar value={accuracy * 100} label="Accuracy" tone={accuracy >= 0.7 ? "success" : "lavender"} />
          </div>
        </div>

        <div className="sm:border-l sm:border-border-soft sm:pl-6">
          <Label>Due for review</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            <NumberPopIn value={dueCount} delay={0.15} />
          </p>
          <p className="mt-2 text-xs text-ink/55">
            {dueCount > 0 ? "Cards whose spaced review is due." : "Nothing due right now."}
          </p>
        </div>
        {statsFailed ? (
          <p className="text-xs text-ink/50 sm:col-span-2 lg:col-span-4" role="status">
            Could not refresh your account stats, showing numbers from this device.{" "}
            <button
              type="button"
              onClick={retryStats}
              disabled={statsRetrying}
              className="font-medium text-lavender-deep underline underline-offset-4 disabled:opacity-50"
            >
              {statsRetrying ? "Retrying…" : "Try again"}
            </button>
          </p>
        ) : null}
      </section>

      {/* ------------------------ Exam countdown + last session ----------------------- */}
      <section data-aos="fade-up" className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        {activeExam ? (
          <div className="relative flex flex-col justify-between overflow-hidden rounded-[26px] bg-ink px-7 py-8 text-cloud sm:px-9">
            <span
              className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 animate-crudd-float rounded-full bg-lavender/25 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative flex items-start justify-between gap-4">
              <div>
                <Label className="text-cloud/55">Exam countdown</Label>
                <h2 className="mt-3 font-display text-4xl leading-[0.95] tracking-[-0.02em] sm:text-5xl">
                  {activeExam.exam.name}
                </h2>
                <p className="mt-2 text-xs text-cloud/60">
                  {activeExam.exam.date} · {pluralize(activeExam.exam.packIds.length, "pack")} in scope
                </p>
              </div>
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px_20px_16px_20px] bg-lime text-ink">
                <CalendarClock className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <div className="relative mt-8 grid grid-cols-3 gap-4">
              <div>
                <p className="font-display text-5xl leading-none text-cloud">
                  <NumberPopIn value={activeExam.plan.days_left} />
                </p>
                <p className="mt-1.5 text-[11px] uppercase tracking-[0.14em] text-cloud/50">Days left</p>
              </div>
              <div>
                <p className="font-display text-5xl leading-none text-lime">
                  <NumberPopIn value={activeExam.plan.daily_target} delay={0.06} />
                </p>
                <p className="mt-1.5 text-[11px] uppercase tracking-[0.14em] text-cloud/50">Cards a day</p>
              </div>
              <div>
                <p className="font-display text-5xl leading-none text-cloud">
                  <NumberPopIn value={activeExam.plan.remaining} delay={0.12} />
                </p>
                <p className="mt-1.5 text-[11px] uppercase tracking-[0.14em] text-cloud/50">Remaining</p>
              </div>
            </div>
            <div className="relative mt-6">
              <ProgressBar
                value={activeExam.plan.completed_today}
                max={Math.max(1, activeExam.plan.daily_target)}
                tone="lime"
                label="Today's target"
              />
              <p className="mt-2 text-xs text-cloud/60">
                {activeExam.plan.remaining_today === 0
                  ? "Today's target is done. Respect."
                  : `Today: ${activeExam.plan.completed_today} of ${activeExam.plan.daily_target} done, ${activeExam.plan.remaining_today} to go.`}
              </p>
            </div>
            <div className="relative mt-6">
              <button
                type="button"
                onClick={() => {
                  playUiSound("interaction.tap");
                  navigate("progress", { focus: "exams" });
                }}
                className="inline-flex min-h-11 items-center gap-2 text-sm text-cloud underline decoration-cloud/30 underline-offset-4 transition hover:decoration-cloud"
              >
                Open the exam plan
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="relative flex flex-col justify-between overflow-hidden rounded-[26px] bg-lavender px-7 py-8 text-ink sm:px-9 sm:py-10">
            <span
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 animate-crudd-blob bg-cloud/30"
              aria-hidden="true"
            />
            <div className="relative">
              <Label className="text-ink/60">Next best move</Label>
              <h2 className="mt-4 max-w-[380px] font-display text-4xl leading-[0.95] tracking-[-0.03em] sm:text-5xl">
                {nextPack ? "Your cards are ready. Your brain isn't yet." : "Build a pack worth knowing."}
              </h2>
              <p className="mt-4 max-w-[400px] text-sm leading-6 text-ink/70">
                {nextPack
                  ? "One short session now beats a heroic cram the night before. Start with the pack you touched last."
                  : "Start with one lecture, one topic, or turn your notes into cards with ChatGPT or Gemini. Then study them until they stick."}
              </p>
            </div>
            <div className="relative mt-7 flex flex-wrap gap-3">
              {nextPack ? (
                <Button onClick={() => navigate("setup", { packId: nextPack.id })}>
                  Start studying
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button onClick={() => navigate("import")}>
                  Turn notes into cards
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              <Button variant="outline" onClick={() => navigate("create")}>
                Create a pack
              </Button>
            </div>
            <p className="relative mt-4 text-xs text-ink/55">
              Planning for a test? Add the date under Progress, then Exams, and crudd will work out your daily target.
            </p>
          </div>
        )}

        <div className="flex min-h-[260px] flex-col justify-between rounded-[26px] border border-border-soft bg-cloud px-7 py-8 sm:px-8">
          <div className="flex items-start justify-between">
            <Label>Last session</Label>
            <Trophy className="h-4 w-4 text-ink/35" aria-hidden="true" />
          </div>
          {lastRun ? (
            <div>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-4xl leading-[0.95] text-ink">{lastRun.packTitle}</h2>
                  <p className="mt-2 text-xs text-ink/55">
                    {lastRun.overriddenScore}/{lastRun.answered} correct · {lastRun.mode === "reverse" ? "Reverse" : "Normal"} ·{" "}
                    {formatDuration(lastRun.durationMs)}
                  </p>
                </div>
                <span className="font-display text-5xl leading-none text-ink">
                  <NumberPopIn
                    value={lastRun.answered > 0 ? Math.round((lastRun.overriddenScore / lastRun.answered) * 100) : 0}
                  />
                  <span className="text-lg text-ink/40">%</span>
                </span>
              </div>
              {inProgress ? (
                <p className="mt-3 text-xs text-warning-ink">
                  You left this session early: {inProgress.answered} of {inProgress.cardCount} cards answered.
                </p>
              ) : null}
              <p className="mt-2 text-xs text-ink/45">{timeAgo(lastRun.finishedAt)}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => navigate("progress", { focus: "history" })}>
                  See all sessions
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <h2 className="font-display text-4xl leading-[0.95] text-ink">Nothing here yet.</h2>
              <p className="mt-3 max-w-[280px] text-sm leading-6 text-ink/60">
                Your latest session will show up here the moment you finish one. Or paste your first notes and go.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ------------------------- Library / challenges strip ------------------------ */}
      <section data-aos="fade-up" className="grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            navigate("challenges");
          }}
          className="group flex items-center justify-between gap-4 rounded-[22px] border border-border-soft bg-cloud px-6 py-5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.45)]"
        >
          <span>
            <span className="flex items-center gap-2 text-sm text-ink">
              <Swords className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
              Challenge a classmate
            </span>
            <span className="mt-1 block text-xs text-ink/55">
              {auth ? "Freeze a pack, share a link, see who actually knows it." : "Sign in to send a challenge link to a classmate."}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-ink/35 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-ink" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            navigate("progress");
          }}
          className="group flex items-center justify-between gap-4 rounded-[22px] border border-border-soft bg-cloud px-6 py-5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.45)]"
        >
          <span>
            <span className="flex items-center gap-2 text-sm text-ink">
              <Target className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
              Weak topics &amp; progress
            </span>
            <span className="mt-1 block text-xs text-ink/55">
              {hasHistory ? "See what keeps slipping and what to hit next." : "Streaks, history and topic accuracy live here."}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-ink/35 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-ink" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            navigate("leaderboard");
          }}
          className="group flex items-center justify-between gap-4 rounded-[22px] border border-border-soft bg-cloud px-6 py-5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.45)] sm:col-span-2"
        >
          <span>
            <span className="flex items-center gap-2 text-sm text-ink">
              <Trophy className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
              Leaderboard &amp; XP
            </span>
            <span className="mt-1 block text-xs text-ink/55">
              {auth ? "Earn XP for signing in, finishing sessions and taking challenges." : "Sign in to earn XP and see where you rank."}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-ink/35 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-ink" aria-hidden="true" />
        </button>
      </section>

      {/* ------------------------------ How studying works ------------------------------ */}
      <section data-aos="fade-up" className="grid gap-4 sm:grid-cols-3" aria-label="How studying works">
        {[
          {
            icon: CheckCircle2,
            title: "Type the answer",
            body: "Minor typos are forgiven, and alternative answers count. Symbols like + and - must match.",
          },
          {
            icon: AlertCircle,
            title: "Missed cards come back",
            body: "A card you get wrong joins your mistakes and shows up again until you get it right on two different days.",
          },
          {
            icon: Target,
            title: "Know what to study",
            body: "No timer unless you want one. Just one card at a time, with a clear idea of what to hit next.",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Surface key={item.title} className="p-5">
              <Icon className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
              <p className="mt-3 text-sm text-ink">{item.title}</p>
              <p className="mt-1 text-xs leading-5 text-ink/55">{item.body}</p>
            </Surface>
          );
        })}
      </section>

      {packs.length === 0 ? (
        <div className="rounded-[26px] border border-dashed border-ink/15 bg-surface-muted/40 px-6 py-8 text-center sm:px-10">
          <Label>Your desk is suspiciously tidy</Label>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-ink/65">
            Nothing here yet is a fine place to start. Make your first pack by hand, paste lines from your notes, or add a
            picture card with answer boxes. Everything stays private on this device until you sign in.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Button onClick={() => navigate("import")} iconLeft={<ClipboardPaste className="h-4 w-4" />}>
              Turn notes into cards
            </Button>
            <Button variant="secondary" onClick={() => navigate("create")} iconLeft={<PencilLine className="h-4 w-4" />}>
              Create your first pack
            </Button>
            <Button variant="ghost" onClick={() => navigate("picture")} iconLeft={<ImagePlus className="h-4 w-4" />}>
              Picture card
            </Button>
          </div>
        </div>
      ) : null}

      <AiCardsGuideDialog open={guideOpen} onClose={dismissGuide} onContinue={startFromGuide} />
    </div>
  );
}
