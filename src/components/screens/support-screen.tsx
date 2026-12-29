"use client";

import { motion } from "motion/react";
import { ArrowUpRight, Heart, Sparkles } from "lucide-react";
import { CREATOR_NAME, X_PROFILE_URL } from "@/lib/brand";
import { useApp } from "@/lib/app-context";
import { useShouldReduceMotion } from "@/lib/motion";
import { BackLink, Button, Label, Surface } from "@/components/ui/primitives";

/**
 * Permanent "Support the creator" destination reachable from the More
 * sections (mobile More sheet, desktop sidebar, Settings). Nothing is gated
 * behind following and no follow is ever claimed to be verified.
 */
export function SupportScreen() {
  const { navigate, goBack } = useApp();
  const reduce = useShouldReduceMotion();

  const follow = () => {
    window.open(X_PROFILE_URL, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="mx-auto max-w-2xl">
      <BackLink onClick={goBack}>Back</BackLink>
      <Label>Support the creator</Label>
      <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.04em] text-ink sm:text-6xl">
        Made by {CREATOR_NAME}.
      </h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        This app is built and maintained by one person for the department. If it is making your revision easier, a follow on X
        is a free way to say so and keep up with new features.
      </p>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="mt-8"
      >
        <Surface className="relative overflow-hidden p-6 sm:p-8">
          <span
            className="pointer-events-none absolute -right-9 -top-9 h-32 w-32 rounded-full bg-lilac-mist"
            aria-hidden="true"
          />
          <div className="relative flex flex-wrap items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px_22px_18px_22px] bg-ink text-xl text-lime">
              {CREATOR_NAME[0]}
            </span>
            <div className="min-w-0">
              <p className="text-base text-ink">{CREATOR_NAME}</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-ink/55">
                <Heart className="h-3.5 w-3.5 text-error" aria-hidden="true" />
                Builder of the app
              </p>
            </div>
          </div>

          <p className="relative mt-5 text-sm leading-6 text-ink/70">
            Enjoying the app? Follow me on X. It opens in a new tab; the app stays exactly the same whether you follow or not.
          </p>

          <div className="relative mt-5 flex flex-wrap items-center gap-2.5">
            <Button onClick={follow} iconRight={<ArrowUpRight className="h-4 w-4" />}>
              Follow on X
            </Button>
            <Button variant="secondary" onClick={() => navigate("home")}>
              Back to studying
            </Button>
          </div>
          <p className="relative mt-3 truncate text-[11px] text-ink/40">{X_PROFILE_URL.replace(/^https?:\/\//, "")}</p>
        </Surface>
      </motion.div>

      <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-lavender/45 bg-lilac-mist/50 px-4 py-3 text-xs leading-5 text-ink/65">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-lavender-deep" aria-hidden="true" />
        <p>
          No account, payment or follow is required for any feature. Libraries, challenges, progress and offline study all stay
          free.
        </p>
      </div>
    </div>
  );
}
