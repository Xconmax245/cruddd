"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Image as ImageIcon,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  findDuplicateGroups,
  joinAlternatives,
  splitAlternatives,
  validateCardFields,
} from "@/backend/core/paste";
import { LIMITS } from "@/backend/core/types";
import { useApp } from "@/lib/app-context";
import { makeId, type LocalCard, type LocalPack } from "@/lib/guest-store";
import { BackLink, Button, Dialog, Field, Label, Notice, toast } from "@/components/ui/primitives";
import { SubmitPackDialog } from "@/components/screens/submit-pack-dialog";
import { pluralize } from "@/lib/format";
import { NumberPulse } from "@/components/motion/number-pop-in";
import { prefersReducedMotionNow, type InputGhost } from "@/components/motion/input-dissolve";
import { MOTION_EASE } from "@/lib/motion";
import { createPackToServer } from "@/lib/remote-packs";

interface DraftCard {
  id: string;
  type: "text" | "picture";
  question: string;
  answer: string;
  alternativesRaw: string;
  source: string;
  topic: string;
  reversible: boolean;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  masks?: LocalCard["masks"];
}

function toDraft(card: LocalCard): DraftCard {
  return {
    id: card.id,
    type: card.type,
    question: card.question,
    answer: card.answer,
    alternativesRaw: joinAlternatives(card.alternatives),
    source: card.source,
    topic: card.topic,
    reversible: card.reversible,
    imageDataUrl: card.imageDataUrl,
    imageWidth: card.imageWidth,
    imageHeight: card.imageHeight,
    masks: card.masks,
  };
}

function fromDraft(draft: DraftCard): LocalCard {
  return {
    id: draft.id,
    type: draft.type,
    question: draft.question.trim(),
    answer: draft.answer.trim(),
    alternatives: splitAlternatives(draft.alternativesRaw),
    source: draft.source.trim(),
    topic: draft.topic.trim(),
    reversible: draft.type === "text" ? draft.reversible : false,
    updatedAt: new Date().toISOString(),
    ...(draft.type === "picture"
      ? {
          imageDataUrl: draft.imageDataUrl,
          imageWidth: draft.imageWidth,
          imageHeight: draft.imageHeight,
          masks: draft.masks ?? [],
        }
      : {}),
  };
}

export function CreatePackScreen() {
  const { params, packs, savePack, navigate, auth, bumpData } = useApp();
  const existing = params.editPackId ? packs.find((p) => p.id === params.editPackId) ?? null : null;
  const isEdit = Boolean(existing);

  const initial = existing;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [course, setCourse] = useState(initial?.course ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [cards, setCards] = useState<DraftCard[]>(() => (initial ? initial.cards.map(toDraft) : []));
  const [initialSnapshot] = useState(() =>
    JSON.stringify({
      title: initial?.title ?? "",
      course: initial?.course ?? "",
      description: initial?.description ?? "",
      cards: initial ? initial.cards.map(toDraft) : [],
    }),
  );

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [alternativesRaw, setAlternativesRaw] = useState("");
  const [source, setSource] = useState("");
  const [topic, setTopic] = useState("");
  const [reversible, setReversible] = useState(false);
  const [cardErrors, setCardErrors] = useState<string[]>([]);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState<DraftCard | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldGhosts, setFieldGhosts] = useState<Record<string, InputGhost | undefined>>({});
  const ghostKeyRef = useRef(0);
  const savedRef = useRef(false);

  const snapshot = JSON.stringify({ title, course, description, cards });
  const dirty = snapshot !== initialSnapshot;

  const duplicateIndices = useMemo(() => {
    const groups = findDuplicateGroups(
      cards.map((c) => ({ question: c.question, type: c.type })),
    );
    const set = new Set<number>();
    groups.forEach((group) => {
      // Picture cards are exempt from "duplicate question" warnings if both are picture cards? Keep the warning, same prompt repeats.
      group.forEach((idx) => set.add(idx));
    });
    return set;
  }, [cards]);

  const captureFieldGhosts = (entries: Record<string, string>) => {
    if (prefersReducedMotionNow()) return;
    const next: Record<string, InputGhost> = {};
    for (const [field, text] of Object.entries(entries)) {
      if (text.trim()) {
        ghostKeyRef.current += 1;
        next[field] = { key: ghostKeyRef.current, text };
      }
    }
    if (Object.keys(next).length > 0) setFieldGhosts(next);
  };

  const clearFieldGhost = (field: string) => {
    setFieldGhosts((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const resetCardForm = () => {
    captureFieldGhosts({ question, answer, alternativesRaw, source, topic });
    setQuestion("");
    setAnswer("");
    setAlternativesRaw("");
    setSource("");
    setTopic("");
    setReversible(false);
    setEditingCardId(null);
    setCardErrors([]);
  };

  const handleSubmitCard = () => {
    const fields = {
      question: question.trim(),
      answer: answer.trim(),
      alternatives: splitAlternatives(alternativesRaw),
      source: source.trim(),
      topic: topic.trim(),
    };
    const errors = validateCardFields(fields);
    if (errors.length > 0) {
      setCardErrors(errors);
      return;
    }
    if (!editingCardId && cards.length >= LIMITS.cardsPerPack) {
      setCardErrors([`A pack can hold at most ${LIMITS.cardsPerPack} cards.`]);
      return;
    }
    setCardErrors([]);
    if (editingCardId) {
      setCards((prev) =>
        prev.map((c) =>
          c.id === editingCardId
            ? { ...c, ...fields, alternativesRaw: joinAlternatives(fields.alternatives), reversible }
            : c,
        ),
      );
      toast({ title: "Card updated", tone: "success" });
    } else {
      setCards((prev) => [
        ...prev,
        {
          id: makeId("card"),
          type: "text",
          question: fields.question,
          answer: fields.answer,
          alternativesRaw: joinAlternatives(fields.alternatives),
          source: fields.source,
          topic: fields.topic,
          reversible,
        },
      ]);
    }
    resetCardForm();
  };

  const startEditCard = (card: DraftCard) => {
    setEditingCardId(card.id);
    setQuestion(card.question);
    setAnswer(card.answer);
    setAlternativesRaw(card.alternativesRaw);
    setSource(card.source);
    setTopic(card.topic);
    setReversible(card.reversible);
    setCardErrors([]);
    document.getElementById("card-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const requestCancel = () => {
    if (dirty && !savedRef.current) setConfirmDiscard(true);
    else navigate("packs");
  };

  const handleSave = async () => {
    if (!title.trim()) {
      setTitleError("Give the pack a title so you can find it later.");
      return;
    }
    setTitleError(null);
    setSaving(true);
    setSaveError(null);

    const now = new Date().toISOString();
    const finalCards: LocalCard[] = cards.map((d) => ({ ...fromDraft(d), updatedAt: now }));
    const pack: LocalPack = {
      id: existing?.id ?? makeId("pack"),
      title: title.trim(),
      course: course.trim(),
      description: description.trim(),
      cards: finalCards,
      updatedAt: now,
    };

    if (auth) {
      // Signed in: create/update on the server first so the pack survives a
      // reinstall. On failure we keep the local copy and say so honestly.
      const result = await createPackToServer(pack, existing?.cards ?? []);
      if (!result.ok) {
        setSaving(false);
        setSaveError(result.message ?? "Could not save to the server.");
        return;
      }
    }

    savePack(pack);
    savedRef.current = true;
    setSaving(false);
    bumpData();
    toast({
      title: isEdit ? "Pack saved" : "Pack created",
      description: `${pluralize(pack.cards.length, "card")} in "${pack.title}".`,
      tone: "success",
    });
    navigate("packs");
  };

  const pictureCount = cards.filter((c) => c.type === "picture").length;

  return (
    <div className="max-w-3xl">
      <BackLink onClick={requestCancel}>{isEdit ? "Back to packs" : "Back to packs"}</BackLink>

      <Label>{isEdit ? "Edit pack" : "Create a pack"}</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">
        {isEdit ? existing?.title : "Make it yours."}
      </h1>
      <p className="mt-4 max-w-md text-sm leading-6 text-ink/60">
        Start with the container, then add one clear fact per card. {auth ? "Saved to your account." : "Saved on this device."}
      </p>

      {/* Pack details */}
      <section data-aos="fade-up" className="mt-8 grid gap-4 rounded-[24px] border border-border-soft bg-cloud p-5 sm:grid-cols-2 sm:p-7">
        <div className="sm:col-span-2">
          <Field
            label="Pack title"
            required
            value={title}
            onChange={(v) => {
              setTitle(v);
              if (titleError) setTitleError(null);
            }}
            maxLength={LIMITS.packTitle}
            placeholder="e.g. Upper limb anatomy"
            error={titleError}
            showCount
            autoComplete="off"
          />
        </div>
        <Field
          label="Course or subject"
          value={course}
          onChange={setCourse}
          maxLength={LIMITS.packCourse}
          placeholder="e.g. Anatomy"
        />
        <div className="sm:col-span-2">
          <Field
            label="Description"
            value={description}
            onChange={setDescription}
            maxLength={LIMITS.packDescription}
            placeholder="What is this pack for? (optional)"
            multiline
            rows={2}
            showCount
          />
        </div>
      </section>

      {/* Card composer */}
      <section data-aos="fade-up" id="card-form" className="mt-5 scroll-mt-24 rounded-[24px] border border-border-soft bg-cloud p-5 sm:p-7">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label>{editingCardId ? "Edit card" : "Add a card"}</Label>
            <h2 className="mt-2 font-display text-3xl text-ink">
              {editingCardId ? "Fix the wording." : "One fact at a time."}
            </h2>
          </div>
          <span className="rounded-full bg-surface-muted px-3 py-1 text-xs tabular-nums text-ink/55">
            <NumberPulse value={`${cards.length} / ${LIMITS.cardsPerPack}`} />
          </span>
        </div>

        <AnimatePresence initial={false} mode="popLayout">
          {cardErrors.length > 0 ? (
            <motion.div
              key="card-errors"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="mt-5"
            >
              <Notice tone="error">
                <ul className="space-y-0.5">
                  {cardErrors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </Notice>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="mt-6 grid gap-4">
          <Field
            label="Question"
            required
            value={question}
            onChange={setQuestion}
            maxLength={LIMITS.cardQuestion}
            placeholder="Ask for one specific fact"
            showCount
            multiline
            rows={2}
            dissolveGhost={fieldGhosts.question}
            onDissolveDone={() => clearFieldGhost("question")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Answer"
              required
              value={answer}
              onChange={setAnswer}
              maxLength={LIMITS.cardAnswer}
              placeholder="Keep it to 1-5 words where possible"
              showCount
              dissolveGhost={fieldGhosts.answer}
              onDissolveDone={() => clearFieldGhost("answer")}
            />
            <Field
              label="Other accepted answers"
              value={alternativesRaw}
              onChange={setAlternativesRaw}
              helper="Separate alternatives with a semicolon (;)"
              placeholder="e.g. Renal tubule; nephronic unit"
              dissolveGhost={fieldGhosts.alternativesRaw}
              onDissolveDone={() => clearFieldGhost("alternativesRaw")}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Source"
              value={source}
              onChange={setSource}
              maxLength={LIMITS.cardSource}
              placeholder="Lecture 03"
              dissolveGhost={fieldGhosts.source}
              onDissolveDone={() => clearFieldGhost("source")}
            />
            <Field
              label="Topic"
              value={topic}
              onChange={setTopic}
              maxLength={LIMITS.cardTopic}
              placeholder="Brachial plexus"
              dissolveGhost={fieldGhosts.topic}
              onDissolveDone={() => clearFieldGhost("topic")}
            />
          </div>

          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border-soft bg-surface-muted/50 px-4 py-2.5 text-sm text-ink/80 transition hover:border-lavender-deep">
            <input
              type="checkbox"
              checked={reversible}
              onChange={(e) => setReversible(e.target.checked)}
              className="h-4 w-4 accent-lavender-deep"
            />
            <span>
              Allow reverse mode
              <span className="block text-xs text-ink/50">Show the answer and recall the question.</span>
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant={editingCardId ? "primary" : "secondary"} onClick={handleSubmitCard}>
              {editingCardId ? <Check className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
              {editingCardId ? "Update card" : "Add card"}
            </Button>
            {editingCardId ? (
              <Button variant="ghost" onClick={resetCardForm}>
                <X className="h-4 w-4" aria-hidden="true" />
                Cancel edit
              </Button>
            ) : null}
            {!editingCardId ? (
              <Button variant="ghost" onClick={() => navigate("import")} iconLeft={<Upload className="h-4 w-4" />}>
Turn notes into cards
              </Button>
            ) : null}
          </div>
        </div>

        {!editingCardId && title.trim() ? (
          <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-lilac-mist/50 px-4 py-3 text-xs text-ink/65">
            <ImageIcon className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
            Want a picture card with answer boxes?
            <button
              type="button"
              onClick={() => {
                playUiSound("interaction.tap");
                navigate("picture", { picturePackId: existing?.id });
              }}
              className="font-medium text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
            >
              Open the picture editor
            </button>
          </div>
        ) : null}

        {duplicateIndices.size > 0 ? (
          <div className="mt-6">
            <Notice tone="warning">
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                Duplicate question detected. You can still save, or remove the extra card.
              </span>
            </Notice>
          </div>
        ) : null}

        {cards.length > 0 ? (
          <ul className="mt-6 space-y-2 border-t border-border-soft pt-5">
            <AnimatePresence initial={false}>
              {cards.map((item, idx) => {
                const isDuplicate = duplicateIndices.has(idx);
                return (
                  <motion.li
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -12, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
                    className={`flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm ${
                      isDuplicate ? "border border-warning/40 bg-warning/10" : "bg-surface-muted"
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      {item.type === "picture" && item.imageDataUrl ? (
                        <span className="mt-0.5 block h-10 w-14 shrink-0 overflow-hidden rounded-lg border border-border-soft bg-cloud">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.imageDataUrl} alt="" className="h-full w-full object-cover" />
                        </span>
                      ) : null}
                      <div className="min-w-0">
                        <p className="text-ink">
                          <span className="mr-1.5 text-xs text-ink/40 tabular-nums">{idx + 1}.</span>
                          {item.question}
                        </p>
                        <p className="mt-1 text-xs text-ink/60">
                          {item.answer}
                          {item.alternativesRaw ? ` · alt: ${item.alternativesRaw}` : ""}
                          {item.topic ? ` · ${item.topic}` : ""}
                          {item.reversible ? " · reversible" : ""}
                          {item.type === "picture" ? ` · ${pluralize(item.masks?.length ?? 0, "box", "boxes")}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {item.type === "text" ? (
                        <button
                          type="button"
                          onClick={() => {
                            playUiSound("interaction.tap");
                            startEditCard(item);
                          }}
                          aria-label={`Edit card ${idx + 1}`}
                          className="grid h-11 w-11 place-items-center rounded-lg text-ink/50 transition hover:bg-lilac-mist hover:text-ink"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                playUiSound("interaction.tap");
                navigate("picture", { picturePackId: existing?.id });
              }}
                          aria-label={`Edit picture card ${idx + 1}`}
                          className="grid h-11 w-11 place-items-center rounded-lg text-ink/50 transition hover:bg-lilac-mist hover:text-ink"
                        >
                          <ImageIcon className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          playUiSound("interaction.tap");
                          setConfirmDeleteCard(item);
                        }}
                        aria-label={`Remove card ${idx + 1}`}
                        className="grid h-11 w-11 place-items-center rounded-lg text-ink/50 transition hover:bg-error/10 hover:text-error"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        ) : null}
      </section>

      {saveError ? (
        <div className="mt-5">
          <Notice tone="error">{saveError}</Notice>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink/50">
          {dirty ? "Unsaved changes." : isEdit ? "No changes yet." : "Nothing saved yet."}
          {pictureCount > 0 ? ` ${pluralize(pictureCount, "picture card")} included.` : ""}
        </p>
        <div className="flex flex-wrap gap-3">
          {isEdit && existing ? (
            <Button
              variant="secondary"
              disabled={dirty || existing.cards.length === 0}
              onClick={() => setSubmitOpen(true)}
              iconLeft={<Send className="h-4 w-4" aria-hidden="true" />}
            >
              Publish to library
            </Button>
          ) : null}
          <Button variant="secondary" onClick={requestCancel}>
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} disabled={!title.trim()} loading={saving}>
            {isEdit ? "Save changes" : "Save pack"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <Dialog
        open={confirmDeleteCard !== null}
        onClose={() => setConfirmDeleteCard(null)}
        title="Remove this card?"
        description={confirmDeleteCard ? `"${confirmDeleteCard.question}" will be removed from this pack.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDeleteCard(null)}>
              Keep card
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!confirmDeleteCard) return;
                const id = confirmDeleteCard.id;
                setCards((prev) => prev.filter((c) => c.id !== id));
                if (editingCardId === id) resetCardForm();
                setConfirmDeleteCard(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      />

      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard these changes?"
        description="You have unsaved edits to this pack. Leaving now will lose them."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDiscard(false);
                navigate("packs");
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Discard changes
            </Button>
          </>
        }
      />

      {existing ? (
        <SubmitPackDialog
          open={submitOpen}
          pack={existing}
          onClose={() => setSubmitOpen(false)}
        />
      ) : null}
    </div>
  );
}
