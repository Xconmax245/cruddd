"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check, Copy, MessageCircle, Play, Sparkles } from "lucide-react";
import type { PublicPackCard, PublicPackData } from "@/backend/core/public-pack";
import { APP_NAME } from "@/lib/brand";
import { MOTION_EASE, useShouldReduceMotion } from "@/lib/motion";
import { CruddApp } from "@/app/page";
import { NumberPopIn } from "@/components/motion/number-pop-in";
import { Button, DisplayHeading, Label, Notice, Pill, Surface } from "@/components/ui/primitives";

/**
 * Public pack landing at /p/{libraryPackId}. No sign-up: "Study this pack"
 * opens the existing guest study flow with the server-approved snapshot.
 * Guests study on-device; nothing is synced, ranked or saved to the server.
 */
export function PublicPackView({ pack, shareUrl }: { pack: PublicPackData; shareUrl: string }) {
  const [started, setStarted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [url, setUrl] = useState(shareUrl);

  useEffect(() => {
    // Prefer the address actually in the browser's bar (custom domains etc).
    if (typeof window !== "undefined") {
      const id = window.setTimeout(() => {
        if (window.location.pathname.startsWith("/p/")) setUrl(window.location.href.split(/[?#]/)[0]);
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, []);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (started) {
    return <CruddApp key={pack.libraryPackId} initialPublicPack={pack} />;
  }

  const whatsappText = `${pack.title} — ${pack.cardCount} ${pack.cardCount === 1 ? "card" : "cards"} on ${APP_NAME}. Study it free, no sign-up: ${url}`;
  const previewCards = pack.cards.slice(0, 4);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <main className="relative min-h-dvh overflow-hidden bg-cloud">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lilac-mist/80"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-10 top-40 h-3.5 w-3.5 rounded-full bg-lime"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-10 h-44 w-44 rounded-[56px] bg-lavender/20"
      />

      <div className="screen-intro relative">
        <div className="mx-auto max-w-2xl px-4 pb-[max(4rem,var(--safe-bottom))] pt-[max(1.5rem,var(--safe-top))] sm:px-6 sm:pt-[max(2.5rem,var(--safe-top))]">
          <header className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 place-items-center rounded-[12px_15px_12px_15px] bg-ink text-base font-medium text-lime"
              >
                c
              </span>
              <span className="text-xl tracking-[-0.06em] text-ink">{APP_NAME.toLowerCase()}</span>
            </span>
            <Link
              href="/"
              className="link-underline-anim inline-flex min-h-11 items-center text-xs text-ink/55 transition-colors hover:text-ink"
            >
              Open app
            </Link>
          </header>

          <section className="mt-9">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="lime" icon={<Sparkles className="h-3 w-3" />}>
                Free study pack · No sign-up
              </Pill>
              {pack.course ? <Pill tone="lilac">{pack.course}</Pill> : null}
            </div>

            <DisplayHeading size="lg" className="mt-4 max-w-[720px] text-balance">
              {pack.title}
            </DisplayHeading>

            <div className="mt-5 flex items-center gap-3">
              <p className="font-display text-5xl leading-none tracking-[-0.03em] text-ink">
                <NumberPopIn value={pack.cardCount} />
              </p>
              <div>
                <Label>{pack.cardCount === 1 ? "card" : "cards"}</Label>
                <p className="mt-1 text-xs text-ink/50">Published for public study</p>
              </div>
            </div>

            {pack.description ? (
              <p className="mt-4 max-w-lg text-sm leading-6 text-ink/70">{pack.description}</p>
            ) : null}

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <Button
                size="lg"
                onClick={() => setStarted(true)}
                disabled={pack.cardCount === 0}
                iconLeft={<Play className="h-4 w-4" />}
                iconRight={<ArrowRight className="h-4 w-4" />}
              >
                Study this pack
              </Button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 shrink-0 select-none items-center justify-center gap-2 rounded-[14px] border border-success/35 bg-success/8 px-4 text-[15px] font-medium text-ink transition-colors duration-200 hover:border-success/60 hover:bg-success/12 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender-deep motion-reduce:active:scale-100"
              >
                <MessageCircle className="h-4 w-4 text-success" aria-hidden="true" />
                Share on WhatsApp
              </a>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => void copyLink()}
                iconLeft={
                  copied ? (
                    <Check className="h-4 w-4 text-success" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
                  )
                }
              >
                {copied ? "Link copied" : "Copy link"}
              </Button>
            </div>
            <p aria-live="polite" className="sr-only">
              {copied ? "Link copied to clipboard." : copyFailed ? "Could not copy automatically. Select the link shown below." : ""}
            </p>
            {copyFailed ? (
              <div className="mt-3">
                <label htmlFor="public-pack-link" className="text-xs text-ink/60">
                  Copy this link
                </label>
                <input
                  id="public-pack-link"
                  readOnly
                  value={url}
                  onFocus={(event) => event.currentTarget.select()}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-border-soft bg-cloud px-3 text-xs text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
                />
              </div>
            ) : null}

            <Notice tone="info" className="mt-4">
              Guests study on this device. Sign in only if you want to save progress across devices or join the leaderboard.
            </Notice>
          </section>

          {previewCards.length > 0 ? (
            <section className="mt-11" aria-label="Cards in this pack">
              <Label>What&apos;s inside</Label>
              <PackPreviewStack cards={pack.cards} total={pack.cardCount} />

              <ul className="intro-list mt-5 grid gap-2.5 sm:grid-cols-2">
                {previewCards.map((card, index) => (
                  <Surface as="li" key={card.id} className="flex items-start gap-3 px-4 py-3">
                    <span className="mt-0.5 font-display text-xl leading-none tabular-nums text-ink/30">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm leading-6 text-ink">{card.question}</p>
                      {card.topic || card.type === "picture" ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {card.type === "picture" ? (
                            <Pill tone="lilac" className="text-[10px]">
                              Picture card
                            </Pill>
                          ) : null}
                          {card.topic ? (
                            <Pill tone="outline" className="text-[10px]">
                              {card.topic}
                            </Pill>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </Surface>
                ))}
              </ul>
              {pack.cardCount > previewCards.length ? (
                <p className="mt-3 text-xs text-ink/45">
                  + {pack.cardCount - previewCards.length} more{" "}
                  {pack.cardCount - previewCards.length === 1 ? "card" : "cards"} waiting inside.
                </p>
              ) : null}
            </section>
          ) : null}

          <Surface tone="muted" className="mt-11 p-5">
            <Label>Sharing note</Label>
            <p className="mt-2 text-xs leading-5 text-ink/55">
              Only published department library packs have public links. Private packs stay private, and only share material you are
              allowed to pass on.
            </p>
          </Surface>
        </div>
      </div>
    </main>
  );
}

/**
 * The project's card-stack motif (UI_AND_MOTION_DIRECTIVE §4.6), built from
 * the pack's real preview cards. Hover/focus fans the deck; tap toggles it on
 * touch. Settles immediately under reduced motion.
 */
function PackPreviewStack({ cards, total }: { cards: PublicPackCard[]; total: number }) {
  const [peek, setPeek] = useState(false);
  const reduce = useShouldReduceMotion();
  const front = cards[0];
  if (!front) return null;

  const backCards = cards.slice(1, 3);
  const animated = peek && !reduce;
  const spring = reduce ? { duration: 0 } : { duration: 0.4, ease: MOTION_EASE.spring };
  const settle = reduce ? { duration: 0 } : { duration: 0.36, ease: MOTION_EASE.standard };

  return (
    <button
      type="button"
      onClick={() => {
        playUiSound(peek ? "overlay.collapse" : "overlay.expand");
        setPeek((prev) => !prev);
      }}
      onMouseEnter={() => setPeek(true)}
      onMouseLeave={() => setPeek(false)}
      onFocus={() => setPeek(true)}
      onBlur={() => setPeek(false)}
      aria-expanded={peek}
      aria-label={`Fan out the preview deck for ${total} ${total === 1 ? "card" : "cards"}`}
      className="relative mt-4 block h-[270px] w-full max-w-[360px] cursor-pointer rounded-[22px] text-left outline-none focus-visible:ring-2 focus-visible:ring-lavender-deep focus-visible:ring-offset-4 focus-visible:ring-offset-cloud"
    >
      {backCards
        .slice()
        .reverse()
        .map((card, reverseIndex) => {
          const realIndex = backCards.length - 1 - reverseIndex;
          const isMiddle = realIndex === 1;
          return (
            <motion.div
              key={card.id}
              aria-hidden="true"
              animate={{
                rotate: isMiddle ? (animated ? 6 : 2.5) : animated ? -7 : -3,
                x: isMiddle ? (animated ? 16 : 6) : animated ? -18 : -6,
                y: isMiddle ? (animated ? 2 : 8) : animated ? 12 : 16,
              }}
              transition={spring}
              className={`absolute inset-x-4 top-3 h-[212px] rounded-[22px] border ${
                isMiddle ? "border-lavender bg-lavender/45" : "border-border-soft bg-lilac-mist"
              }`}
            />
          );
        })}

      <motion.div
        animate={{ y: animated ? -10 : 0, rotate: animated ? -1 : 0 }}
        transition={settle}
        className="relative flex h-[226px] flex-col justify-between rounded-[22px] border border-ink/15 bg-cloud p-5 shadow-[0_18px_40px_-22px_rgba(25,23,31,0.35)]"
      >
        <div className="flex items-center justify-between gap-3">
          <Label>Card 1 of {total}</Label>
          <span className="h-2.5 w-2.5 rounded-full bg-lime ring-2 ring-ink/10" aria-hidden="true" />
        </div>
        <p className="line-clamp-4 font-display text-2xl leading-[1.08] tracking-[-0.01em] text-ink">{front.question}</p>
        <div className="flex items-center justify-between gap-3 border-t border-border-soft pt-3 text-[11px] text-ink/55">
          <span className="truncate">{front.topic || "Recall card"}</span>
          <span className="shrink-0">{peek ? "Nice stack." : "Tap or hover to fan out"}</span>
        </div>
      </motion.div>
    </button>
  );
}
