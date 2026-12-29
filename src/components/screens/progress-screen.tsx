"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BarChart3,
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  Flame,
  ListChecks,
  Plus,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { addDays, diffDays } from "@/backend/core/dates";
import { computeStreak, computeWeakTopics, type Scoreboard } from "@/backend/core/progress";
import {
  api,
  type ExamRow,
  type HistoryRun,
  type StreakResponse,
  type TopicStatRow,
} from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { computeLocalExamPlan, makeId, type LocalExam } from "@/lib/guest-store";
import { useRemote } from "@/lib/use-remote";
import { NumberPopIn } from "@/components/motion/number-pop-in";
import {
  Button,
  EmptyState,
  Field,
  Label,
  Notice,
  Pill,
  ProgressBar,
  ScreenSkeleton,
  Surface,
  SwapText,
  toast,
} from "@/components/ui/primitives";
import { formatDuration, formatShortDate, monthLabel, pluralize, timeAgo, todayLagos, weekdayShortFromIso } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";

interface ExamView {
  id: string;
  name: string;
  date: string;
  packLabels: string[];
  packIds: string[];
  archived: boolean;
  plan: {
    days_left: number;
    archived: boolean;
    total_cards: number;
    remaining: number;
    due_count: number;
    daily_target: number;
    warn_high_daily: boolean;
    completed_today: number;
    remaining_today: number;
  } | null;
  guest?: boolean;
}

export function ProgressScreen({ focus }: { focus?: string }) {
  const { auth, navigate, packs, attempts, runs, review, exams, setExams } = useApp();
  const today = todayLagos();
  const [activeSection, setActiveSection] = useState<string>(focus ?? "overview");

  const history = useRemote<{ history: HistoryRun[]; has_more: boolean; next_before: string | null }>(
    () => api("/api/progress/history?limit=30"),
    [auth?.user.id],
    Boolean(auth),
  );
  const scoreboard = useRemote<{ scoreboard: Scoreboard }>(() => api("/api/progress/scoreboard"), [auth?.user.id], Boolean(auth));
  const topics = useRemote<{ topics: TopicStatRow[] }>(() => api("/api/progress/topics"), [auth?.user.id], Boolean(auth));
  const streakRemote = useRemote<StreakResponse>(() => api("/api/progress/streak"), [auth?.user.id], Boolean(auth));
  const examsRemote = useRemote<{ exams: ExamRow[] }>(() => api("/api/exams"), [auth?.user.id], Boolean(auth));

  /* ----------------------- guest-side computations ----------------------- */
  const guestStreak = useMemo(
    () => computeStreak(attempts.map((a) => ({ typed: a.typed, answered_at: a.answeredAt })), today),
    [attempts, today],
  );
  const guestTopics = useMemo(
    () =>
      computeWeakTopics(
        attempts.map((a) => ({
          topic: a.topic,
          strict_correct: a.strictCorrect,
          overridden: false,
          answered_at: a.answeredAt,
        })),
      ),
    [attempts],
  );
  const guestScoreboard = useMemo(() => {
    const answered = attempts.length;
    const correct = attempts.filter((a) => a.strictCorrect).length;
    const best = new Map<string, { pack_ref: string; run_id: string; strictCorrect: number; overriddenCorrect: number; answered: number; durationMs: number }>();
    for (const run of runs) {
      const inRun = attempts.filter((a) => a.answeredAt >= run.startedAt && a.answeredAt <= run.finishedAt && a.packId === run.packId);
      const candidate = {
        pack_ref: run.packId,
        run_id: run.id,
        strictCorrect: inRun.filter((a) => a.strictCorrect).length,
        overriddenCorrect: run.overriddenScore,
        answered: inRun.length || run.answered,
        durationMs: run.durationMs,
      };
      const prev = best.get(run.packId);
      if (!prev || candidate.strictCorrect > prev.strictCorrect || (candidate.strictCorrect === prev.strictCorrect && candidate.durationMs < prev.durationMs)) {
        best.set(run.packId, candidate);
      }
    }
    return { runs: runs.length, cardsAnswered: answered, strictCorrect: correct, accuracy: answered ? correct / answered : 0, bestRunPerPack: Array.from(best.values()) };
  }, [attempts, runs]);

  /* ------------------------------ exam data ------------------------------ */
  const guestExamViews: ExamView[] = useMemo(
    () =>
      exams.map((exam: LocalExam) => {
        const packNames = exam.packIds.map((id) => packs.find((p) => p.id === id)?.title ?? "Deleted pack");
        return {
          id: exam.id,
          name: exam.name,
          date: exam.date,
          packLabels: packNames,
          packIds: exam.packIds,
          archived: exam.archivedAt !== null || exam.date < today,
          plan: computeLocalExamPlan(exam, packs, attempts, review, today),
          guest: true,
        };
      }),
    [exams, packs, attempts, review, today],
  );
  const remoteExamViews: ExamView[] = useMemo(
    () =>
      (examsRemote.data?.exams ?? []).map((exam) => ({
        id: exam.id,
        name: exam.name,
        date: exam.date,
        packLabels: exam.pack_refs.map((ref) => (ref.startsWith("lib:") ? "Library pack" : packs.find((p) => `pack:${p.id}` === ref)?.title ?? "Pack")),
        packIds: exam.pack_refs,
        archived: exam.archived_at !== null || (exam.plan?.archived ?? false),
        plan: exam.plan,
      })),
    [examsRemote.data, packs],
  );

  const examViews = auth ? remoteExamViews : guestExamViews;
  const activeExams = examViews.filter((e) => !e.archived).sort((a, b) => a.date.localeCompare(b.date));
  const archivedExams = examViews.filter((e) => e.archived);

  /* ---------------------------- streak + stats --------------------------- */
  const streak = auth && streakRemote.data
    ? { current: streakRemote.data.current, longest: streakRemote.data.longest, activeDates: streakRemote.data.activeDates }
    : { current: guestStreak.current, longest: guestStreak.longest, activeDates: guestStreak.activeDates };

  const historyRuns: HistoryRun[] = auth
    ? history.data?.history ?? []
    : runs.map((run) => ({
        run_id: run.id,
        pack_ref: `local:${run.packId}`,
        pack_title: run.packTitle,
        mode: run.mode,
        strict_score: run.strictScore,
        overridden_score: run.overriddenScore,
        answered: run.answered,
        card_count: run.cardCount,
        strict_accuracy: run.answered ? run.strictScore / run.answered : 0,
        overridden_accuracy: run.answered ? run.overriddenScore / run.answered : 0,
        duration_ms: run.durationMs,
        started_at: run.startedAt,
        finished_at: run.finishedAt,
        completed: run.completed,
      }));

  const weakTopics: TopicStatRow[] = auth
    ? topics.data?.topics ?? []
    : guestTopics.map((t) => ({ topic: t.topic, attempts: t.attempts, strictCorrect: t.strictCorrect, overriddenCorrect: t.overriddenCorrect, accuracy: t.accuracy }));

  const loading = auth && (history.loading || scoreboard.loading || topics.loading || streakRemote.loading || examsRemote.loading);
  const loadError = auth && (history.error || scoreboard.error || topics.error || streakRemote.error || examsRemote.error);

  const sections = [
    { id: "overview", label: "Overview" },
    { id: "calendar", label: "Calendar" },
    { id: "topics", label: "Weak topics" },
    { id: "history", label: "History" },
    { id: "exams", label: "Exams" },
  ];

  useEffect(() => {
    if (!focus) return;
    const id = window.setTimeout(() => {
      document.getElementById(`section-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveSection(focus);
    }, 120);
    return () => window.clearTimeout(id);
  }, [focus]);

  /* -------------------------------- actions ------------------------------ */
  const [examDialogOpen, setExamDialogOpen] = useState(false);
  const [examName, setExamName] = useState("");
  const [examDate, setExamDate] = useState(addDays(today, 21));
  const [examPacks, setExamPacks] = useState<string[]>([]);
  const [examError, setExamError] = useState<string | null>(null);
  const [examPending, setExamPending] = useState(false);

  const submitExam = async (event: React.FormEvent) => {
    event.preventDefault();
    setExamError(null);
    if (!examName.trim()) {
      setExamError("Name the exam (e.g. “Anatomy CA2”).");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
      setExamError("Pick the exam date.");
      return;
    }
    if (examDate < today) {
      setExamError("That date has already passed.");
      return;
    }
    if (examPacks.length === 0) {
      setExamError("Choose at least one pack to include.");
      return;
    }
    setExamPending(true);
    if (auth) {
      try {
        await api("/api/exams", { method: "POST", body: { name: examName.trim(), date: examDate, pack_refs: examPacks } });
        setExamPending(false);
        setExamDialogOpen(false);
        setExamName("");
        examsRemote.reload();
        toast({ title: "Exam plan created", tone: "success" });
      } catch (err) {
        setExamPending(false);
        setExamError(err instanceof Error ? err.message : "Could not create the exam.");
      }
      return;
    }
    const created: LocalExam = {
      id: makeId("exam"),
      name: examName.trim(),
      date: examDate,
      packIds: examPacks,
      createdAt: new Date().toISOString(),
      archivedAt: null,
    };
    setExams([created, ...exams]);
    setExamPending(false);
    setExamDialogOpen(false);
    setExamName("");
    toast({ title: "Exam plan created", tone: "success" });
  };

  const deleteExam = async (view: ExamView) => {
    if (view.guest) {
      setExams(exams.filter((e) => e.id !== view.id));
      toast({ title: "Exam removed", tone: "default" });
      return;
    }
    try {
      await api(`/api/exams/${view.id}`, { method: "DELETE" });
      examsRemote.reload();
      toast({ title: "Exam removed", tone: "default" });
    } catch (err) {
      toast({ title: "Could not remove exam", description: err instanceof Error ? err.message : undefined, tone: "error" });
    }
  };

  if (loading) {
    return (
      <div>
        <Label>Progress</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Progress</h1>
        <div className="mt-8">
          <ScreenSkeleton rows={4} />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div>
        <Label>Progress</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Progress</h1>
        <Notice
          tone="error"
          className="mt-8"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                history.reload();
                scoreboard.reload();
                topics.reload();
                streakRemote.reload();
                examsRemote.reload();
              }}
            >
              Try again
            </Button>
          }
        >
          {loadError}
        </Notice>
      </div>
    );
  }

  const nothingYet = (auth ? scoreboard.data?.scoreboard.cardsAnswered ?? 0 : attempts.length) === 0;

  return (
    <div className="space-y-14 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>{auth ? "Synced to your account" : "On this device · Lagos time"}</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Progress</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
            Useful signals, no performance theatre: what you know, what keeps slipping, and what to hit next.
          </p>
        </div>
        <nav aria-label="Progress sections" className="flex flex-wrap gap-1.5">
          {sections.map((s) => {
            const active = activeSection === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (activeSection !== s.id) playUiSound("navigation.tab");
                  setActiveSection(s.id);
                  document.getElementById(`section-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className={`relative min-h-9 rounded-full px-3.5 text-xs transition-colors duration-200 ${
                  active
                    ? "text-cloud"
                    : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="progress-section-pill"
                    className="absolute inset-0 rounded-full bg-ink"
                    transition={{ duration: 0.28, ease: MOTION_EASE.spring }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {nothingYet ? (
        <EmptyState
          tone="playful"
          icon={<TrendingUp className="h-6 w-6" aria-hidden="true" />}
          title="Nothing to show yet."
          body="Finish one study session and this page comes alive: streak, history, weak topics and a plan for your next exam."
          action="Study a pack"
          onAction={() => navigate("setup")}
        />
      ) : null}

      {/* ------------------------------ Overview ------------------------------ */}
      <section data-aos="fade-up" id="section-overview" className="scroll-mt-24">
        <Label>Overview</Label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Surface className="p-5">
            <div className="flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
              <Label>Streak</Label>
            </div>
            <p className="mt-2 font-display text-5xl leading-none text-ink">
              <NumberPopIn value={streak.current} />
              <span className="ml-1.5 text-base text-ink/50">days</span>
            </p>
            <p className="mt-2 text-xs text-ink/55">Longest: {pluralize(streak.longest, "day")}</p>
          </Surface>
          <Surface className="p-5">
            <Label>Cards answered</Label>
            <p className="mt-2 font-display text-5xl leading-none text-ink">
              <NumberPopIn value={auth ? scoreboard.data?.scoreboard.cardsAnswered ?? 0 : attempts.length} delay={0.05} />
            </p>
            <p className="mt-2 text-xs text-ink/55">Across {pluralize(auth ? scoreboard.data?.scoreboard.runs ?? 0 : runs.length, "run")}</p>
          </Surface>
          <Surface className="p-5">
            <Label>Accuracy</Label>
            <p className="mt-2 font-display text-5xl leading-none text-ink">
              <NumberPopIn
                value={`${Math.round((auth ? scoreboard.data?.scoreboard.accuracy ?? 0 : guestScoreboard.accuracy) * 100)}%`}
                delay={0.1}
              />
            </p>
            <div className="mt-3">
              <ProgressBar
                value={(auth ? scoreboard.data?.scoreboard.accuracy ?? 0 : guestScoreboard.accuracy) * 100}
                tone="success"
                label="Accuracy"
              />
            </div>
          </Surface>
          <Surface className="p-5">
            <Label>Streak calendar</Label>
            <p className="mt-2 font-display text-4xl leading-none text-ink">{formatShortDate(today)}</p>
            <p className="mt-2 text-xs text-ink/55">Today · Africa/Lagos</p>
          </Surface>
        </div>

        {/* Personal bests */}
        <Surface className="mt-4 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
            <Label>Best session per pack</Label>
          </div>
          {(auth ? scoreboard.data?.scoreboard.bestRunPerPack ?? [] : guestScoreboard.bestRunPerPack).length === 0 ? (
            <p className="mt-3 text-sm text-ink/55">Complete a run to set your first personal best.</p>
          ) : (
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {(auth
                ? (scoreboard.data?.scoreboard.bestRunPerPack ?? []).map((b) => ({
                    id: b.pack_ref,
                    title: b.pack_ref.startsWith("lib:") ? "Library pack" : packs.find((p) => `pack:${p.id}` === b.pack_ref)?.title ?? "Pack",
                    score: b.strictCorrect,
                    answered: b.answered,
                    ms: b.durationMs,
                  }))
                : guestScoreboard.bestRunPerPack.map((b) => ({
                    id: b.pack_ref,
                    title: packs.find((p) => p.id === b.pack_ref)?.title ?? "Pack",
                    score: b.strictCorrect,
                    answered: b.answered,
                    ms: b.durationMs,
                  }))
              ).map((best, index) => (
                <motion.li
                  key={best.id}
                  initial={{ opacity: 0, y: 8 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ delay: Math.min(index * 0.04, 0.2), duration: 0.3, ease: MOTION_EASE.standard }}
                  className="flex items-center justify-between gap-3 rounded-xl bg-surface-muted/70 px-4 py-3 transition-colors duration-300 hover:bg-lilac-mist/70"
                >
                  <span className="min-w-0 truncate text-sm text-ink">{best.title}</span>
                  <span className="shrink-0 text-right">
                    <span className="block font-display text-2xl leading-none text-ink tabular-nums">
                      {best.score}
                      <span className="text-sm text-ink/40">/{best.answered || "-"}</span>
                    </span>
                    <span className="mt-0.5 block text-[11px] text-ink/45">{best.ms ? formatDuration(best.ms) : "-"}</span>
                  </span>
                </motion.li>
              ))}
            </ul>
          )}
        </Surface>
      </section>

      {/* ------------------------------ Calendar ------------------------------ */}
      <section data-aos="fade-up" id="section-calendar" className="scroll-mt-24">
        <Label>Streak calendar</Label>
        <p className="mt-2 max-w-xl text-xs leading-5 text-ink/55">
          A day counts when you give at least one non-blank answer. Days use Africa/Lagos time and the moment you answered.
        </p>
        <StreakCalendar activeDates={streak.activeDates} today={today} />
      </section>

      {/* ------------------------------ Topics ------------------------------ */}
      <section data-aos="fade-up" id="section-topics" className="scroll-mt-24">
        <Label>Weak topics</Label>
        <p className="mt-2 max-w-xl text-xs leading-5 text-ink/55">
          Accuracy over your last 20 attempts per topic. Only topics with 5 or more attempts are ranked, weakest first.
        </p>
        {weakTopics.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<Target className="h-6 w-6" aria-hidden="true" />}
              title="Not enough data yet."
              body="Answer a few cards with a topic filled in (paste import or the card editor) and your weakest topics will show up here."
              action="Go study"
              onAction={() => navigate("setup")}
            />
          </div>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {weakTopics.map((t, index) => (
              <motion.li
                key={t.topic}
                initial={{ opacity: 0, y: 8 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ delay: Math.min(index * 0.04, 0.24), duration: 0.3, ease: MOTION_EASE.standard }}
                className="rounded-2xl border border-border-soft bg-cloud px-4 py-3.5 transition-colors duration-300 hover:border-lavender/70 sm:px-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-muted text-xs tabular-nums text-ink/60">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">{t.topic}</p>
                      <p className="text-[11px] text-ink/50">
                        {t.overriddenCorrect}/{t.attempts} correct · {pluralize(t.attempts, "attempt")}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-display text-2xl leading-none tabular-nums ${
                      t.accuracy < 0.5 ? "text-error" : t.accuracy < 0.75 ? "text-warning-ink" : "text-success"
                    }`}
                  >
                    {Math.round(t.accuracy * 100)}%
                  </span>
                </div>
                <ProgressBar
                  className="mt-3"
                  value={t.accuracy * 100}
                  tone={t.accuracy < 0.5 ? "lavender" : t.accuracy < 0.75 ? "lavender" : "success"}
                  label={`${t.topic} accuracy`}
                />
              </motion.li>
            ))}
          </ul>
        )}
      </section>

      {/* ------------------------------ History ------------------------------ */}
      <section data-aos="fade-up" id="section-history" className="scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label>Session history</Label>
            <p className="mt-2 text-xs leading-5 text-ink/55">
              Date, pack, mode, strict and overridden score, and how long it took.
            </p>
          </div>
        </div>
        {historyRuns.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<ListChecks className="h-6 w-6" aria-hidden="true" />}
              title="No sessions yet."
              body="Finish a study session and it will appear here with your score and how long it took."
              action="Study a pack"
              onAction={() => navigate("setup")}
            />
          </div>
        ) : (
          <div className="mt-4 overflow-hidden rounded-[22px] border border-border-soft bg-cloud">
            <div className="hidden grid-cols-[1.6fr_0.7fr_0.8fr_0.8fr_0.6fr] gap-3 border-b border-border-soft px-5 py-3 text-[10px] uppercase tracking-[0.16em] text-ink/45 sm:grid">
              <span>Pack</span>
              <span>Mode</span>
              <span>Strict</span>
              <span>Overridden</span>
              <span className="text-right">Time</span>
            </div>
            <ul>
              {historyRuns.map((run, index) => (
                <motion.li
                  key={run.run_id}
                  initial={{ opacity: 0, y: 8 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ delay: Math.min(index * 0.03, 0.2), duration: 0.3, ease: MOTION_EASE.standard }}
                  className="grid grid-cols-1 gap-1 border-b border-border-soft px-4 py-3.5 transition-colors duration-300 last:border-b-0 hover:bg-surface-muted/50 sm:grid-cols-[1.6fr_0.7fr_0.8fr_0.8fr_0.6fr] sm:items-center sm:gap-3 sm:px-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink">{run.pack_title}</span>
                    <span className="block text-[11px] text-ink/45">
                      {formatShortDate(run.started_at)} · {timeAgo(run.started_at)}
                      {!run.completed ? " · left early" : ""}
                    </span>
                  </span>
                  <span className="text-xs text-ink/60">{run.mode === "reverse" ? "Reverse" : "Normal"}</span>
                  <span className="text-xs tabular-nums text-ink">
                    {run.strict_score}/{run.answered}
                    <span className="ml-1 text-ink/40">{Math.round(run.strict_accuracy * 100)}%</span>
                  </span>
                  <span className="text-xs tabular-nums text-ink">
                    {run.overridden_score}/{run.answered}
                    {run.overridden_score !== run.strict_score ? (
                      <span className="ml-1.5 rounded-full bg-lime/60 px-1.5 py-0.5 text-[10px] text-ink">override</span>
                    ) : null}
                  </span>
                  <span className="text-xs tabular-nums text-ink/60 sm:text-right">
                    {run.duration_ms !== null ? formatDuration(run.duration_ms) : "-"}
                  </span>
                </motion.li>
              ))}
            </ul>
          </div>
        )}
        {auth && history.data?.has_more ? (
          <p className="mt-3 text-center text-xs text-ink/45">Showing your 30 most recent runs.</p>
        ) : null}
      </section>

      {/* ------------------------------- Exams ------------------------------- */}
      <section data-aos="fade-up" id="section-exams" className="scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Label>Exam countdown</Label>
            <p className="mt-2 max-w-xl text-xs leading-5 text-ink/55">
              Set a date and the packs in scope. The daily target is the remaining cards divided by the days left, recalculated
              every day.
            </p>
          </div>
          <Button onClick={() => setExamDialogOpen((v) => !v)} iconLeft={<CalendarPlus className="h-4 w-4" />}>
            {examDialogOpen ? "Close" : "Plan an exam"}
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {examDialogOpen ? (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.995 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.995 }}
              transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
            >
          <Surface className="mt-4 p-5 sm:p-6">
            <form onSubmit={submitExam} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Exam name" required value={examName} onChange={setExamName} maxLength={80} placeholder="e.g. Anatomy CA2" />
                <Field label="Exam date" type="date" required value={examDate} onChange={setExamDate} min={today} />
              </div>
              <div>
                <span className="mb-2 block text-xs text-ink/75">Packs in scope{examPacks.length > 0 ? ` (${examPacks.length})` : ""}</span>
                {packs.length === 0 ? (
                  <Notice tone="info">Create a pack first, exams are planned over packs.</Notice>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {packs.map((pack) => {
                      const value = auth ? `pack:${pack.id}` : pack.id;
                      const active = examPacks.includes(value);
                      return (
                        <button
                          key={pack.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            playUiSound("interaction.toggle");
                            setExamPacks((prev) => (active ? prev.filter((v) => v !== value) : [...prev, value]));
                          }}
                          className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs transition ${
                            active
                              ? "border-lavender-deep bg-lilac-mist text-ink"
                              : "border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
                          }`}
                        >
                          {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                          {pack.title}
                          <span className="text-ink/40">({pack.cards.length})</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {auth ? (
                  <p className="mt-2 text-[11px] text-ink/45">Only text cards in packs synced to your account are counted on the server.</p>
                ) : null}
              </div>
              {examError ? <Notice tone="error">{examError}</Notice> : null}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" type="button" onClick={() => setExamDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={examPending} disabled={packs.length === 0}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create exam plan
                </Button>
              </div>
            </form>
          </Surface>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {examViews.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" aria-hidden="true" />}
              title="No exams planned."
              body="Add your next test or exam and the app will work out how many cards a day keep you on track, and warn you if that number gets unreasonable."
              action="Plan an exam"
              onAction={() => setExamDialogOpen(true)}
            />
          </div>
        ) : (
          <>
            {activeExams.length > 0 ? (
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {activeExams.map((exam) => (
                  <ExamCard key={exam.id} exam={exam} onDelete={() => void deleteExam(exam)} />
                ))}
              </div>
            ) : null}
            {archivedExams.length > 0 ? (
              <div className="mt-6">
                <Label>Archived exams</Label>
                <ul className="mt-3 space-y-2">
                  {archivedExams.map((exam) => (
                    <li key={exam.id} className="flex items-center justify-between gap-3 rounded-xl border border-border-soft bg-cloud px-4 py-3">
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-ink/70">{exam.name}</span>
                        <span className="block text-[11px] text-ink/45">{exam.date} · {pluralize(exam.packIds.length, "pack")}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Pill tone="neutral">Archived</Pill>
                        <button
                          type="button"
                          onClick={() => {
                            playUiSound("interaction.tap");
                            void deleteExam(exam);
                          }}
                          aria-label={`Remove ${exam.name}`}
                          className="grid h-10 w-10 place-items-center rounded-lg text-ink/40 transition hover:bg-error/10 hover:text-error"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Streak calendar                                                      */
/* ------------------------------------------------------------------ */

function StreakCalendar({ activeDates, today }: { activeDates: string[]; today: string }) {
  const active = useMemo(() => new Set(activeDates), [activeDates]);
  const [weekOffset, setWeekOffset] = useState(0); // 0 = week ending today (Lagos)
  const end = addDays(today, -weekOffset * 7);
  const start = addDays(end, -6);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const monthLabelText = diffDays(start, end) >= 0 && monthLabel(start) === monthLabel(end) ? `${monthLabel(start)} ${start.slice(0, 4)}` : `${monthLabel(start)} to ${monthLabel(end)}`;
  const canGoBack = weekOffset < 16;

  return (
    <Surface className="mt-4 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            playUiSound("navigation.backward");
            setWeekOffset((w) => Math.min(16, w + 1));
          }}
          disabled={!canGoBack}
          aria-label="Previous week"
          className="grid h-11 w-11 place-items-center rounded-full border border-border-soft text-ink/60 transition hover:border-lavender-deep hover:text-ink disabled:opacity-30"
        >
          ‹
        </button>
        <SwapText text={monthLabelText} className="text-center text-sm text-ink" />
        <button
          type="button"
          onClick={() => {
            playUiSound("navigation.forward");
            setWeekOffset((w) => Math.max(0, w - 1));
          }}
          disabled={weekOffset === 0}
          aria-label="Next week"
          className="grid h-11 w-11 place-items-center rounded-full border border-border-soft text-ink/60 transition hover:border-lavender-deep hover:text-ink disabled:opacity-30"
        >
          ›
        </button>
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1.5 sm:gap-2">
        {days.map((day, dayIndex) => {
          const isActive = active.has(day);
          const isToday = day === today;
          const isFuture = day > today;
          return (
            <div key={day} className="flex flex-col items-center gap-1.5">
              <span className={`text-[10px] uppercase tracking-[0.12em] ${isToday ? "text-ink" : "text-ink/40"}`}>
                {weekdayShortFromIso(day)}
              </span>
              <span
                title={`${day}${isActive ? " · studied" : ""}`}
                style={{ animationDelay: `${dayIndex * 35}ms` }}
                className={`grid aspect-square w-full max-w-11 animate-crudd-pop-in place-items-center rounded-[12px] text-[11px] tabular-nums transition hover:-translate-y-0.5 ${
                  isActive
                    ? "bg-lime text-ink"
                    : isToday
                      ? "border-2 border-lavender-deep text-ink"
                      : isFuture
                        ? "border border-dashed border-ink/10 text-ink/25"
                        : "bg-surface-muted text-ink/45"
                }`}
              >
                {Number(day.slice(8))}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-ink/50">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-lime" aria-hidden="true" /> Studied
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border-2 border-lavender-deep" aria-hidden="true" /> Today
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-surface-muted" aria-hidden="true" /> Quiet day
        </span>
      </div>
      {weekOffset === 0 ? (
        <p className="mt-3 text-[11px] text-ink/45">Scroll back through the last 16 weeks with the arrows.</p>
      ) : null}
    </Surface>
  );
}

/* ------------------------------------------------------------------ */
/* Exam card                                                            */
/* ------------------------------------------------------------------ */

function ExamCard({ exam, onDelete }: { exam: ExamView; onDelete: () => void }) {
  const plan = exam.plan;
  if (!plan) return null;
  const daysLeft = plan.days_left;
  const urgency = daysLeft <= 3 ? "bg-ink text-cloud" : daysLeft <= 7 ? "bg-lavender text-ink" : "bg-cloud text-ink border border-border-soft";
  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={`relative overflow-hidden rounded-[26px] p-6 sm:p-7 ${urgency}`}>
      {daysLeft <= 7 ? (
        <span
          className={`pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full ${daysLeft <= 3 ? "bg-lavender/25" : "bg-cloud/40"}`}
          aria-hidden="true"
        />
      ) : null}
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <Label className={daysLeft <= 3 ? "text-cloud/55" : daysLeft <= 7 ? "text-ink/55" : ""}>
            {daysLeft === 0 ? "Today" : `${pluralize(daysLeft, "day")} left`}
          </Label>
          <h3 className="mt-2 font-display text-4xl leading-[0.95] tracking-[-0.02em]">{exam.name}</h3>
          <p className={`mt-1.5 text-xs ${daysLeft <= 3 ? "text-cloud/60" : "text-ink/55"}`}>
            {exam.date} · {exam.packLabels.slice(0, 3).join(", ")}
            {exam.packLabels.length > 3 ? ` +${exam.packLabels.length - 3}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            onDelete();
          }}
          aria-label={`Remove ${exam.name}`}
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${
            daysLeft <= 3 ? "text-cloud/55 hover:bg-cloud/15 hover:text-cloud" : "text-ink/40 hover:bg-error/10 hover:text-error"
          }`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="relative mt-6 grid grid-cols-3 gap-3">
        <div>
          <p className="font-display text-5xl leading-none">
            <NumberPopIn value={plan.daily_target} />
          </p>
          <p className={`mt-1.5 text-[11px] uppercase tracking-[0.14em] ${daysLeft <= 3 ? "text-cloud/50" : "text-ink/45"}`}>Cards a day</p>
        </div>
        <div>
          <p className={`font-display text-5xl leading-none ${daysLeft <= 3 ? "text-lime" : ""}`}>
            <NumberPopIn value={plan.remaining} delay={0.06} />
          </p>
          <p className={`mt-1.5 text-[11px] uppercase tracking-[0.14em] ${daysLeft <= 3 ? "text-cloud/50" : "text-ink/45"}`}>Remaining</p>
        </div>
        <div>
          <p className="font-display text-5xl leading-none">
            <NumberPopIn value={plan.total_cards} delay={0.12} />
          </p>
          <p className={`mt-1.5 text-[11px] uppercase tracking-[0.14em] ${daysLeft <= 3 ? "text-cloud/50" : "text-ink/45"}`}>In scope</p>
        </div>
      </div>

      <div className="relative mt-6">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span>Today: {plan.completed_today} of {plan.daily_target}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {plan.remaining_today === 0 ? "Target done" : `${plan.remaining_today} left today`}
          </span>
        </div>
        <ProgressBar
          value={plan.completed_today}
          max={Math.max(1, plan.daily_target)}
          tone={daysLeft <= 3 ? "lime" : "lavender"}
          label={`${exam.name} today's target`}
        />
      </div>

      {plan.warn_high_daily ? (
        <p className={`relative mt-4 rounded-xl px-3 py-2 text-xs leading-5 ${daysLeft <= 3 ? "bg-cloud/10 text-cloud/85" : "bg-warning/12 text-warning-ink"}`}>
          That&apos;s more than 100 cards a day. It is doable, but consider trimming the packs in scope or adding a day or two.
        </p>
      ) : null}

      {plan.due_count > 0 ? (
        <p className={`relative mt-3 text-[11px] ${daysLeft <= 3 ? "text-cloud/55" : "text-ink/50"}`}>
          {pluralize(plan.due_count, "card")} due for review today are included in the target.
        </p>
      ) : null}
    </motion.div>
  );
}

export { BarChart3 };
