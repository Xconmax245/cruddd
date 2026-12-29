"use client";

import { motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { CREATOR_NAME, X_PROFILE_URL } from "@/lib/brand";
import { useShouldReduceMotion } from "@/lib/motion";
import { Button, Dialog } from "@/components/ui/primitives";

/**
 * "Made by Ademola. Enjoying the app? Follow me on X."
 * Shown on a run summary from the 3rd completed run, at least 14 days apart,
 * at most 3 times. Follow opens X_PROFILE_URL in a new tab; nothing is
 * verified or locked behind it. Follow and Don't show again stop it forever.
 */
export function SupportDialog({
  open,
  onClose,
  onFollow,
  onDismissForever,
}: {
  open: boolean;
  onClose: () => void;
  onFollow: () => void;
  onDismissForever: () => void;
}) {
  const reduce = useShouldReduceMotion();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Made by ${CREATOR_NAME}.`}
      description="Enjoying the app? Follow me on X for updates, new features and study tips."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onDismissForever}>
            Don&apos;t show again
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Maybe later
          </Button>
          <Button
            onClick={() => {
              window.open(X_PROFILE_URL, "_blank", "noopener,noreferrer");
              onFollow();
            }}
            iconRight={<ArrowUpRight className="h-4 w-4" />}
          >
            Follow on X
          </Button>
        </>
      }
    >
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="flex items-center gap-3 rounded-2xl border border-lavender/45 bg-lilac-mist/60 px-4 py-3"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px_16px_14px_16px] bg-ink text-base text-lime">
          {CREATOR_NAME[0]}
        </span>
        <div className="min-w-0">
          <p className="text-sm text-ink">{CREATOR_NAME}</p>
          <p className="truncate text-xs text-ink/55">{X_PROFILE_URL.replace(/^https?:\/\//, "")}</p>
        </div>
      </motion.div>
      <p className="mt-3 text-[11px] leading-5 text-ink/45">
        Following is completely optional. The app works the same whether you follow or not.
      </p>
    </Dialog>
  );
}
