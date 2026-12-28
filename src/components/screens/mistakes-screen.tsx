"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, Check, RotateCcw, Sparkles, Brain, ArrowRight, MoonStar } from "lucide-react";
import type { MistakeRow } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import { api } from "@/lib/api";
import {
  Button,
  Dialog,
  EmptyState,
  Label,
  Notice,
  Pill,
  ScreenSkeleton,
  Surface,
} from "@/components/ui/primitives";
import { formatShortDate, pluralize, timeAgo } from "@/lib/format";

interface MistakeItem {
  cardRef: string;
  question: string;
  answer: string;
  source: string;
  topic: string;
  stage: number;
  dueOn: string;
  daysCorrect: number;
  lastMissAt: string | null;
}

export function MistakesScreen() {
  const { packs, review, auth, navigate } = useApp();
  const [confirmClearId, setConfirmClearId] = useState<string | null>(null);
  const remote = useRemote<{ mistakes: MistakeRow[] }>(() => api("/api/progress/mistakes"), [auth?.user.id], Boolean(auth));

  const items = useMemo<MistakeItem[]>(() => {
    if (auth) {
      return (remote.data?.mistakes ?? []).map((m) => ({
        cardRef: m.card_ref,
        question: m.card?.question ?? "Card content unavailable",
        answer: m.card?.answer ?? "",
        source: m.card?.source ?? "",
        topic: m.card?.topic ?? "",
        stage: m.stage,
        dueOn: m.due_on,
        daysCorrect: m.days_correct_since_miss,
        lastMissAt: m.last_miss_at,
      }));
    }
    const cardIndex = new Map<string, { question: string; answer: string; source: string; topic: string }>();
    for (const pack of packs) {
      for (const card of pack.cards) cardIndex.set(card.id, card);
    }
    return Object.values(review)
      .filter((state) => state.in_mistake_deck)
      .map((state) => {
        const card = cardIndex.get(state.card_ref);
        return {
          cardRef: state.card_ref,
          question: card?.question ?? "Card was removed from its pack",
          answer: card?.answer ?? "",
          source: card?.source ?? "",
          topic: card?.topic ?? "",
          stage: state.stage,
          dueOn: state.due_on,
          daysCorrect: state.correct_days.length,
          lastMissAt: null,
        };
      })
      .sort((a, b) => b.stage - a.stage);
  }, [auth, remote.data, packs, review]);

  // How many more distinct Lagos days of correct answers before a card leaves the deck.
  const daysNeeded = (item: MistakeItem) => Math.max(0, 2 - item.daysCorrect);

  const studyPackRefs = useMemo(() => {
    // Mistakes study is only offered on-device for packs that still exist locally.
    const packIds = new Set<string>();
    for (const pack of packs) {
      if (pack.cards.some((c) => items.some((i) => i.cardRef === c.id))) packIds.add(pack.id);
    }
    return packIds;
  }, [packs, items]);

  if (!auth && items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <Label>Mistake deck</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Mistakes</h1>
        <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
          Every card you miss lands here, and leaves only after you get it right on two different days. Honest, if slightly
          rude about it.
        </p>
        <div className="mt-8">
          <EmptyState
            tone="playful"
            icon={<Sparkles className="h-6 w-6" aria-hidden="true" />}
            title="Nothing haunting you right now."
            body="Cards you get wrong during study collect here. Get a card right on 2 different days and it leaves the list. Study a pack or two and check back."
            action="Go study something"
            onAction={() => navigate("setup")}
            secondaryAction="Back to packs"
            onSecondaryAction={() => navigate("packs")}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>{auth ? "Synced mistake deck" : "Mistake deck · on this device"}</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Mistakes</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
            Cards enter on a miss and leave after correct answers on two different days since the last miss.
          </p>
        </div>
        {items.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => navigate("night-before")}
              iconLeft={<MoonStar className="h-4 w-4 text-lavender-deep" />}
            >
              Night-before sheet
            </Button>
            <span className="inline-flex items-center rounded-full bg-error/12 px-3 py-1 text-[11px] text-error">
              {pluralize(items.length, "card")} haunting you
            </span>
          </div>
        ) : null}
      </div>

      {auth && remote.loading ? (
        <div className="mt-8">
          <ScreenSkeleton rows={3} />
        </div>
      ) : auth && remote.error ? (
        <Notice tone="error" className="mt-8" action={<Button size="sm" variant="secondary" onClick={remote.reload}>Try again</Button>}>
          {remote.error}
        </Notice>
      ) : items.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            tone="playful"
            icon={<Sparkles className="h-6 w-6" aria-hidden="true" />}
            title="Nothing haunting you right now. Enjoy it."
            body="When you miss a card it lands here automatically, and it leaves after you get it right on two different days."
            action="Go to packs"
            onAction={() => navigate("packs")}
          />
        </div>
      ) : (
        <motion.ul layout className="mt-8 space-y-3">
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <motion.li
                key={item.cardRef}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-[22px] border border-border-soft bg-cloud p-5 transition-colors duration-300 hover:border-lavender/70 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap gap-1.5">
                      {item.topic ? <Pill tone="lilac">{item.topic}</Pill> : null}
                      {item.source ? <Pill tone="outline">{item.source}</Pill> : null}
                      <Pill tone="outline">Stage {item.stage}</Pill>
                    </div>
                    <p className="mt-3 text-base leading-7 text-ink">{item.question}</p>
                    <p className="mt-2 text-sm text-ink/70">
                      <span className="text-[11px] uppercase tracking-[0.12em] text-ink/40">Answer </span>
                      {item.answer || "-"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-3 py-1.5 text-[11px] text-ink/65">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      Due {formatShortDate(item.dueOn)}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-soft pt-4">
                  <div className="flex items-center gap-2 text-xs text-ink/55">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      {[0, 1].map((i) => (
                        <span
                          key={i}
                          className={`grid h-5 w-5 place-items-center rounded-full ${
                            i < item.daysCorrect ? "bg-lime text-ink" : "border border-dashed border-ink/25 text-ink/30"
                          }`}
                        >
                          {i < item.daysCorrect ? <Check className="h-3 w-3" /> : null}
                        </span>
                      ))}
                    </span>
                    {daysNeeded(item) === 0
                      ? "Get it right again on another day to clear it."
                      : `Correct on ${pluralize(daysNeeded(item), "more day")} to clear it.`}
                    {item.lastMissAt ? <span>· missed {timeAgo(item.lastMissAt)}</span> : null}
                  </div>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}

      {items.length > 0 ? (
        <Surface tone="muted" className="mt-8 p-5 sm:p-6">
          <Label>Study these</Label>
          <p className="mt-2 text-xs leading-5 text-ink/60">
            {auth
              ? "Go to Study, pick the pack and open Extra settings. Choose “Mistakes first” to see these cards before the rest."
              : "Go to Study and pick the pack again. Cards you missed come up in the mix until you get them right."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => navigate("setup")} iconLeft={<Brain className="h-4 w-4" />}>
              Study a pack
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button variant="secondary" onClick={() => navigate("packs")}>
              My packs
            </Button>
          </div>
          {!auth && studyPackRefs.size > 0 ? (
            <p className="mt-3 text-[11px] text-ink/45">
              {pluralize(studyPackRefs.size, "pack")} on this device contain cards from your mistake deck.
            </p>
          ) : null}
        </Surface>
      ) : null}

      <div className="mt-8 flex items-center gap-2 text-xs text-ink/45">
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        Removal is automatic only, there is no manual “clear” button, on purpose.
      </div>

      <Dialog
        open={confirmClearId !== null}
        onClose={() => setConfirmClearId(null)}
        title="Let it go?"
        description="This card leaves the mistake deck only when you answer it correctly on two different days."
        footer={<Button onClick={() => setConfirmClearId(null)}>Got it</Button>}
      />
    </div>
  );
}
