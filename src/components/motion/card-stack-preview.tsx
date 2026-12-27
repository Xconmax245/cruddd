"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Layers, Sparkles } from "lucide-react";
import { MOTION_EASE } from "@/lib/motion";

export function CardStackPreview() {
  const [expanded, setExpanded] = useState(false);

  return (
    <button
      type="button"
      onClick={() => setExpanded((prev) => !prev)}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      aria-label="Preview flashcard stack layout"
      className="group relative mx-auto block h-[290px] w-full max-w-[340px] cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-lavender-deep focus-visible:ring-offset-4 focus-visible:ring-offset-cloud"
    >
      {/* Back card */}
      <motion.div
        animate={{
          rotate: expanded ? -7 : -3,
          x: expanded ? -18 : -6,
          y: expanded ? 12 : 16,
        }}
        transition={{ duration: 0.4, ease: MOTION_EASE.spring }}
        className="absolute inset-x-3 top-4 h-[230px] rounded-2xl border border-border-soft bg-lilac-mist p-6"
      >
        <div className="flex items-center justify-between text-xs uppercase tracking-[0.12em] text-ink/60">
          <span>Reverse mode</span>
          <span>Text card</span>
        </div>
      </motion.div>

      {/* Middle card */}
      <motion.div
        animate={{
          rotate: expanded ? 6 : 2.5,
          x: expanded ? 16 : 6,
          y: expanded ? 2 : 8,
        }}
        transition={{ duration: 0.4, ease: MOTION_EASE.spring }}
        className="absolute inset-x-2 top-2 h-[230px] rounded-2xl border border-lavender bg-lavender/45 p-6"
      >
        <div className="flex items-center justify-between text-xs uppercase tracking-[0.12em] text-ink/70">
          <span>Spaced review</span>
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
      </motion.div>

      {/* Top card */}
      <motion.div
        animate={{
          y: expanded ? -10 : 0,
          rotate: expanded ? -1 : 0,
        }}
        transition={{ duration: 0.36, ease: MOTION_EASE.standard }}
        className="relative flex h-[230px] flex-col justify-between rounded-2xl border border-ink/15 bg-cloud p-6 shadow-[0_12px_32px_rgba(25,23,31,0.06)]"
      >
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border-soft bg-surface-muted px-3 py-1 text-[11px] uppercase tracking-[0.1em] text-ink/80">
            <Layers className="h-3 w-3" aria-hidden="true" />
            Active recall
          </span>
          <span className="h-3 w-3 rounded-full bg-lime ring-2 ring-ink/10" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-ink/50">
            Format
          </p>
          <p className="text-lg leading-snug text-ink">
            Type the answer. Strict grading checks exact facts.
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-border-soft pt-3 text-xs text-ink/60">
          <span>Offline-ready</span>
          <span className="text-ink">Tap or hover</span>
        </div>
      </motion.div>
    </button>
  );
}
