"use client";

import { useState } from "react";
import { motion } from "motion/react";
import {
  Brain,
  CalendarCheck,
  CheckCircle2,
  Crown,
  Flame,
  Layers,
  Library,
  Plus,
  Swords,
  Trophy,
  Zap,
} from "lucide-react";
import {
  api,
  ApiClientError,
  type CheckInResponse,
  type LeaderboardResponse,
} from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import {
  Button,
  EmptyState,
  Label,
  Notice,
  Pill,
  ProgressBar,
  ScreenSkeleton,
  Surface,
  toast,
} from "@/components/ui/primitives";
import { pluralize, timeAgo } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const MEDALS = ["bg-lime text-ink", "bg-lilac-mist text-ink", "bg-lavender/45 text-ink"];

function levelTone(level: number): string {
  if (level >= 5) return "bg-lime text-ink";
  if (level >= 4) return "bg-lavender text-ink";
  if (level >= 3) return "bg-lilac-mist text-ink";
  if (level >= 2) return "bg-surface-muted text-ink";
  return "bg-ink/5 text-ink/60";
}

export function LeaderboardScreen() {
  const { auth, navigate, dataVersion } = useApp();

  if (!auth) {
    return (
      <div className="mx-auto max-w-3xl">
        <Label>Department leaderboard</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Leaderboard</h1>
        <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
          Every signed-in student earns XP for signing in, finishing study sessions, getting answers right, taking on
          challenges and sharing packs. Sign in to see where you stand.
        </p>
        <div className="mt-8">
          <EmptyState
            tone="playful"
            icon={<Trophy className="h-6 w-6" aria-hidden="true" />}
            title="The board is for signed-in students."
            body="Your XP follows your account across devices, so it needs a login. Guest study stays private on this device."
            action="Sign in or create account"
            onAction={() => navigate("auth", { authMode: "login" })}
          />
        </div>
        <XpRulesCard />
      </div>
    );
  }

  return <SignedInLeaderboard key={auth.user.id} dataVersion={dataVersion} />;
}

function SignedInLeaderboard({ dataVersion }: { dataVersion: number }) {
  const { auth, navigate } = useApp();
  const state = useRemote<LeaderboardResponse>(() => api("/api/leaderboard"), [auth?.user.id, dataVersion], Boolean(auth));
  const [checking, setChecking] = useState(false);
  const [checkInNote, setCheckInNote] = useState<string | null>(null);

  const board = state.data?.leaderboard ?? null;
  const me = board?.me ?? null;
  const rows = board?.rows ?? [];

  const checkIn = async () => {
    setChecking(true);
    try {
      const result = await api<CheckInResponse>("/api/leaderboard", { method: "POST" });
      setChecking(false);
      if (result.sign_in === null) {
        setCheckInNote("Daily check-ins are not switched on yet. Ask your admin to apply the latest database update.");
        toast({ title: "Check-in unavailable", description: "The sign-in ledger is not set up yet.", tone: "error" });
        return;
      }
      if (result.sign_in.recorded) {
        toast({
          title: "Checked in",
          description: `Day ${result.sign_in.days} of signing in. Keep the streak alive tomorrow.`,
          tone: "success",
        });
      } else {
        toast({ title: "Already checked in today", description: "Come back tomorrow for more XP.", tone: "default" });
      }
      setCheckInNote(null);
      state.reload();
    } catch (err) {
      setChecking(false);
      toast({ title: "Could not check in", description: friendly(err), tone: "error" });
    }
  };

  return (
    <div className="mx-auto max-w-4xl pb-4">
      <div data-aos="fade-up" className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>Department leaderboard</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Leaderboard</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
            XP comes from real study: signing in daily, finishing sessions, answering correctly, taking challenges and
            sharing packs. Nobody can buy their way up.
          </p>
        </div>
        <Button variant="secondary" onClick={() => state.reload()} loading={state.loading && !state.data}>
          Refresh
        </Button>
      </div>

      {state.error ? (
        <Notice
          tone="error"
          className="mt-8"
          action={
            <Button size="sm" variant="secondary" onClick={state.reload}>
              Try again
            </Button>
          }
        >
          {state.error}
        </Notice>
      ) : !state.data ? (
        <div className="mt-8">
          <ScreenSkeleton rows={3} />
        </div>
      ) : (
        <>
          {/* ----------------------------- My XP ----------------------------- */}
          {me ? (
            <motion.section
              data-aos="fade-up"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: MOTION_EASE.reveal }}
              aria-label="Your XP"
              className="mt-8 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]"
            >
              <div className="relative overflow-hidden rounded-[26px] bg-ink p-6 text-cloud sm:p-7">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Label className="text-cloud/55">Your XP</Label>
                    <p className="mt-2 font-display text-6xl leading-none text-lime sm:text-7xl">{me.xp.toLocaleString()}</p>
                    <p className="mt-2 text-xs text-cloud/60">Rank #{me.rank} of {pluralize(board?.total_players ?? 0, "student")}</p>
                  </div>
                  <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[20px_24px_20px_24px] bg-lime text-ink">
                    <Trophy className="h-7 w-7" aria-hidden="true" />
                  </span>
                </div>
                <div className="mt-6">
                  <div className="flex items-center justify-between text-xs text-cloud/70">
                    <span className="inline-flex items-center gap-1.5">
                      <Pill tone="lime">Level {me.level}</Pill>
                      {me.level_title}
                    </span>
                    <span className="tabular-nums">
                      {me.xp - me.level_floor} / {me.level_next - me.level_floor} to level {me.level + 1}
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.round(me.level_progress * 100)}
                    tone="lime"
                    label="Progress to next level"
                    className="mt-3 bg-cloud/15"
                  />
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-2">
                  <Button variant="lime" loading={checking} onClick={() => void checkIn()} iconLeft={<CalendarCheck className="h-4 w-4" />}>
                    Check in for today
                  </Button>
                  <Button variant="ghost" className="text-cloud/80 hover:text-cloud" onClick={() => navigate("challenges")}>
                    Take a challenge for XP
                  </Button>
                </div>
                {checkInNote ? <p className="mt-3 text-[11px] leading-5 text-cloud/60">{checkInNote}</p> : null}
              </div>

              <Surface className="p-5 sm:p-6">
                <Label>Where your XP comes from</Label>
                <ul className="mt-4 space-y-3">
                  <BreakdownRow
                    icon={<Flame className="h-4 w-4" aria-hidden="true" />}
                    label="Sign-ins"
                    detail={`${pluralize(me.breakdown.signInDays, "day")} · ${pluralize(me.breakdown.signInStreak, "day")} streak`}
                    xp={me.breakdown.signInXp}
                  />
                  <BreakdownRow
                    icon={<Brain className="h-4 w-4" aria-hidden="true" />}
                    label="Study sessions"
                    detail={pluralize(me.breakdown.completedSessions, "completed session")}
                    xp={me.breakdown.studySessionXp}
                  />
                  <BreakdownRow
                    icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                    label="Correct answers"
                    detail={`${me.breakdown.strictCorrect} correct · ${me.breakdown.overrideCorrect} marked right`}
                    xp={me.breakdown.answerXp}
                  />
                  <BreakdownRow
                    icon={<Swords className="h-4 w-4" aria-hidden="true" />}
                    label="Challenges"
                    detail={`${pluralize(me.breakdown.challengeAttempts, "attempt")} · ${me.breakdown.challengeCorrect} correct`}
                    xp={me.breakdown.challengeXp}
                  />
                  <BreakdownRow
                    icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    label="Challenges & packs created"
                    detail={`${pluralize(me.breakdown.challengesCreated, "challenge")} · ${pluralize(me.breakdown.packsCreated, "pack")}`}
                    xp={me.breakdown.createdXp + me.breakdown.packXp}
                  />
                  <BreakdownRow
                    icon={<Library className="h-4 w-4" aria-hidden="true" />}
                    label="Library contributions"
                    detail={pluralize(me.breakdown.libraryApproved, "approved pack")}
                    xp={me.breakdown.libraryXp}
                  />
                </ul>
              </Surface>
            </motion.section>
          ) : null}

          {/* ----------------------------- Ranking ----------------------------- */}
          <section data-aos="fade-up" data-aos-delay="80" className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <Label>Everyone this week and beyond</Label>
                <h2 className="mt-2 font-display text-3xl text-ink sm:text-4xl">All-time XP ranking</h2>
              </div>
              {board ? (
                <p className="text-xs text-ink/50">
                  {pluralize(board.total_players, "student")} · {board.total_xp.toLocaleString()} XP earned in total
                </p>
              ) : null}
            </div>

            {rows.length === 0 ? (
              <div className="mt-5">
                <EmptyState
                  icon={<Trophy className="h-6 w-6" aria-hidden="true" />}
                  title="No one on the board yet."
                  body="Finish a study session and you will be the first name here."
                  action="Start studying"
                  onAction={() => navigate("setup")}
                />
              </div>
            ) : (
              <ol className="mt-5 overflow-hidden rounded-[24px] border border-border-soft bg-cloud">
                {rows.map((row, index) => (
                  <motion.li
                    key={row.user_id}
                    initial={{ opacity: 0, y: 10 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.32, ease: MOTION_EASE.reveal, delay: Math.min(index, 6) * 0.03 }}
                    className={`flex items-center gap-3 border-b border-border-soft px-4 py-3.5 last:border-b-0 sm:gap-4 sm:px-5 ${
                      row.is_me ? "bg-lilac-mist/50" : ""
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs tabular-nums ${
                        row.rank <= 3 ? MEDALS[row.rank - 1] : "bg-surface-muted text-ink/55"
                      }`}
                    >
                      {row.rank === 1 ? <Crown className="h-4 w-4" aria-hidden="true" /> : row.rank}
                    </span>
                    <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-lavender/35 text-xs text-ink/80 sm:grid">
                      {initials(row.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5 text-sm text-ink">
                        <span className="truncate">{row.is_me ? `${row.name} (you)` : row.name}</span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] ${levelTone(row.level)}`}>
                          Lv {row.level} · {row.level_title}
                        </span>
                      </span>
                      <span className="mt-1 block max-w-[220px]">
                        <ProgressBar value={Math.round(row.level_progress * 100)} tone={row.is_me ? "lavender" : "ink"} label={`${row.name} level progress`} />
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="flex items-center justify-end gap-1 font-display text-2xl leading-none text-ink tabular-nums">
                        <Zap className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
                        {row.xp.toLocaleString()}
                      </span>
                      <span className="mt-1 block text-[11px] text-ink/45">
                        {row.last_active_at ? `Active ${timeAgo(row.last_active_at)}` : "No activity yet"}
                      </span>
                    </span>
                  </motion.li>
                ))}
              </ol>
            )}
          </section>

          <XpRulesCard rules={state.data?.rules} />
        </>
      )}
    </div>
  );
}

function BreakdownRow({ icon, label, detail, xp }: { icon: React.ReactNode; label: string; detail: string; xp: number }) {
  return (
    <li className="flex items-center gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-lilac-mist text-lavender-deep">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink">{label}</span>
        <span className="block truncate text-[11px] text-ink/50">{detail}</span>
      </span>
      <span className="shrink-0 text-sm tabular-nums text-ink">+{xp.toLocaleString()}</span>
    </li>
  );
}

function XpRulesCard({ rules }: { rules?: Record<string, number> }) {
  const r = {
    signInBase: rules?.signInBase ?? 10,
    signInStreakStep: rules?.signInStreakStep ?? 2,
    signInStreakCap: rules?.signInStreakCap ?? 20,
    studySession: rules?.studySession ?? 20,
    strictCorrect: rules?.strictCorrect ?? 2,
    overrideCorrect: rules?.overrideCorrect ?? 1,
    challengeAttemptBase: rules?.challengeAttemptBase ?? 15,
    challengeCorrect: rules?.challengeCorrect ?? 3,
    challengeCreated: rules?.challengeCreated ?? 5,
    packCreated: rules?.packCreated ?? 5,
    libraryApproved: rules?.libraryApproved ?? 25,
  };
  const items: Array<{ icon: React.ReactNode; title: string; body: string }> = [
    { icon: <Flame className="h-4 w-4" aria-hidden="true" />, title: "Sign in daily", body: `+${r.signInBase} XP per day, plus +${r.signInStreakStep} XP for every extra day in a row (up to +${r.signInStreakCap}).` },
    { icon: <Brain className="h-4 w-4" aria-hidden="true" />, title: "Finish a study session", body: `+${r.studySession} XP each time you complete a run with at least one answer.` },
    { icon: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />, title: "Get answers right", body: `+${r.strictCorrect} XP per correct answer, +${r.overrideCorrect} XP when you mark a fair answer "I was right".` },
    { icon: <Swords className="h-4 w-4" aria-hidden="true" />, title: "Take a challenge", body: `+${r.challengeAttemptBase} XP for your one attempt, plus +${r.challengeCorrect} XP for every card you get right.` },
    { icon: <Layers className="h-4 w-4" aria-hidden="true" />, title: "Create and share", body: `+${r.challengeCreated} XP per challenge you create, +${r.packCreated} XP per pack, +${r.libraryApproved} XP when a pack is approved in the library.` },
  ];
  return (
    <section data-aos="fade-up" className="mt-12">
      <Label>How XP works</Label>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Surface key={item.title} tone="muted" className="p-5">
            <span className="flex items-center gap-2 text-sm text-ink">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-cloud text-lavender-deep">{item.icon}</span>
              {item.title}
            </span>
            <p className="mt-3 text-xs leading-5 text-ink/60">{item.body}</p>
          </Surface>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-5 text-ink/45">
        Levels rise every 100, 200, 300 XP and so on. Ranking is by total XP, then by correct answers, then by name.
      </p>
    </section>
  );
}
