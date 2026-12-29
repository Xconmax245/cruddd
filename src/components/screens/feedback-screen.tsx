"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, MessageSquareHeart, Send } from "lucide-react";
import { api, ApiClientError, type FeedbackRow } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import { BackLink, Button, EmptyState, Field, Label, Notice, Pill, Surface } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";

export function FeedbackScreen() {
  const { auth, navigate } = useApp();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  const mine = useRemote<{ feedback: FeedbackRow[] }>(() => api("/api/feedback"), [auth?.user.id], Boolean(auth));

  if (!auth) {
    return (
      <div className="mx-auto max-w-2xl">
        <BackLink onClick={() => navigate("settings")}>Back to settings</BackLink>
        <Label>Feedback</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Tell us what to fix.</h1>
        <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
          Feedback is attached to your account so the team can follow up. Sign in to send a message; guest packs keep working
          on this device in the meantime.
        </p>
        <div className="mt-8">
          <EmptyState
            icon={<MessageSquareHeart className="h-6 w-6" aria-hidden="true" />}
            title="Feedback needs a login."
            body="Sign in or create an account, then send a note straight to the department admins."
            action="Sign in or create account"
            onAction={() => navigate("auth", { authMode: "login" })}
          />
        </div>
      </div>
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (message.trim().length < 5) {
      setError("A few more words, please (at least 5 characters).");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api("/api/feedback", { method: "POST", body: { message: message.trim() } });
      setPending(false);
      setSent(true);
      setMessage("");
      mine.reload();
    } catch (err) {
      setPending(false);
      setError(err instanceof ApiClientError ? err.message : "Could not send your feedback. Please try again.");
    }
  };

  const statusTone = (status: FeedbackRow["status"]) =>
    status === "closed" ? ("neutral" as const) : status === "read" ? ("lilac" as const) : ("warning" as const);

  return (
    <div className="mx-auto max-w-2xl">
      <BackLink onClick={() => navigate("settings")}>Back to settings</BackLink>
      <Label>{auth.profile.name}</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Send feedback.</h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        Bug, confusing screen, wrong card in the library, or a feature you wish existed, one short message is plenty.
      </p>

      <Surface className="mt-8 p-6 sm:p-7">
        {sent ? (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.36, ease: MOTION_EASE.standard }}
            className="flex flex-col items-center py-6 text-center"
          >
            <motion.span
              initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ duration: 0.5, ease: MOTION_EASE.spring, delay: 0.08 }}
              className="grid h-14 w-14 place-items-center rounded-[18px_22px_18px_22px] bg-lime text-ink"
            >
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </motion.span>
            <h2 className="mt-4 font-display text-3xl text-ink">Got it. Thank you.</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink/60">
              Your note is with the admins. You can send another one below whenever you spot something else.
            </p>
            <Button className="mt-5" variant="secondary" onClick={() => setSent(false)}>
              Send another
            </Button>
          </motion.div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <Field
              label="Your message"
              required
              multiline
              rows={5}
              value={message}
              onChange={(v) => {
                setMessage(v);
                if (error) setError(null);
              }}
              maxLength={2000}
              showCount
              placeholder="e.g. The timer on the study screen feels too fast for picture cards…"
              error={error}
              helper={!error ? "5 to 2000 characters. Please don't include patient details." : undefined}
            />
            <div className="flex justify-end">
              <Button type="submit" loading={pending}>
                <Send className="h-4 w-4" aria-hidden="true" />
                Send feedback
              </Button>
            </div>
          </form>
        )}
      </Surface>

      <div className="mt-10">
        <Label>Your earlier messages</Label>
        {mine.loading ? (
          <p className="mt-3 text-sm text-ink/50">Loading…</p>
        ) : mine.error ? (
          <Notice tone="error" className="mt-3" action={<Button size="sm" variant="secondary" onClick={mine.reload}>Try again</Button>}>
            {mine.error}
          </Notice>
        ) : (mine.data?.feedback.length ?? 0) === 0 ? (
          <p className="mt-3 text-sm text-ink/50">Nothing sent yet.</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {mine.data?.feedback.map((item, index) => (
              <motion.li
                key={item.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(index * 0.04, 0.2), duration: 0.3, ease: MOTION_EASE.standard }}
                className="rounded-2xl border border-border-soft bg-cloud p-4 transition-colors hover:border-lavender/70"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-[11px] text-ink/45">
                    {timeAgo(item.created_at)}
                    {typeof item.rating === "number" ? (
                      <span className="rounded-full bg-lilac-mist px-2 py-0.5 text-[10px] text-ink/70">
                        Rated {item.rating}/10
                      </span>
                    ) : null}
                  </span>
                  <Pill tone={statusTone(item.status)}>{item.status}</Pill>
                </div>
                {item.message ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink/80">{item.message}</p>
                ) : null}
              </motion.li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
