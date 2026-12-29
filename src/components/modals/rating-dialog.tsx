"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Send } from "lucide-react";
import { APP_NAME } from "@/lib/brand";
import { submitRating } from "@/lib/rating-queue";
import { useShouldReduceMotion } from "@/lib/motion";
import { Button, Dialog, Notice, toast } from "@/components/ui/primitives";

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/**
 * "How are you enjoying {APP_NAME}?" — shown once after a new user's first
 * completed study run (guests too). Send or Not now marks it done forever.
 */
export function RatingDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  /** Called after Send or Not now so the caller can persist "never again". */
  onDone: (outcome: "sent" | "dismissed") => void;
}) {
  const reduce = useShouldReduceMotion();
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const send = async () => {
    if (rating === null) {
      setError("Pick a number from 1 to 10 first.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await submitRating({ rating, message: comment });
    setPending(false);
    toast({
      title: result.sent ? "Thanks for the rating" : "Rating saved on this device",
      description: result.sent
        ? "It goes straight to the team."
        : "You're offline right now. It will send by itself when you're back online.",
      tone: result.sent ? "success" : "info",
    });
    onDone("sent");
    onClose();
  };

  const dismiss = () => {
    onDone("dismissed");
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={dismiss}
      title={`How are you enjoying ${APP_NAME}?`}
      description="One tap, honestly. It helps decide what gets fixed next."
      footer={
        <>
          <Button variant="ghost" onClick={dismiss} disabled={pending}>
            Not now
          </Button>
          <Button onClick={() => void send()} loading={pending} iconLeft={<Send className="h-4 w-4" />}>
            Send
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label={`Rate ${APP_NAME} from 1 to 10`} className="grid grid-cols-5 gap-2">
        {SCORES.map((score, index) => {
          const selected = rating === score;
          return (
            <motion.button
              key={score}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${score} out of 10`}
              initial={reduce ? false : { opacity: 0, y: 8, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.26, delay: index * 0.025, ease: [0.22, 1, 0.36, 1] }}
              whileTap={reduce ? undefined : { scale: 0.94 }}
              onClick={() => {
                setRating(score);
                setError(null);
              }}
              className={`grid min-h-12 place-items-center rounded-xl border text-base tabular-nums transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender-deep ${
                selected
                  ? "border-ink bg-ink text-cloud"
                  : "border-border-soft bg-cloud text-ink hover:border-lavender-deep hover:bg-lilac-mist/50"
              }`}
            >
              {score}
            </motion.button>
          );
        })}
      </div>
      <p className="mt-2 flex justify-between text-[11px] text-ink/45">
        <span>Not really</span>
        <span>Love it</span>
      </p>

      <div className="mt-4">
        <label htmlFor="rating-comment" className="block text-xs text-ink/65">
          Add a comment <span className="text-ink/40">(optional)</span>
        </label>
        <textarea
          id="rating-comment"
          rows={3}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={2000}
          placeholder="What's working? What's annoying?"
          className="mt-1.5 min-h-24 w-full resize-y rounded-xl border border-border-soft bg-cloud px-4 py-3 text-sm leading-6 text-ink outline-none transition duration-200 placeholder:text-ink/32 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
        />
        {comment.trim().length > 0 && comment.trim().length < 5 ? (
          <p className="mt-1.5 text-[11px] text-ink/50">A comment needs at least 5 characters, or leave it empty.</p>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3 animate-crudd-shake">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
    </Dialog>
  );
}
