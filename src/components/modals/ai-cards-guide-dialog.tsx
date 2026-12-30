"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { AI_PROMPT } from "@/backend/core/paste";
import { Button, Dialog } from "@/components/ui/primitives";

const STEPS = [
  { title: "Get the prompt", body: "We copy a short prompt made for flashcards." },
  { title: "Ask your AI", body: "Open ChatGPT or Gemini, paste the prompt and attach your notes." },
  { title: "Paste the reply", body: "Copy the AI’s answer back here, check the preview, then save." },
] as const;

/**
 * One-time "make cards with AI" guide. Explains the three steps (copy prompt →
 * ask ChatGPT or Gemini → paste the reply back). Fully dismissible: X, Escape,
 * backdrop and Not now all close it, and the caller marks it seen.
 *
 * The primary action copies the exact AI prompt and hands back whether the
 * copy worked, so the caller can continue to the import screen.
 */
export function AiCardsGuideDialog({
  open,
  onClose,
  onContinue,
}: {
  open: boolean;
  onClose: () => void;
  /** Called after the prompt copy was attempted. `copied` is false when the clipboard was blocked. */
  onContinue: (copied: boolean) => void;
}) {
  const [copying, setCopying] = useState(false);

  const start = async () => {
    if (copying) return;
    setCopying(true);
    let copied = false;
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      copied = true;
    } catch {
      copied = false;
    }
    setCopying(false);
    onContinue(copied);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Make cards with AI"
      description="Turn your notes into a pack in three quick steps."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Not now
          </Button>
          <Button
            onClick={() => void start()}
            loading={copying}
            data-autofocus
            iconLeft={<Sparkles className="h-4 w-4" aria-hidden="true" />}
          >
            Copy prompt
          </Button>
        </>
      }
    >
      <ol className="divide-y divide-border-soft overflow-hidden rounded-2xl border border-border-soft bg-cloud">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex items-start gap-3 px-4 py-3">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-lilac-mist font-display text-base leading-none text-lavender-deep">
              {index + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm text-ink">{step.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-ink/55">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-4 rounded-xl border border-border-soft bg-surface-muted/60 px-3.5 py-2.5">
        <p className="break-words font-mono text-[11px] leading-5 text-ink/65">
          question | answer | alt1; alt2 | source | topic
        </p>
        <p className="mt-0.5 text-[11px] leading-4 text-ink/45">Only question and answer are required.</p>
      </div>

      <p className="mt-3 text-[11px] leading-5 text-ink/45">
        Always check the AI’s cards against your notes before saving.
      </p>
    </Dialog>
  );
}
