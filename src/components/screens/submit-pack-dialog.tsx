"use client";

import { useMemo, useState } from "react";
import { Send } from "lucide-react";
import { LIMITS } from "@/backend/core/types";
import { useApp } from "@/lib/app-context";
import type { LocalPack } from "@/lib/guest-store";
import { createPackToServer, submitPackToLibrary } from "@/lib/remote-packs";
import { pluralize } from "@/lib/format";
import { Button, Dialog, Field, Notice, toast } from "@/components/ui/primitives";

export interface SubmitPackDialogProps {
  open: boolean;
  /** Preselected pack (e.g. opened from a pack card). When omitted, a selector is shown. */
  pack?: LocalPack | null;
  onClose: () => void;
  onSubmitted?: (packId: string) => void;
}

export function SubmitPackDialog({
  open,
  pack: initialPack = null,
  onClose,
  onSubmitted,
}: SubmitPackDialogProps) {
  if (!open) return null;

  return (
    <SubmitPackDialogInner
      key={initialPack?.id ?? "picker"}
      pack={initialPack}
      onClose={onClose}
      onSubmitted={onSubmitted}
    />
  );
}

function SubmitPackDialogInner({
  pack: initialPack = null,
  onClose,
  onSubmitted,
}: Omit<SubmitPackDialogProps, "open">) {
  const { auth, online, packs, navigate, bumpData } = useApp();
  const sortedPacks = useMemo(
    () => packs.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [packs],
  );
  const defaultPackId =
    initialPack?.id ??
    (sortedPacks.find((p) => p.cards.some((c) => c.type === "text")) ?? sortedPacks[0] ?? null)?.id ??
    "";
  const [selectedPackId, setSelectedPackId] = useState<string>(defaultPackId);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Guests cannot share to the department library — explain why and prompt sign-in.
  if (!auth) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="Submit to library"
        description="Sharing packs with the department library requires a signed-in account."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Not now
            </Button>
            <Button
              onClick={() => {
                onClose();
                navigate("auth", { authMode: "signup" });
              }}
            >
              Sign in or create account
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink/65">
          Guest packs stay private on this device. When you create an account, you can import your
          guest packs and submit them for a reviewer to publish in the library.
        </p>
      </Dialog>
    );
  }

  const activePack =
    initialPack ?? sortedPacks.find((p) => p.id === selectedPackId) ?? null;
  const textCardCount = activePack
    ? activePack.cards.filter((c) => c.type === "text").length
    : 0;
  const pictureCardCount = activePack
    ? activePack.cards.filter((c) => c.type === "picture").length
    : 0;
  const hasTextCards = textCardCount > 0;
  const canSubmit = Boolean(activePack && hasTextCards && online && !pending);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activePack) {
      setError("Choose a pack to submit.");
      return;
    }
    if (!online) {
      setError("You appear to be offline. Connect to the internet to submit a pack.");
      return;
    }
    if (!hasTextCards) {
      setError("Add at least one text card before submitting to the library.");
      return;
    }

    setPending(true);
    setError(null);

    let result = await submitPackToLibrary(activePack.id, note.trim());

    // If the pack exists locally but has not been pushed to the server yet, push it once and retry.
    if (!result.ok && result.message === "Pack not found.") {
      const pushed = await createPackToServer(activePack, []);
      if (pushed.ok) {
        result = await submitPackToLibrary(activePack.id, note.trim());
      } else {
        result = pushed;
      }
    }

    setPending(false);

    if (!result.ok) {
      setError(result.message ?? "Could not submit this pack. Please try again.");
      return;
    }

    bumpData();
    toast({
      title: "Submitted to library",
      description: `"${activePack.title}" is waiting for a reviewer to check every card.`,
      tone: "success",
    });
    onSubmitted?.(activePack.id);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Submit to library"
      description={
        activePack
          ? `Submit a frozen snapshot of "${activePack.title}" for department review.`
          : "Choose one of your packs to submit for department review."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          {sortedPacks.length === 0 ? (
            <Button
              onClick={() => {
                onClose();
                navigate("create");
              }}
            >
              Create a pack
            </Button>
          ) : (
            <Button
              type="submit"
              form="submit-pack-form"
              loading={pending}
              disabled={!canSubmit}
              iconLeft={<Send className="h-4 w-4" aria-hidden="true" />}
            >
              Submit for review
            </Button>
          )}
        </>
      }
    >
      {sortedPacks.length === 0 ? (
        <Notice tone="info">
          You do not have any packs yet. Create a pack with at least one text card first, then
          submit it here.
        </Notice>
      ) : (
        <form id="submit-pack-form" onSubmit={handleSubmit} className="grid gap-4">
          {!online ? (
            <Notice tone="warning">
              You appear to be offline. Submitting to the library requires a connection.
            </Notice>
          ) : null}

          {!initialPack ? (
            <label className="block">
              <span className="mb-2 block text-xs text-ink/75">Pack to submit</span>
              <select
                value={selectedPackId}
                onChange={(e) => {
                  setSelectedPackId(e.target.value);
                  setError(null);
                }}
                className="min-h-12 w-full rounded-xl border border-border-soft bg-cloud px-3.5 text-sm text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
              >
                {sortedPacks.map((p) => {
                  const tc = p.cards.filter((c) => c.type === "text").length;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.title} ({pluralize(tc, "text card")})
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}

          {activePack && !hasTextCards ? (
            <Notice tone="warning">
              This pack has no text cards yet. Add at least one text card before submitting.
            </Notice>
          ) : null}

          {activePack && hasTextCards && pictureCardCount > 0 ? (
            <p className="text-xs leading-5 text-ink/60">
              {pluralize(textCardCount, "text card")} and {pluralize(pictureCardCount, "picture card")}{" "}
              will be reviewed.
            </p>
          ) : null}

          <Field
            label="Note to reviewer (optional)"
            value={note}
            onChange={setNote}
            maxLength={LIMITS.userNote}
            multiline
            rows={3}
            showCount
            placeholder="e.g. Covers lectures 1–4 from Renal Physiology. Sources included."
          />

          <p className="rounded-xl bg-surface-muted px-4 py-3 text-xs leading-5 text-ink/60">
            Submitting saves a frozen snapshot. A reviewer checks every card before it goes live.
            Later edits need a new submission — any already-approved version stays live until then.
          </p>

          {error ? <Notice tone="error">{error}</Notice> : null}
        </form>
      )}
    </Dialog>
  );
}
