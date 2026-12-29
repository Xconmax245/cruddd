"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Crown,
  Link2,
  MessageCircle,
  RotateCcw,
  Send,
  Share2,
  Swords,
  Timer,
  X,
} from "lucide-react";
import {
  api,
  ApiClientError,
  type ChallengeAttemptResponse,
  type ChallengeListItem,
  type ChallengeView,
  type LeaderboardRow,
  type LibraryListItem,
} from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import { toUuid } from "@/lib/run-remote";
import {
  BackLink,
  Button,
  EmptyState,
  Field,
  Label,
  Notice,
  Pill,
  ScreenSkeleton,
  Segmented,
  SelectField,
  Surface,
  toast,
} from "@/components/ui/primitives";
import { NumberPopIn, NumberPulse } from "@/components/motion/number-pop-in";
import { formatDuration, pluralize, timeAgo } from "@/lib/format";
import type { ResultCardPayload } from "@/lib/result-card";
import { ResultCardDialog } from "@/components/share/result-card-dialog";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function shareUrl(code: string): string {
  if (typeof window === "undefined") return `/challenges/${code}`;
  return `${window.location.origin}/challenges/${code}`;
}

export function ChallengeLandingScreen({ code: codeProp }: { code?: string }) {
  const { auth, navigate, params } = useApp();
  const code = codeProp ?? params.challengeCode ?? "";
  const [view, setView] = useState<ChallengeView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!auth || !code) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
    });
    api<ChallengeView>(`/api/challenges/${encodeURIComponent(code)}`)
      .then((result) => {
        if (cancelled) return;
        setView(result);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(friendly(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth, code, reloadKey]);

  if (!auth) {
    return (
      <div className="mx-auto max-w-2xl">
        <Label>Challenge</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink">Sign in to open this challenge.</h1>
        <p className="mt-4 text-sm leading-6 text-ink/60">
          Challenge links are for signed-in students in the department only.
        </p>
        <div className="mt-8">
          <EmptyState
            tone="playful"
            icon={<Swords className="h-6 w-6" aria-hidden="true" />}
            title="A classmate is waiting."
            body="Sign in to see the cards, take your one shot, and find out who actually knows it."
            action="Sign in or create account"
            onAction={() => navigate("auth", { authMode: "login" })}
          />
        </div>
      </div>
    );
  }

  if (loading) return <ScreenSkeleton rows={2} />;

  if (error) {
    return (
      <div className="mx-auto max-w-2xl">
        <BackLink onClick={() => navigate("challenges")}>Back to challenges</BackLink>
        <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>}>
          {error}
        </Notice>
      </div>
    );
  }

  if (!view || view.state === "not_found") {
    return (
      <div className="mx-auto max-w-2xl">
        <Label>Challenge</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink">This link goes nowhere.</h1>
        <p className="mt-4 text-sm leading-6 text-ink/60">The challenge code doesn’t match any challenge. Check the link and try again.</p>
        <div className="mt-8">
          <EmptyState icon={<Link2 className="h-6 w-6" aria-hidden="true" />} title="Not found." body="Ask your classmate to send the link again." action="My challenges" onAction={() => navigate("challenges")} />
        </div>
      </div>
    );
  }

  if (view.state === "revoked") {
    return (
      <div className="mx-auto max-w-2xl">
        <Label>Challenge</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink">This challenge was revoked.</h1>
        <p className="mt-4 text-sm leading-6 text-ink/60">The creator pulled the link. Nothing to play here any more.</p>
        <div className="mt-8">
          <EmptyState icon={<Link2 className="h-6 w-6" aria-hidden="true" />} title="Link closed." body="Challenge links can be revoked at any time by their creator." action="My challenges" onAction={() => navigate("challenges")} />
        </div>
      </div>
    );
  }

  if (view.state === "not_ready") {
    return (
      <div className="mx-auto max-w-2xl">
        <Label>Challenge</Label>
        <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.04em] text-ink">{view.title ?? "Challenge"}</h1>
        <p className="mt-4 text-sm leading-6 text-ink/60">
          The challenger hasn’t finished their own run yet. The link unlocks the moment they do, come back in a minute.
        </p>
        <div className="mt-8">
          <EmptyState icon={<Timer className="h-6 w-6" aria-hidden="true" />} title="Almost ready." body="The challenger has to complete the run first, so nobody can peek at the answers." action="Refresh" onAction={() => setReloadKey((k) => k + 1)} secondaryAction="My challenges" onSecondaryAction={() => navigate("challenges")} />
        </div>
      </div>
    );
  }

  return <ReadyChallenge view={view} code={code} />;
}

function ReadyChallenge({ view, code }: { view: ChallengeView; code: string }) {
  const { navigate } = useApp();
  const [mode, setMode] = useState<"intro" | "playing" | "result">(view.my_attempt ? "result" : "intro");
  const [result, setResult] = useState<ChallengeAttemptResponse | null>(null);
  const [revoking, setRevoking] = useState(false);

  const cards = view.cards ?? [];
  const settings = view.settings ?? { mode: "normal", count: cards.length, timer_seconds: null };
  const leaderboard: LeaderboardRow[] = result?.leaderboard ?? view.leaderboard ?? [];
  const myAttempt = result?.attempt ?? view.my_attempt ?? null;

  const handleRevoke = async () => {
    setRevoking(true);
    try {
      await api(`/api/challenges/${encodeURIComponent(code)}`, { method: "PATCH", body: { revoked: true } });
      toast({ title: "Challenge revoked", description: "The link no longer opens.", tone: "default" });
      navigate("challenges");
    } catch (err) {
      setRevoking(false);
      toast({ title: "Could not revoke", description: friendly(err), tone: "error" });
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      toast({ title: "Link copied", tone: "success" });
    } catch {
      toast({ title: "Copy failed", description: shareUrl(code), tone: "info" });
    }
  };

  if (mode === "playing") {
    return (
      <ChallengeRun
        view={view}
        code={code}
        onDone={(attempt) => {
          setResult(attempt);
          setMode("result");
        }}
        onCancel={() => setMode("intro")}
      />
    );
  }

  if (mode === "result" && myAttempt) {
    return (
      <ChallengeResult
        view={view}
        code={code}
        attempt={result?.attempt ?? { id: myAttempt.id, score: myAttempt.score, total: myAttempt.total, duration_ms: myAttempt.duration_ms, created_at: myAttempt.created_at }}
        review={result?.review ?? view.my_attempt?.results?.map((r) => ({ card_ref: r.card_ref, typed: r.typed ?? "", strict_correct: r.strict_correct, timed_out: r.timed_out, question: "", answer: "", alternatives: [], source: "" })) ?? []}
        leaderboard={leaderboard}
        cards={cards}
        isFresh={result !== null}
        onBack={() => navigate("challenges")}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink onClick={() => navigate("challenges")}>Back to challenges</BackLink>

      <div data-aos="fade-up" className="flex flex-wrap items-center gap-2">
        <Pill tone="lime" icon={<Swords className="h-3 w-3" />}>
          Challenge
        </Pill>
        {view.course ? <Pill tone="lilac">{view.course}</Pill> : null}
        {view.is_creator ? <Pill tone="ink">You created this</Pill> : null}
      </div>
      <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.035em] text-ink sm:text-6xl">{view.title}</h1>
      <p className="mt-4 max-w-xl text-sm leading-6 text-ink/60">
        {settings.mode === "reverse"
          ? "Reverse mode: you’ll see the answer and type the question."
          : "You’ll see the prompt and type the answer."}{" "}
        One attempt only. Minor typos are forgiven (94% match), no overrides.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Surface className="p-5">
          <Label>Cards</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">{cards.length}</p>
        </Surface>
        <Surface className="p-5">
          <Label>Timer</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            {settings.timer_seconds ? `${settings.timer_seconds}s` : "Off"}
          </p>
          <p className="mt-1.5 text-xs text-ink/50">{settings.timer_seconds ? "per card" : "take your time (not too much)"}</p>
        </Surface>
        <Surface className="p-5">
          <Label>Players so far</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">{leaderboard.length}</p>
          <p className="mt-1.5 text-xs text-ink/50">ranked by score, then speed</p>
        </Surface>
      </div>

      {view.is_creator && !view.creator_done ? (
        <Notice tone="warning" className="mt-6">
          You must finish your own run first before anyone else can open this link.
        </Notice>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={() => setMode("playing")} disabled={cards.length === 0}>
          <Swords className="h-4 w-4" aria-hidden="true" />
          {view.is_creator && !view.creator_done ? "Take your run first" : "Start my one attempt"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      {leaderboard.length > 0 ? (
        <div className="mt-10">
          <Label>Leaderboard</Label>
          <LeaderboardTable rows={leaderboard} />
        </div>
      ) : null}

      {view.is_creator ? (
        <Surface tone="muted" className="mt-10 p-5 sm:p-6">
          <Label>Share this challenge</Label>
          <p className="mt-2 text-xs leading-5 text-ink/60">
            Anyone signed in with this link can see these cards. Share it inside your department only.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copyLink()} iconLeft={<Copy className="h-4 w-4" />}>
              Copy link
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Can you beat me on "${view.title}"? ${shareUrl(code)}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-soft bg-cloud px-4 text-sm text-ink transition hover:border-success hover:text-success"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Share on WhatsApp
            </a>
            <Button variant="destructive" loading={revoking} onClick={() => void handleRevoke()}>
              Revoke link
            </Button>
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The one-shot run                                                     */
/* ------------------------------------------------------------------ */

function ChallengeRun({
  view,
  code,
  onDone,
  onCancel,
}: {
  view: ChallengeView;
  code: string;
  onDone: (attempt: ChallengeAttemptResponse) => void;
  onCancel: () => void;
}) {
  const cards = useMemo(() => (view.cards ?? []).filter((c) => c.type === "text" || c.image_url), [view.cards]);
  const settings = view.settings ?? { mode: "normal", count: cards.length, timer_seconds: null };
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [itemMs, setItemMs] = useState<Record<string, number>>({});
  const [startedAt] = useState(() => Date.now());
  const [cardShownAt, setCardShownAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const submitLock = useRef(false);

  const card = cards[index] ?? null;
  const timer = settings.timer_seconds;

  const advance = useCallback(
    (value: string) => {
      if (!card) return;
      const at = Date.now();
      const nextAnswers = { ...answers, [card.id]: value };
      const nextMs = { ...itemMs, [card.id]: Math.min(at - cardShownAt, 24 * 60 * 60 * 1000) };
      setAnswers(nextAnswers);
      setItemMs(nextMs);
      setTyped("");
      if (index + 1 >= cards.length) {
        setSubmitting(true);
        const total = at - startedAt;
        api<ChallengeAttemptResponse>(`/api/challenges/${encodeURIComponent(code)}/attempt`, {
          method: "POST",
          body: {
            id: toUuid(crypto.randomUUID()),
            code,
            answers: nextAnswers,
            item_ms: nextMs,
            duration_ms: Math.max(0, total),
          },
        })
          .then((res) => {
            setSubmitting(false);
            onDone(res);
          })
          .catch((err: unknown) => {
            setSubmitting(false);
            setError(friendly(err));
          });
        return;
      }
      setIndex((i) => i + 1);
      const t = Date.now();
      setCardShownAt(t);
      setNow(t);
      inputRef.current?.focus();
    },
    [answers, card, cardShownAt, cards.length, code, index, itemMs, onDone, startedAt],
  );

  // Timestamp-based per-card timer.
  useEffect(() => {
    if (!timer || submitting) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [timer, submitting]);

  const remaining = timer ? Math.max(0, timer - Math.floor((now - cardShownAt) / 1000)) : null;

  // Auto-submit as a blank (timed out) answer when the card timer expires.
  useEffect(() => {
    if (!timer || submitting || submitLock.current) return;
    if (now - cardShownAt >= timer * 1000) {
      submitLock.current = true;
      const t = window.setTimeout(() => {
        submitLock.current = false;
        advance("");
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [now, timer, cardShownAt, submitting, advance]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [index]);

  if (submitting) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <span className="grid h-16 w-16 animate-crudd-pulse place-items-center rounded-[22px_26px_22px_26px] bg-ink text-lime">
          <Swords className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-6 font-display text-4xl text-ink">Grading your run…</h1>
        <p className="mt-2 text-sm text-ink/55">The server is checking every answer. No pressure.</p>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="mx-auto max-w-md">
        <Notice tone="error">This challenge has no playable cards.</Notice>
      </div>
    );
  }

  const prompt =
    card.prompt ??
    (settings.mode === "reverse" ? card.answer ?? card.question ?? "" : card.question ?? "");

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            playUiSound("navigation.backward");
            onCancel();
          }}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-ink/55 transition hover:text-ink"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Leave challenge
        </button>
        <div className="flex items-center gap-3 text-xs tabular-nums">
          <span className="text-ink/55">
            {index + 1} / {cards.length}
          </span>
          {remaining !== null ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                remaining <= 5 ? "bg-error/15 text-error" : "bg-lilac-mist text-ink"
              }`}
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              <NumberPulse value={`${remaining}s`} />
            </span>
          ) : null}
        </div>
      </div>

      <div className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-ink/8">
        <motion.div
          className="h-full rounded-full bg-lavender-deep"
          initial={false}
          animate={{ width: `${((index + (submitting ? 1 : 0)) / cards.length) * 100}%` }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={card.id}
          initial={{ opacity: 0, x: 28 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -28 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-[26px] border border-border-soft bg-cloud p-6 shadow-[0_18px_48px_-24px_rgba(25,23,31,0.3)] sm:p-10"
        >
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-lilac-mist px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
              {settings.mode === "reverse" ? "Type the question" : "Type the answer"}
            </span>
            {card.topic ? <span className="text-xs text-ink/50">{card.topic}</span> : null}
          </div>
          {card.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={card.image_url} alt="Challenge picture" className="mt-6 max-h-72 w-full rounded-2xl border border-border-soft object-contain" />
          ) : null}
          <h1 className="mt-8 font-display text-3xl leading-tight text-ink sm:text-4xl">{prompt}</h1>

          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault();
              advance(typed);
            }}
          >
            <label htmlFor="challenge-answer" className="mb-2 block text-xs text-ink/70">
              Your answer
            </label>
            <input
              id="challenge-answer"
              ref={inputRef}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Type it, then press Enter"
              className="min-h-13 w-full rounded-xl border border-border-soft bg-cloud px-4 text-base text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
            />
            {error ? (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            ) : null}
            <div className="mt-5 flex items-center justify-between gap-3">
              <p className="text-[11px] text-ink/45">One attempt only, answers are revealed after the run.</p>
              <Button type="submit">
                {index + 1 >= cards.length ? "Finish & grade" : "Next card"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Results + leaderboard                                                */
/* ------------------------------------------------------------------ */

function ChallengeResult({
  view,
  code,
  attempt,
  review,
  leaderboard,
  cards,
  isFresh,
  onBack,
}: {
  view: ChallengeView;
  code: string;
  attempt: { id: string; score: number; total: number; duration_ms: number; created_at: string };
  review: Array<{ card_ref: string; typed: string; strict_correct: boolean; timed_out: boolean; question: string; answer: string; alternatives: string[]; source: string }>;
  leaderboard: LeaderboardRow[];
  cards: ChallengeView["cards"];
  isFresh: boolean;
  onBack: () => void;
}) {
  const { navigate, auth } = useApp();
  const myRow = leaderboard.find((r) => r.is_me);
  const accuracy = attempt.total > 0 ? attempt.score / attempt.total : 0;
  const FULL_CARD = cards ?? [];

  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const userName = auth?.profile.name;
  const attemptScore = attempt.score;
  const attemptTotal = attempt.total;
  const attemptDuration = attempt.duration_ms;
  const sharePayload = useMemo<ResultCardPayload>(
    () => ({
      name: userName?.split(/\s+/)[0],
      title: view.title ?? "Challenge",
      course: view.course,
      score: attemptScore,
      total: attemptTotal,
      accuracy,
      durationMs: attemptDuration,
      message:
        accuracy >= 0.9
          ? "Okay, professor."
          : accuracy >= 0.7
            ? "You're cooking."
            : accuracy >= 0.4
              ? "Respectable. Mostly."
              : "Respectfully, revise this.",
      link: shareUrl(code),
      linkLabel: "Challenge link",
      eyebrow: "Challenge result",
    }),
    [attemptDuration, attemptScore, attemptTotal, accuracy, code, userName, view.course, view.title],
  );
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Copy failed", description: shareUrl(code), tone: "info" });
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink onClick={onBack}>Back to challenges</BackLink>

      <Label>{view.title} · challenge result</Label>
      <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.035em] text-ink sm:text-6xl">
        {accuracy >= 0.9 ? "Okay, professor." : accuracy >= 0.7 ? "You're cooking." : accuracy >= 0.4 ? "Respectable. Mostly." : "Respectfully, revise this."}
      </h1>
      {!isFresh ? (
        <p className="mt-3 text-sm text-ink/55">Your first attempt is already in. Only the first attempt counts.</p>
      ) : null}

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <div className="rounded-[24px] bg-ink p-6 text-cloud sm:col-span-1">
          <Label className="text-cloud/55">Score</Label>
          <p className="mt-2 font-display text-6xl leading-none text-lime">
            <NumberPopIn value={`${attempt.score}/${attempt.total}`} />
          </p>
          <p className="mt-2 text-xs text-cloud/55">{Math.round(accuracy * 100)}% correct</p>
        </div>
        <div className="rounded-[24px] border border-border-soft bg-cloud p-6">
          <Label>Time</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">{formatDuration(attempt.duration_ms)}</p>
          <p className="mt-2 text-xs text-ink/50">Tie-breaker: faster wins</p>
        </div>
        <div className="rounded-[24px] border border-border-soft bg-cloud p-6">
          <Label>Your rank</Label>
          <p className="mt-2 font-display text-5xl leading-none text-ink">
            {myRow ? `#${myRow.rank}` : "-"}
          </p>
          <p className="mt-2 text-xs text-ink/50">of {pluralize(leaderboard.length, "player")}</p>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        <Button onClick={() => setShareOpen(true)} iconLeft={<Share2 className="h-4 w-4" />}>
          Share result card
        </Button>
        <Button variant="secondary" onClick={() => void copyLink()} iconLeft={copied ? <Check className="h-4 w-4 text-success" /> : <Link2 className="h-4 w-4" />}>
          {copied ? "Link copied" : "Share challenge link"}
        </Button>
        <Button variant="ghost" onClick={() => navigate("challenges")}>
          My challenges
        </Button>
        <Button variant="ghost" onClick={onBack} iconLeft={<RotateCcw className="h-4 w-4" />}>
          Challenge home
        </Button>
      </div>

      {review.length > 0 ? (
        <div className="mt-10">
          <Label>Answers, revealed</Label>
          <ul className="intro-list mt-4 space-y-2.5">
            {review.map((item) => {
              const card = FULL_CARD.find((c) => c.id === item.card_ref);
              return (
                <li
                  key={item.card_ref}
                  className={`rounded-2xl border p-4 sm:p-5 ${
                    item.strict_correct ? "border-success/25 bg-success/5" : "border-error/25 bg-error/5"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${
                        item.strict_correct ? "bg-success text-cloud" : "bg-error text-cloud"
                      }`}
                      aria-hidden="true"
                    >
                      {item.strict_correct ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-6 text-ink">{item.question || card?.question || "Card"}</p>
                      <p className="mt-1 text-xs leading-5 text-ink/70">
                        Correct answer: <span className="text-ink">{item.answer || card?.answer || "-"}</span>
                        {item.alternatives.length > 0 ? ` · also ${item.alternatives.join("; ")}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-ink/55">
                        {item.timed_out
                          ? "Timed out, counted as missed."
                          : item.typed
                            ? `You typed: ${item.typed}`
                            : "You left this blank."}
                      </p>
                      {item.source || card?.source ? <p className="mt-1 text-[11px] text-ink/45">Source: {item.source || card?.source}</p> : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="mt-10">
        <Label>Leaderboard</Label>
        {leaderboard.length > 0 ? (
          <LeaderboardTable rows={leaderboard} />
        ) : (
          <p className="mt-3 text-sm text-ink/55">No scores yet. Be the first.</p>
        )}
      </div>

      <ResultCardDialog open={shareOpen} onClose={() => setShareOpen(false)} payload={sharePayload} />
    </div>
  );
}

function LeaderboardTable({ rows }: { rows: LeaderboardRow[] }) {
  const medal = ["bg-lime text-ink", "bg-lilac-mist text-ink", "bg-surface-muted text-ink"];
  return (
    <ol className="intro-list mt-4 overflow-hidden rounded-[22px] border border-border-soft bg-cloud">
      {rows.map((row) => (
        <li
          key={`${row.user_id}-${row.rank}`}
          className={`flex items-center gap-3 border-b border-border-soft px-4 py-3.5 last:border-b-0 sm:px-5 ${
            row.is_me ? "bg-lilac-mist/50" : ""
          }`}
        >
          <span
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs tabular-nums ${
              row.rank <= 3 ? medal[row.rank - 1] : "bg-surface-muted text-ink/60"
            }`}
          >
            {row.rank === 1 ? <Crown className="h-4 w-4" aria-hidden="true" /> : row.rank}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-sm text-ink">
              <span className="truncate">{row.is_me ? `${row.name} (you)` : row.name}</span>
              {row.is_creator ? (
                <span className="shrink-0 rounded-full bg-lavender/30 px-2 py-0.5 text-[10px] uppercase tracking-[0.1em] text-ink/70">
                  Challenger
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 block text-[11px] text-ink/45">{timeAgo(row.attempted_at)}</span>
          </span>
          <span className="text-right">
            <span className="block font-display text-2xl leading-none text-ink tabular-nums">
              {row.score}
              <span className="text-sm text-ink/40">/{row.total}</span>
            </span>
            <span className="mt-0.5 block text-[11px] tabular-nums text-ink/45">{formatDuration(row.duration_ms)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Challenges hub: list mine + create                                   */
/* ------------------------------------------------------------------ */

export function ChallengesScreen() {
  const { auth, navigate, packs } = useApp();
  const [creating, setCreating] = useState(false);
  const [source, setSource] = useState<string>("");
  const [mode, setMode] = useState<"normal" | "reverse">("normal");
  const [count, setCount] = useState("10");
  const [timer, setTimer] = useState<"off" | "15" | "30" | "60">("30");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ code: string; notice: string; title: string } | null>(null);

  const mine = useRemote<{ challenges: ChallengeListItem[] }>(() => api("/api/challenges"), [auth?.user.id], Boolean(auth));
  const library = useRemote<{ library: LibraryListItem[] }>(() => api("/api/library?limit=100"), [auth?.user.id], Boolean(auth));

  const packOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    packs
      .filter((p) => p.cards.some((c) => c.type === "text"))
      .forEach((p) => opts.push({ value: `pack:${toUuid(p.id)}`, label: `${p.title} (my pack · ${pluralize(p.cards.length, "card")})` }));
    (library.data?.library ?? []).forEach((l) =>
      opts.push({ value: `lib:${l.library_pack_id}`, label: `${l.title} (library · ${pluralize(l.card_count, "card")})` }),
    );
    return opts;
  }, [packs, library.data]);

  useEffect(() => {
    if (!source && packOptions.length > 0) {
      // Defer the selection so the effect body does not call setState synchronously.
      const id = window.setTimeout(() => setSource(packOptions[0].value), 0);
      return () => window.clearTimeout(id);
    }
  }, [source, packOptions]);

  if (!auth) {
    return (
      <div className="mx-auto max-w-3xl">
        <Label>Challenges</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Challenge a classmate.</h1>
        <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
          Freeze a pack into a one-shot quiz, send a WhatsApp link, and see who actually knows it. Challenge links are for
          signed-in students only.
        </p>
        <div className="mt-8">
          <EmptyState
            tone="playful"
            icon={<Swords className="h-6 w-6" aria-hidden="true" />}
            title="Bragging rights need a login."
            body="Sign in to create challenge links from your packs or library packs, and to play the links classmates send you."
            action="Sign in or create account"
            onAction={() => navigate("auth", { authMode: "login" })}
          />
        </div>
      </div>
    );
  }

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!source) {
      setError("Pick a pack to challenge with. Create a pack first if you have none.");
      return;
    }
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      setError("Choose a card count between 1 and 500.");
      return;
    }
    setPending(true);
    try {
      const body = source.startsWith("lib:")
        ? { library_pack_id: source.slice(4), settings: { mode, count: n, timer_seconds: timer === "off" ? null : Number(timer) } }
        : { pack_ref: source, settings: { mode, count: n, timer_seconds: timer === "off" ? null : Number(timer) } };
      const result = await api<{ challenge: ChallengeListItem; notice: string }>("/api/challenges", { method: "POST", body });
      setPending(false);
      setCreated({ code: result.challenge.code, notice: result.notice, title: result.challenge.title });
      mine.reload();
    } catch (err) {
      setPending(false);
      setError(friendly(err));
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div data-aos="fade-up" className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>One-shot quizzes</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Challenges</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
            Freeze cards, order and timer into a link. Friends get one attempt; the server grades it; fastest correct run tops
            the board.
          </p>
        </div>
        <Button onClick={() => setCreating((v) => !v)} iconLeft={<Swords className="h-4 w-4" />}>
          {creating ? "Close creator" : "New challenge"}
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {creating ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <Surface className="mt-8 p-6 sm:p-7" data-aos="fade-up">
              {created ? (
                <div>
                  <Label>Challenge ready</Label>
                  <h2 className="mt-2 font-display text-3xl text-ink">{created.title}</h2>
                  <p className="mt-3 text-xs leading-5 text-ink/60">{created.notice}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <code className="rounded-xl bg-ink px-4 py-3 text-sm tracking-wider text-lime">{created.code}</code>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void navigator.clipboard.writeText(shareUrl(created.code)).then(() => toast({ title: "Link copied", tone: "success" }));
                      }}
                      iconLeft={<Copy className="h-4 w-4" />}
                    >
                      Copy link
                    </Button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(`Can you beat me on "${created.title}"? ${shareUrl(created.code)}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-soft bg-cloud px-4 text-sm text-ink transition hover:border-success hover:text-success"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      WhatsApp
                    </a>
                    <Button onClick={() => navigate("challenge", { challengeCode: created.code })}>
                      Open challenge
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <p className="mt-3 text-[11px] text-ink/50">
                    Finish your own run first, the link stays locked for others until you do.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCreate} className="grid gap-5">
                  <div>
                    <Label>New challenge</Label>
                    <h2 className="mt-2 font-display text-3xl text-ink">Freeze a quiz.</h2>
                  </div>

                  {packOptions.length === 0 ? (
                    <Notice tone="info">
                      You have no text-card packs yet. Create a pack (or copy one from the library) and come back.
                      <button
                        type="button"
                        onClick={() => {
                          playUiSound("interaction.tap");
                          navigate("packs");
                        }}
                        className="ml-1 font-medium underline underline-offset-4"
                      >
                        Go to my packs
                      </button>
                    </Notice>
                  ) : (
                    <SelectField label="Pack to challenge with" value={source} onChange={setSource} options={packOptions} />
                  )}

                  <div className="grid gap-5 sm:grid-cols-3">
                    <div>
                      <span className="mb-2 block text-xs text-ink/75">Mode</span>
                      <Segmented
                        label="Challenge mode"
                        value={mode}
                        onChange={setMode}
                        options={[
                          { value: "normal", label: "Q → A" },
                          { value: "reverse", label: "A → Q" },
                        ]}
                      />
                    </div>
                    <Field label="Cards" type="number" inputMode="numeric" value={count} onChange={setCount} min={1} />
                    <div>
                      <span className="mb-2 block text-xs text-ink/75">Timer per card</span>
                      <Segmented
                        label="Challenge timer"
                        value={timer}
                        onChange={setTimer}
                        options={[
                          { value: "off", label: "Off" },
                          { value: "15", label: "15s" },
                          { value: "30", label: "30s" },
                          { value: "60", label: "60s" },
                        ]}
                      />
                    </div>
                  </div>

                  {error ? <Notice tone="error">{error}</Notice> : null}

                  <div className="flex justify-end">
                    <Button type="submit" loading={pending} disabled={packOptions.length === 0}>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Create challenge link
                    </Button>
                  </div>
                </form>
              )}
            </Surface>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div data-aos="fade-up" className="mt-10">
        <Label>Challenges you created</Label>
        {mine.loading ? (
          <div className="mt-4">
            <ScreenSkeleton rows={2} />
          </div>
        ) : mine.error ? (
          <Notice tone="error" className="mt-4" action={<Button size="sm" variant="secondary" onClick={mine.reload}>Try again</Button>}>
            {mine.error}
          </Notice>
        ) : (mine.data?.challenges.length ?? 0) === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<Swords className="h-6 w-6" aria-hidden="true" />}
              title="No challenges yet."
              body="Freeze one of your packs into a one-shot quiz and send the link to a classmate. Or paste a code from a link someone sent you below."
              action={creating ? undefined : "New challenge"}
              onAction={creating ? undefined : () => setCreating(true)}
            />
          </div>
        ) : (
          <ul className="intro-list mt-4 grid gap-3 sm:grid-cols-2">
            {mine.data?.challenges.map((c) => (
              <li key={c.code} className="flex flex-col justify-between rounded-2xl border border-border-soft bg-cloud p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-display text-2xl leading-tight text-ink">{c.title}</p>
                    <p className="mt-1 text-xs text-ink/50">
                      {pluralize(c.card_count, "card")} · {c.settings?.mode === "reverse" ? "Reverse" : "Normal"} ·{" "}
                      {c.settings?.timer_seconds ? `${c.settings.timer_seconds}s timer` : "no timer"} · {timeAgo(c.created_at)}
                    </p>
                  </div>
                  {c.revoked ? <Pill tone="error">Revoked</Pill> : <Pill tone="success">Live</Pill>}
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  <code className="truncate rounded-lg bg-surface-muted px-2.5 py-1.5 text-[11px] text-ink/70">{c.code}</code>
                  <Button size="sm" variant="secondary" onClick={() => navigate("challenge", { challengeCode: c.code })}>
                    Open
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
