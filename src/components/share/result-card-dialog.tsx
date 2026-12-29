"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, Download, Link2, MessageCircle, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { lagosDateOf } from "@/backend/core/dates";
import { computeStreak } from "@/backend/core/progress";
import { MOTION_EASE } from "@/lib/motion";
import { renderResultCard, type ResultCardPayload } from "@/lib/result-card";
import { Button, Dialog, Notice, toast } from "@/components/ui/primitives";

function saveBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "crudd-result.png";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function ResultCardDialog({
  open,
  onClose,
  payload,
}: {
  open: boolean;
  onClose: () => void;
  payload: ResultCardPayload | null;
}) {
  const { auth, attempts } = useApp();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<"share" | null>(null);
  const [copied, setCopied] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !payload) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      setStatus(null);
      setCopied(false);
      setBlob(null);
      setPreviewUrl(null);
    });
    void (async () => {
      let resolvedStreak = computeStreak(
        attempts.map((a) => ({ typed: a.typed, answered_at: a.answeredAt })),
        lagosDateOf(Date.now()),
      ).current;
      if (auth) {
        try {
          const res = await api<{ current: number }>("/api/progress/streak");
          if (typeof res.current === "number") resolvedStreak = res.current;
        } catch {
          // Offline: fall back to this device's attempts.
        }
      }
      try {
        const rendered = await renderResultCard({ ...payload, streak: resolvedStreak });
        if (cancelled) return;
        const url = URL.createObjectURL(rendered);
        setStreak(resolvedStreak);
        setBlob(rendered);
        setPreviewUrl(url);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setLoading(false);
        setError("The result card couldn't be created in this browser. Try downloading it again or sharing the link below.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, payload, auth, attempts, retryKey]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  if (!payload) return null;

  const pct = payload.total > 0 ? Math.round((payload.score / payload.total) * 100) : Math.round(payload.accuracy * 100);
  const shareText = `I scored ${payload.score}/${payload.total} (${pct}%) with a ${streak}-day streak on CRUDD. Can you beat me? ${payload.link}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(payload.link);
      setCopied(true);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Couldn't copy the link", description: payload.link, tone: "info" });
    }
  };

  const download = () => {
    if (!blob) return;
    saveBlob(blob);
    setStatus("Image saved. Look for crudd-result.png in your downloads.");
    toast({ title: "Image saved", description: "crudd-result.png is in your downloads.", tone: "success" });
  };

  const share = async () => {
    if (!blob) return;
    setBusy("share");
    const file = typeof File !== "undefined" ? new File([blob], "crudd-result.png", { type: "image/png" }) : null;
    const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { canShare?: (data: ShareData) => boolean }) : null;
    if (file && nav && typeof nav.share === "function" && typeof nav.canShare === "function" && nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: "My CRUDD result", text: shareText });
        setBusy(null);
        setStatus("Shared from your share sheet.");
        toast({ title: "Result card shared", tone: "success" });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setBusy(null);
          return;
        }
        // Fall through to the WhatsApp + download fallback.
      }
    }
    // Fallback: prefill WhatsApp with the caption/link, and save the picture
    // for the student to attach (WhatsApp links cannot carry image bytes).
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
    saveBlob(blob);
    setBusy(null);
    setStatus("Image saved to downloads. Attach it in WhatsApp — the caption and link are already filled in.");
    toast({ title: "Image saved for WhatsApp", description: "Attach crudd-result.png in the chat.", tone: "info" });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={loading ? "Making your card…" : error ? "Couldn't make the card" : "Result card ready."}
      description={
        loading
          ? "Drawing your score, streak and link into a shareable image."
          : error
            ? undefined
            : "Screenshot it, share the image to WhatsApp, or save it for later."
      }
      footer={
        error ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="secondary" onClick={() => setRetryKey((k) => k + 1)} iconLeft={<RefreshCw className="h-4 w-4" />}>
              Try again
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="secondary"
              disabled={!blob}
              onClick={download}
              iconLeft={<Download className="h-4 w-4" />}
            >
              Download
            </Button>
            <Button
              disabled={!blob}
              loading={busy === "share"}
              onClick={() => void share()}
              iconLeft={<MessageCircle className="h-4 w-4" />}
            >
              Share to WhatsApp
            </Button>
          </>
        )
      }
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : loading ? (
        <div
          className="mx-auto aspect-[4/5] w-full max-w-[280px] rounded-[22px] border border-border-soft bg-surface-muted/70"
          aria-busy="true"
          aria-label="Making result card"
        >
          <div className="skeleton h-full w-full rounded-[22px]" />
        </div>
      ) : (
        <>
          <div className="relative mx-auto w-full max-w-[280px] py-1">
            <div
              className="absolute inset-x-5 top-3 h-[96%] rotate-[3deg] rounded-[22px] border border-border-soft bg-lilac-mist/80"
              aria-hidden="true"
            />
            <div
              className="absolute inset-x-5 top-1.5 h-[96%] -rotate-[2deg] rounded-[22px] border border-border-soft bg-cloud"
              aria-hidden="true"
            />
            {previewUrl ? (
              <motion.img
                key={previewUrl}
                src={previewUrl}
                alt={`Result card: ${payload.score} of ${payload.total}, ${streak}-day streak`}
                initial={{ opacity: 0, rotate: 2.5, scale: 0.94, y: 14 }}
                animate={{ opacity: 1, rotate: 0, scale: 1, y: 0 }}
                transition={{ duration: 0.46, ease: MOTION_EASE.spring }}
                className="relative block w-full rounded-[22px] border border-border-soft shadow-[0_26px_56px_-28px_rgba(25,23,31,0.5)]"
              />
            ) : null}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-border-soft bg-surface-muted/60 px-3 py-2">
            <span className="inline-flex min-w-0 items-center gap-2 text-[11px] text-ink/55">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-lavender-deep" aria-hidden="true" />
              <span className="truncate">{payload.link.replace(/^https?:\/\//, "")}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                playUiSound("interaction.tap");
                void copyLink();
              }}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border-soft bg-cloud px-3 text-[11px] text-ink/75 transition hover:border-lavender-deep hover:text-ink"
            >
              {copied ? <Check className="h-3 w-3 text-success" aria-hidden="true" /> : null}
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>

          {status ? (
            <p role="status" className="mt-3 text-center text-[11px] leading-5 text-ink/55">
              {status}
            </p>
          ) : null}
        </>
      )}
    </Dialog>
  );
}
