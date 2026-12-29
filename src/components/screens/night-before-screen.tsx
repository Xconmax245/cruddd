"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  CheckCircle2,
  MoonStar,
  Printer,
  RefreshCw,
  Sparkles,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import type { NightBeforeCard, NightBeforeSheet } from "@/lib/api";
import { api, ApiClientError } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import type { LocalAttempt, LocalPack, ReviewStateMap } from "@/lib/guest-store";
import { MOTION_EASE, useShouldReduceMotion } from "@/lib/motion";
import { formatDate, formatShortDate, pluralize } from "@/lib/format";

const CACHE_PREFIX = "crudd.nightBefore.v1:";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function buildGuestSheet(packs: LocalPack[], review: ReviewStateMap, attempts: LocalAttempt[]): NightBeforeSheet {
  const cardIndex = new Map<string, { question: string; answer: string; source: string; topic: string }>();
  for (const pack of packs) {
    for (const card of pack.cards) {
      cardIndex.set(card.id, {
        question: card.question,
        answer: card.answer,
        source: card.source,
        topic: card.topic,
      });
    }
  }

  const latestAny = new Map<string, LocalAttempt>();
  const latestWrong = new Map<string, LocalAttempt>();
  for (let i = attempts.length - 1; i >= 0; i -= 1) {
    const a = attempts[i];
    const ref = a.cardRef || a.cardId;
    if (!latestAny.has(ref)) latestAny.set(ref, a);
    if (!a.strictCorrect && !latestWrong.has(ref)) latestWrong.set(ref, a);
  }

  const sureWrongRefs = new Set<string>();
  for (const [ref, a] of latestAny) {
    if (!a.strictCorrect && a.confidence === "sure" && a.typed.trim() !== "") sureWrongRefs.add(ref);
  }
  const inDeck = Object.values(review).filter((state) => state.in_mistake_deck);
  const candidateRefs = new Set<string>([...inDeck.map((s) => s.card_ref), ...sureWrongRefs]);

  const sureWrong: NightBeforeCard[] = [];
  const mistakes: NightBeforeCard[] = [];
  for (const ref of candidateRefs) {
    const state = review[ref];
    const latest = latestAny.get(ref);
    const wrong = latestWrong.get(ref);
    const content = cardIndex.get(ref) ?? cardIndex.get(latest?.cardId ?? "");
    const fallbackQuestion = latest?.question ?? "";
    const question = content?.question ?? fallbackQuestion;
    if (!question.trim()) continue;
    const isSureWrong =
      latest !== undefined &&
      !latest.strictCorrect &&
      latest.confidence === "sure" &&
      latest.typed.trim() !== "";
    const item: NightBeforeCard = {
      card_ref: ref,
      question,
      answer: content?.answer ?? latest?.answer ?? "",
      alternatives: [],
      source: content?.source ?? latest?.source ?? "",
      topic: content?.topic ?? latest?.topic ?? "",
      typed: wrong?.typed ?? null,
      last_miss_at: wrong?.answeredAt ?? null,
      due_on: state?.due_on ?? null,
      stage: state?.stage ?? null,
    };
    if (isSureWrong) sureWrong.push(item);
    else mistakes.push(item);
  }

  const byRecent = (a: NightBeforeCard, b: NightBeforeCard) =>
    new Date(b.last_miss_at ?? 0).getTime() - new Date(a.last_miss_at ?? 0).getTime();
  const byDue = (a: NightBeforeCard, b: NightBeforeCard) => {
    if (a.due_on !== b.due_on) return (a.due_on ?? "9999-99-99").localeCompare(b.due_on ?? "9999-99-99");
    return byRecent(a, b);
  };
  sureWrong.sort(byRecent);
  mistakes.sort(byDue);

  return {
    generated_at: new Date().toISOString(),
    name: "Device only",
    sure_wrong: sureWrong.slice(0, 250),
    mistakes: mistakes.slice(0, 250),
  };
}

interface CachedSheet {
  data: NightBeforeSheet;
  savedAt: string;
}

function readCache(key: string): CachedSheet | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSheet> | null;
    if (parsed?.data && Array.isArray(parsed.data.sure_wrong) && Array.isArray(parsed.data.mistakes)) {
      return {
        data: parsed.data as NightBeforeSheet,
        savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
      };
    }
  } catch {
    // Corrupt or unavailable cache, fall through.
  }
  return null;
}

function writeCache(key: string, data: NightBeforeSheet): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ data, savedAt: new Date().toISOString() }));
  } catch {
    // Storage unavailable or full: the live sheet still works.
  }
}

export function NightBeforeScreen() {
  const { auth, packs, review, attempts, navigate, online } = useApp();
  const reduce = useShouldReduceMotion();
  const [remoteSheet, setRemoteSheet] = useState<NightBeforeSheet | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(auth));
  const [reloadKey, setReloadKey] = useState(0);

  const cachedSheet = useMemo(() => {
    if (auth) return null;
    return buildGuestSheet(packs, review, attempts);
  }, [auth, packs, review, attempts]);

  useEffect(() => {
    if (!auth) return;
    const cacheKey = `${CACHE_PREFIX}${auth.user.id}`;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
    });
    api<NightBeforeSheet>("/api/progress/night-before")
      .then((data) => {
        if (cancelled) return;
        setRemoteSheet(data);
        setCachedAt(null);
        setError(null);
        setLoading(false);
        writeCache(cacheKey, data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const cached = readCache(cacheKey);
        setLoading(false);
        if (cached) {
          setRemoteSheet(cached.data);
          setCachedAt(cached.savedAt);
          setError(
            err instanceof ApiClientError && err.isNetwork
              ? "You're offline. Showing your saved sheet from earlier."
              : "Couldn't refresh, so this is your saved sheet from earlier.",
          );
        } else {
          setError(
            err instanceof ApiClientError && err.isNetwork
              ? "You appear to be offline. Reconnect once to save your sheet for offline reading."
              : friendly(err),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [auth, reloadKey]);

  const sheet = auth ? remoteSheet : cachedSheet;
  const backToMistakes = () => navigate("mistakes");
  const total = sheet ? sheet.sure_wrong.length + sheet.mistakes.length : 0;

  if (loading && !sheet) {
    return (
      <div className="mx-auto max-w-3xl px-3 py-6 sm:px-6 sm:py-10">
        <div className="mb-5 h-11 w-44 rounded-full bg-[#E6E0F2]" aria-hidden="true" />
        <div className="rounded-[26px] border border-[#E9E5EF] bg-[#FDFCFF] p-6 sm:p-10" aria-busy="true" aria-label="Loading sheet">
          <div className="skeleton h-3 w-32 rounded-full" />
          <div className="skeleton mt-6 h-14 w-3/4 rounded-2xl" />
          <div className="skeleton mt-3 h-4 w-1/2 rounded-full" />
          <div className="mt-8 space-y-3">
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#EFEBF8] pb-16 pt-[calc(0.75rem+var(--safe-top))] print:bg-white print:pb-0 print:pt-0">
      <div className="print-hidden sticky top-0 z-20 border-b border-[#E9E5EF] bg-[#FDFCFF]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              playUiSound("navigation.backward");
              backToMistakes();
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-[#19171F]/65 transition hover:bg-[#F0EDF5] hover:text-[#19171F]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Mistakes
          </button>
          <div className="flex items-center gap-2">
            {cachedAt ? (
              <span className="hidden items-center gap-1.5 rounded-full border border-[#E9E5EF] bg-[#F0EDF5] px-3 py-1.5 text-[11px] text-[#19171F]/60 sm:inline-flex">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Saved copy
              </span>
            ) : null}
            <span className="hidden text-[11px] text-[#19171F]/45 md:inline">Screenshot it or save as PDF</span>
            <button
              type="button"
              onClick={() => {
                playUiSound("interaction.tap");
                window.print();
              }}
              disabled={!sheet || total === 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#19171F] px-4 text-sm text-[#FDFCFF] transition hover:bg-[#19171F]/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print / save PDF
            </button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-3 py-5 sm:px-6 sm:py-10 print:max-w-none print:p-0">
        {error ? (
          <div
            role="status"
            className="print-hidden mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D8A64A]/45 bg-[#FFF8E8] px-4 py-3 text-xs leading-5 text-[#19171F]"
          >
            <span className="inline-flex items-start gap-2">
              {cachedAt ? (
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6418]" aria-hidden="true" />
              ) : (
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6418]" aria-hidden="true" />
              )}
              <span>{error}</span>
            </span>
            {!online || cachedAt ? (
              <button
                type="button"
                onClick={() => {
                  playUiSound("interaction.tap");
                  setReloadKey((k) => k + 1);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#19171F]/15 bg-white px-3 text-xs text-[#19171F] transition hover:border-[#19171F]/40"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
            ) : null}
          </div>
        ) : null}

        {!sheet ? (
          <div className="rounded-[26px] border border-[#E9E5EF] bg-[#FDFCFF] p-8 text-center text-[#19171F]">
            <MoonStar className="mx-auto h-8 w-8 text-[#8D78DB]" aria-hidden="true" />
            <h1 className="mt-4 font-display text-4xl leading-none tracking-[-0.03em]">The sheet couldn&apos;t load.</h1>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#19171F]/60">
              Check your connection and try once more. After one successful load it stays available offline here.
            </p>
            <button
              type="button"
              onClick={() => {
                playUiSound("interaction.tap");
                setReloadKey((k) => k + 1);
              }}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#19171F] px-4 text-sm text-[#FDFCFF]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          </div>
        ) : (
          <motion.article
            initial={reduce ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.42, ease: MOTION_EASE.reveal }}
            className="sheet-paper overflow-hidden rounded-[26px] border border-[#E9E5EF] bg-[#FDFCFF] text-[#19171F] shadow-[0_28px_70px_-36px_rgba(25,23,31,0.42)] print:rounded-none print:border-0 print:shadow-none"
          >
            <header className="relative overflow-hidden border-b border-[#E9E5EF] px-6 py-8 sm:px-10 sm:py-10">
              <span
                className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#B9A7F5]/35 blur-2xl"
                aria-hidden="true"
              />
              <span
                className="pointer-events-none absolute -bottom-10 right-16 h-20 w-20 rotate-12 rounded-[22px_28px_22px_28px] bg-[#C7F36B]"
                aria-hidden="true"
              />
              <div className="relative flex items-center justify-between gap-3">
                <span className="text-xl tracking-[-0.06em]">crudd</span>
                <span className="rounded-full border border-[#19171F]/10 bg-white/70 px-3 py-1 text-[10px] uppercase tracking-[0.2em] text-[#19171F]/55">
                  Night-before sheet
                </span>
              </div>
              <h1 className="relative mt-7 max-w-xl font-display text-[3.4rem] leading-[0.9] tracking-[-0.04em] sm:text-[4.2rem]">
                Night-before{" "}
                <span className="relative inline-block">
                  <span className="relative z-10">sheet.</span>
                  <span
                    className="absolute inset-x-0 bottom-1 z-0 h-3 -rotate-1 rounded bg-[#C7F36B]"
                    aria-hidden="true"
                  />
                </span>
              </h1>
              <p className="relative mt-4 max-w-lg text-sm leading-6 text-[#19171F]/60">
                Every answer your brain dropped, in one clean page. Screenshot it, or print it and keep it beside you.
              </p>
              <div className="relative mt-5 flex flex-wrap items-center gap-2 text-[11px] text-[#19171F]/60">
                <span className="rounded-full bg-[#EDE7FF] px-3 py-1.5">
                  {sheet.name ? `${sheet.name} · ` : ""}
                  {formatDate(sheet.generated_at)}
                </span>
                {sheet.sure_wrong.length > 0 ? (
                  <span className="rounded-full border border-[#D95C70]/25 bg-[#D95C70]/8 px-3 py-1.5 text-[#A63A4C]">
                    {pluralize(sheet.sure_wrong.length, "sure-but-wrong")}
                  </span>
                ) : null}
                {sheet.mistakes.length > 0 ? (
                  <span className="rounded-full bg-[#F0EDF5] px-3 py-1.5">
                    {pluralize(sheet.mistakes.length, "mistake")}
                  </span>
                ) : null}
                {cachedAt ? (
                  <span className="rounded-full bg-[#F0EDF5] px-3 py-1.5">
                    Saved {formatShortDate(cachedAt)}
                  </span>
                ) : null}
              </div>
            </header>

            {total === 0 ? (
              <div className="px-6 py-14 text-center sm:px-10 print:py-10">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#EDE7FF] text-[#8D78DB]">
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </span>
                <h2 className="mt-5 font-display text-4xl leading-none tracking-[-0.03em]">Nothing to cram tonight.</h2>
                <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#19171F]/60">
                  Your mistake deck is empty. Go get some sleep, or do a quick run and come back if anything trips you up.
                </p>
              </div>
            ) : (
              <div className="space-y-9 px-5 py-7 sm:px-10 sm:py-9">
                {sheet.sure_wrong.length > 0 ? (
                  <SheetSection
                    title="Sure, but wrong"
                    eyebrow="Top priority"
                    tone="error"
                    subtitle="You were confident and still missed it. These are the ones to stare at."
                    cards={sheet.sure_wrong}
                    reduce={reduce}
                  />
                ) : null}
                {sheet.mistakes.length > 0 ? (
                  <SheetSection
                    title="Your mistakes"
                    eyebrow={sheet.sure_wrong.length > 0 ? "Also revise" : "Mistake deck"}
                    tone="lavender"
                    subtitle="Missed cards still clearing. Read the answer once, then cover it and say it back."
                    cards={sheet.mistakes}
                    reduce={reduce}
                  />
                ) : null}
              </div>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E9E5EF] px-6 py-4 text-[10px] uppercase tracking-[0.16em] text-[#19171F]/40 sm:px-10">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Read it. Say it. Sleep.
              </span>
              <span>crudd · {formatShortDate(sheet.generated_at)}</span>
            </footer>
          </motion.article>
        )}
      </main>
    </div>
  );
}

function SheetSection({
  title,
  eyebrow,
  subtitle,
  tone,
  cards,
  reduce,
}: {
  title: string;
  eyebrow: string;
  subtitle: string;
  tone: "error" | "lavender";
  cards: NightBeforeCard[];
  reduce: boolean;
}) {
  const accent =
    tone === "error"
      ? { bar: "bg-[#D95C70]", chip: "bg-[#D95C70]/10 text-[#A63A4C] border-[#D95C70]/25", index: "bg-[#D95C70] text-white" }
      : { bar: "bg-[#8D78DB]", chip: "bg-[#EDE7FF] text-[#5B49A3] border-[#B9A7F5]/50", index: "bg-[#8D78DB] text-white" };

  return (
    <motion.section
      initial={reduce ? { opacity: 1 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: MOTION_EASE.reveal }}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-1 h-10 w-1.5 shrink-0 rounded-full ${accent.bar}`} aria-hidden="true" />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] ${accent.chip}`}>
              {eyebrow}
            </span>
            <span className="text-[11px] tabular-nums text-[#19171F]/45">{pluralize(cards.length, "card")}</span>
          </div>
          <h2 className="mt-1.5 font-display text-3xl leading-none tracking-[-0.025em] sm:text-4xl">{title}</h2>
          <p className="mt-1.5 text-xs leading-5 text-[#19171F]/55">{subtitle}</p>
        </div>
      </div>

      <ol className="mt-4 space-y-3">
        {cards.map((card, index) => (
          <motion.li
            key={card.card_ref}
            initial={reduce ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, ease: MOTION_EASE.reveal, delay: Math.min(index, 8) * 0.035 }}
            className="sheet-item rounded-2xl border border-[#E9E5EF] bg-white p-4 sm:p-5"
          >
            <div className="flex items-start gap-3">
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[11px] tabular-nums ${accent.index}`}
                aria-hidden="true"
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {card.topic ? (
                    <span className="rounded-full bg-[#EDE7FF] px-2.5 py-0.5 text-[10px] text-[#19171F]/70">{card.topic}</span>
                  ) : null}
                  {card.source ? (
                    <span className="rounded-full border border-[#E9E5EF] px-2.5 py-0.5 text-[10px] text-[#19171F]/55">
                      {card.source}
                    </span>
                  ) : null}
                  {card.due_on ? (
                    <span className="ml-auto text-[10px] tabular-nums text-[#19171F]/35">Due {formatShortDate(card.due_on)}</span>
                  ) : null}
                </div>

                <p className="mt-2.5 font-display text-[1.35rem] leading-[1.25] tracking-[-0.01em] text-[#19171F]">
                  {card.question}
                </p>

                {card.typed ? (
                  <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-5 text-[#19171F]/55">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-[#19171F]/40">You wrote</span>
                    <span className="line-through decoration-[#D95C70]/50">{card.typed}</span>
                  </p>
                ) : null}

                <div className="mt-2.5 rounded-xl border border-[#E9E5EF] bg-[#F7F4FC] px-3 py-2">
                  <p className="text-[9px] uppercase tracking-[0.16em] text-[#19171F]/40">Correct answer</p>
                  <p className="mt-0.5 text-sm leading-5 text-[#19171F]">
                    {card.answer || "—"}
                    {card.alternatives.length > 0 ? (
                      <span className="text-[#19171F]/50"> · also {card.alternatives.join("; ")}</span>
                    ) : null}
                  </p>
                </div>
              </div>
            </div>
          </motion.li>
        ))}
      </ol>
    </motion.section>
  );
}
