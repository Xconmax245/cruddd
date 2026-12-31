"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  AI_PROMPT,
  LONG_ANSWER_MAX_WORDS,
  isLongAnswer,
  joinAlternatives,
  parsePaste,
  splitAlternatives,
  validateCardFields,
} from "@/backend/core/paste";
import { LIMITS, type CardFields } from "@/backend/core/types";
import { useApp } from "@/lib/app-context";
import { makeId, type LocalCard, type LocalPack } from "@/lib/guest-store";
import { BackLink, Button, Field, Label, Notice, toast } from "@/components/ui/primitives";
import { pluralize } from "@/lib/format";
import { createPackToServer } from "@/lib/remote-packs";
import { AiCardsGuideDialog } from "@/components/modals/ai-cards-guide-dialog";

interface DraftCard {
  id: string;
  question: string;
  answer: string;
  alternativesRaw: string;
  source: string;
  topic: string;
  /** Parser flagged this line (missing part or too many parts). */
  flagged: boolean;
  /** Editor starts open for flagged lines. */
  editing: boolean;
  note?: string;
}

function draftFields(draft: DraftCard): CardFields {
  return {
    question: draft.question.trim(),
    answer: draft.answer.trim(),
    alternatives: splitAlternatives(draft.alternativesRaw),
    source: draft.source.trim(),
    topic: draft.topic.trim(),
  };
}

function draftIsComplete(draft: DraftCard): boolean {
  if (draft.flagged) return false;
  const fields = draftFields(draft);
  if (!fields.question || !fields.answer) return false;
  return validateCardFields(fields).length === 0;
}

function draftFromFields(fields: CardFields): DraftCard {
  return {
    id: makeId("draft"),
    question: fields.question,
    answer: fields.answer,
    alternativesRaw: joinAlternatives(fields.alternatives),
    source: fields.source,
    topic: fields.topic,
    flagged: false,
    editing: false,
  };
}

export function ImportScreen() {
  const { auth, savePack, navigate, bumpData, params } = useApp();

  const [stage, setStage] = useState<"start" | "preview">("start");
  const [showGuide, setShowGuide] = useState(false);
  // "copied" = clipboard now holds the prompt; "manual" = clipboard was blocked
  // (or arrived that way from the guide dialog), so show the prompt to copy by hand.
  const [promptState, setPromptState] = useState<"idle" | "copied" | "manual">(
    params.promptCopied === undefined ? "idle" : params.promptCopied ? "copied" : "manual",
  );
  const promptCopied = promptState !== "idle";
  const showPromptText = promptState === "manual";
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [startError, setStartError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<DraftCard[]>([]);
  const [packTitle, setPackTitle] = useState("");
  const [course, setCourse] = useState("");
  const [reverseImported, setReverseImported] = useState(true);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Arriving from the guide dialog: confirm the copy (or point to the text box).
  useEffect(() => {
    if (params.promptCopied === undefined) return;
    const copied = params.promptCopied;
    const id = window.setTimeout(() => {
      toast({ title: copied ? "Prompt copied" : "Copy the prompt below", tone: copied ? "success" : "info" });
    }, 0);
    return () => window.clearTimeout(id);
  }, [params.promptCopied]);

  const handleGetPrompt = async () => {
    setStartError(null);
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      setPromptState("copied");
      toast({ title: "Prompt copied", tone: "success" });
    } catch {
      setPromptState("manual");
      toast({ title: "Copy the prompt below", tone: "info" });
    }
  };

  const ingest = (text: string) => {
    const parsed = parsePaste(text);
    const entries: DraftCard[] = [];
    for (const line of parsed.lines) {
      if (line.kind === "card") {
        entries.push(draftFromFields(line.fields));
      } else if (line.kind === "error") {
        entries.push({
          ...draftFromFields(line.fields),
          flagged: true,
          editing: true,
          note: line.reasons.join(" "),
        });
      }
    }
    if (entries.length === 0) {
      setRawText(text);
      setFallbackOpen(true);
      setStartError("No cards found in that text. Copy the AI's whole reply (or paste your cards below) and try again.");
      return;
    }
    setDrafts(entries);
    setStartError(null);
    setSaveError(null);
    setTitleError(null);
    setStage("preview");
  };

  const handlePasteFromClipboard = async () => {
    setStartError(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
        throw new Error("clipboard unavailable");
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setRawText("");
        setFallbackOpen(true);
        setStartError("Your clipboard is empty. Copy the AI's reply first, then paste it in the box below.");
        return;
      }
      ingest(text);
    } catch {
      setFallbackOpen(true);
      setStartError("We couldn't read your clipboard automatically. Paste the reply into the box below.");
    }
  };

  const updateDraft = (id: string, patch: Partial<DraftCard>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const finishEditing = (id: string) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const fields = draftFields(d);
        const ok = Boolean(fields.question && fields.answer) && validateCardFields(fields).length === 0;
        return { ...d, flagged: ok ? false : d.flagged, editing: false, note: ok ? undefined : d.note };
      }),
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const validDrafts = useMemo(() => drafts.filter(draftIsComplete), [drafts]);
  const pendingCount = drafts.length - validDrafts.length;
  const validCount = validDrafts.length;
  const longAnswerCount = useMemo(
    () => drafts.filter((d) => draftIsComplete(d) && isLongAnswer(d.answer)).length,
    [drafts],
  );

  const handleSave = async () => {
    if (!packTitle.trim()) {
      setTitleError("Give the pack a title so you can find it later.");
      return;
    }
    if (validCount === 0) return;
    setTitleError(null);
    setSaveError(null);
    setSaving(true);
    const now = new Date().toISOString();
    const cards: LocalCard[] = validDrafts.map((d) => ({
      id: makeId("card"),
      type: "text",
      reversible: reverseImported,
      updatedAt: now,
      ...draftFields(d),
    }));
    const pack: LocalPack = {
      id: makeId("pack"),
      title: packTitle.trim(),
      course: course.trim(),
      description: "",
      cards,
      updatedAt: now,
    };

    if (auth) {
      const result = await createPackToServer(pack, []);
      if (!result.ok) {
        setSaving(false);
        setSaveError(result.message ?? "Could not save to the server. Please try again.");
        return;
      }
    }

    savePack(pack);
    setSaving(false);
    bumpData();
    toast({
      title: `Saved "${pack.title}"`,
      description: `${pluralize(cards.length, "card")} ready to study.`,
      tone: "success",
    });
    navigate("packs");
  };

  /* ------------------------------ Start screen ------------------------------ */

  if (stage === "start") {
    return (
      <div className="max-w-2xl">
        <BackLink onClick={() => navigate("packs")}>Back to packs</BackLink>

        <Label>Create with AI</Label>
        <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.04em] text-ink sm:text-6xl">
          Turn your notes into cards
        </h1>
        <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
          Two taps: get a short prompt for ChatGPT or Gemini, then paste their reply back here as flashcards.
        </p>

        <button
          type="button"
          onClick={() => {
            playUiSound("overlay.expand");
            setShowGuide(true);
          }}
          className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-lg text-xs text-ink/55 underline decoration-ink/20 underline-offset-4 transition hover:text-ink"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          How it works
        </button>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              playUiSound("interaction.tap");
              void handleGetPrompt();
            }}
            className="flex min-h-[132px] flex-col items-start justify-between rounded-[22px] border border-border-soft bg-cloud p-5 text-left transition hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_38px_-24px_rgba(25,23,31,0.45)]"
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-lilac-mist text-lavender-deep">
              {promptCopied ? <Check className="h-5 w-5" aria-hidden="true" /> : <Sparkles className="h-5 w-5" aria-hidden="true" />}
            </span>
            <span className="mt-4 block">
              <span className="block font-display text-2xl text-ink">Get cards from AI</span>
              <span className="mt-1 block text-xs leading-5 text-ink/55">
                {promptState === "copied"
                  ? "Prompt copied — open ChatGPT or Gemini below."
                  : promptState === "manual"
                    ? "Couldn’t copy automatically — select the prompt below."
                    : "Copies a short prompt for ChatGPT or Gemini."}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiSound("interaction.tap");
              void handlePasteFromClipboard();
            }}
            className="flex min-h-[132px] flex-col items-start justify-between rounded-[22px] border border-lavender-deep/40 bg-lilac-mist/40 p-5 text-left transition hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_38px_-24px_rgba(25,23,31,0.45)]"
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-cloud text-lavender-deep">
              <ClipboardPaste className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="mt-4 block">
              <span className="block font-display text-2xl text-ink">Paste my cards</span>
              <span className="mt-1 block text-xs leading-5 text-ink/55">
                Reads your clipboard and shows a preview straight away.
              </span>
            </span>
          </button>
        </div>

        {promptCopied ? (
          <section data-aos="fade-up" data-aos-delay="60" className="mt-5 rounded-[22px] border border-border-soft bg-cloud p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-ink">
                  {promptState === "copied"
                    ? "Copied. Open your AI app, paste, and attach your notes."
                    : "Copy the prompt below, then open your AI app and attach your notes."}
                </p>
                <p className="mt-1 text-xs leading-5 text-ink/55">
                  When it replies with your cards, copy the reply and tap “Paste my cards”.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href="https://chatgpt.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm text-cloud transition hover:opacity-90"
                >
                  Open ChatGPT <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <a
                  href="https://gemini.google.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-soft bg-cloud px-4 text-sm text-ink transition hover:border-lavender-deep"
                >
                  Open Gemini <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    void handleGetPrompt();
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-xs text-ink/60 hover:text-ink"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy again
                </button>
              </div>
            </div>
            {showPromptText ? (
              <div className="mt-4">
                <p className="text-xs text-ink/60">Automatic copying isn’t available here. Select and copy this prompt:</p>
                <textarea
                  readOnly
                  rows={4}
                  value={AI_PROMPT}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Prompt for your AI app"
                  className="mt-2 w-full resize-y rounded-xl border border-border-soft bg-surface-muted px-3.5 py-3 text-xs leading-5 text-ink outline-none focus:border-lavender-deep"
                />
              </div>
            ) : null}
          </section>
        ) : null}

        {startError ? (
          <div className="mt-4">
            <Notice tone="warning">{startError}</Notice>
          </div>
        ) : null}

        {fallbackOpen ? (
          <section data-aos="fade-up" data-aos-delay="60" className="mt-5 rounded-[22px] border border-border-soft bg-cloud p-5">
            <label htmlFor="paste-cards-text" className="text-sm text-ink">
              Paste your cards here
            </label>
            <p className="mt-1 text-xs leading-5 text-ink/55">
              Paste the AI’s reply, or type one card per line as question | answer.
            </p>
            <textarea
              id="paste-cards-text"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder={"What is the functional unit of the kidney? | Nephron\nWhich nerve supplies the diaphragm? | Phrenic nerve"}
              className="mt-3 min-h-44 w-full resize-y rounded-xl border border-border-soft bg-cloud px-4 py-3 font-mono text-[13px] leading-6 text-ink outline-none transition placeholder:text-ink/30 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  playUiSound("overlay.collapse");
                  setFallbackOpen(false);
                  setStartError(null);
                }}
                className="min-h-10 text-xs text-ink/55 underline decoration-ink/20 underline-offset-4 hover:text-ink"
              >
                Close box
              </button>
              <Button onClick={() => ingest(rawText)} disabled={!rawText.trim()}>
                Check my cards
              </Button>
            </div>
          </section>
        ) : (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                playUiSound("overlay.expand");
                setFallbackOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 text-xs text-ink/55 underline decoration-ink/20 underline-offset-4 hover:text-ink"
            >
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
              Paste from a box instead
            </button>
          </div>
        )}

        <div className="mt-7 border-t border-border-soft pt-5">
          <p className="text-xs text-ink/50">Prefer to type them yourself? You can still add cards one at a time.</p>
          <Button variant="ghost" className="mt-2" onClick={() => navigate("create")} iconLeft={<Plus className="h-4 w-4" />}>
            Add cards by hand
          </Button>
        </div>

        <AiCardsGuideDialog
          open={showGuide}
          onClose={() => setShowGuide(false)}
          onContinue={(copied) => {
            setShowGuide(false);
            setPromptState(copied ? "copied" : "manual");
            toast({ title: copied ? "Prompt copied" : "Copy the prompt below", tone: copied ? "success" : "info" });
          }}
        />
      </div>
    );
  }

  /* ------------------------------- Preview ------------------------------- */

  return (
    <div className="max-w-3xl">
      <BackLink onClick={() => setStage("start")}>Start over</BackLink>

      <Label>Preview</Label>
      <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.04em] text-ink sm:text-6xl">
        Does this look right?
      </h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        Fix or remove anything that looks off. Only cards with a question and an answer are saved.
      </p>

      {pendingCount > 0 ? (
        <div className="mt-5">
          <Notice tone="warning">
            {pendingCount === 1 ? "1 line needs a look" : `${pendingCount} lines need a look`} — fix or remove{" "}
            {pendingCount === 1 ? "it" : "them"} before saving.
          </Notice>
        </div>
      ) : null}

      {longAnswerCount > 0 ? (
        <div className="mt-5">
          <Notice tone="warning">
            {longAnswerCount === 1
              ? `1 answer is over ${LONG_ANSWER_MAX_WORDS} words. Tap edit to shorten it — short answers are much easier to recall.`
              : `${longAnswerCount} answers are over ${LONG_ANSWER_MAX_WORDS} words. Tap edit to shorten them — short answers are much easier to recall.`}
          </Notice>
        </div>
      ) : null}

      <ul className="mt-6 space-y-2.5">
        {drafts.map((draft, index) => {
          const complete = draftIsComplete(draft);
          if (draft.editing) {
            return (
              <li key={draft.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-ink/45 tabular-nums">Card {index + 1}</span>
                  {draft.note ? (
                    <span className="inline-flex items-start gap-1.5 text-xs leading-5 text-warning">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {draft.note}
                    </span>
                  ) : !complete ? (
                    <span className="text-xs text-warning">Needs a look</span>
                  ) : null}
                </div>
                <div className="mt-3 grid gap-3">
                  <Field
                    label="Question"
                    required
                    value={draft.question}
                    onChange={(v) => updateDraft(draft.id, { question: v })}
                    maxLength={LIMITS.cardQuestion}
                    placeholder="What do you want to be asked?"
                    multiline
                    rows={2}
                  />
                  <Field
                    label="Answer"
                    required
                    value={draft.answer}
                    onChange={(v) => updateDraft(draft.id, { answer: v })}
                    maxLength={LIMITS.cardAnswer}
                    placeholder="Short answer"
                    helper={
                      isLongAnswer(draft.answer)
                        ? `That answer is over ${LONG_ANSWER_MAX_WORDS} words — aim for a term of ${LONG_ANSWER_MAX_WORDS} words or fewer.`
                        : undefined
                    }
                  />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field
                      label="Other accepted answers"
                      value={draft.alternativesRaw}
                      onChange={(v) => updateDraft(draft.id, { alternativesRaw: v })}
                      helper="Separate with ;"
                      placeholder="alt 1; alt 2"
                    />
                    <Field
                      label="Source"
                      value={draft.source}
                      onChange={(v) => updateDraft(draft.id, { source: v })}
                      maxLength={LIMITS.cardSource}
                      placeholder="Optional"
                    />
                    <Field
                      label="Topic"
                      value={draft.topic}
                      onChange={(v) => updateDraft(draft.id, { topic: v })}
                      maxLength={LIMITS.cardTopic}
                      placeholder="Optional"
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" onClick={() => removeDraft(draft.id)} iconLeft={<Trash2 className="h-4 w-4" />}>
                    Remove
                  </Button>
                  <Button variant="secondary" onClick={() => finishEditing(draft.id)} iconLeft={<Check className="h-4 w-4" />}>
                    Done
                  </Button>
                </div>
              </li>
            );
          }
          return (
            <li
              key={draft.id}
              className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4 ${
                complete ? "bg-surface-muted" : "border border-warning/40 bg-warning/10"
              }`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 w-6 shrink-0 text-xs tabular-nums text-ink/45">{index + 1}</span>
                <div className="min-w-0">
                  <p className="text-sm leading-6 text-ink">{draft.question || "(no question yet)"}</p>
                  <p className="mt-0.5 text-xs leading-5 text-ink/60">
                    {draft.answer || "(no answer yet)"}
                    {draft.alternativesRaw ? ` · also: ${draft.alternativesRaw}` : ""}
                    {draft.source ? ` · ${draft.source}` : ""}
                    {draft.topic ? ` · ${draft.topic}` : ""}
                  </p>
                  {!complete ? <p className="mt-1 text-xs text-warning">Needs a look — tap edit to finish.</p> : null}
                  {complete && isLongAnswer(draft.answer) ? (
                    <p className="mt-1 text-xs text-warning">
                      Long answer — over {LONG_ANSWER_MAX_WORDS} words. Tap edit to shorten it for easier recall.
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    updateDraft(draft.id, { editing: true });
                  }}
                  aria-label={`Edit card ${index + 1}`}
                  className="grid h-11 w-11 place-items-center rounded-lg text-ink/50 transition hover:bg-lilac-mist hover:text-ink"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    removeDraft(draft.id);
                  }}
                  aria-label={`Remove card ${index + 1}`}
                  className="grid h-11 w-11 place-items-center rounded-lg text-ink/50 transition hover:bg-error/10 hover:text-error"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <section data-aos="fade-up" className="mt-6 rounded-[24px] border border-border-soft bg-cloud p-5 sm:p-6">
        <Label>Save this pack</Label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field
              label="Pack title"
              required
              value={packTitle}
              onChange={(v) => {
                setPackTitle(v);
                if (titleError) setTitleError(null);
              }}
              maxLength={LIMITS.packTitle}
              placeholder="e.g. Renal physiology"
              error={titleError}
            />
          </div>
          <Field
            label="Course or subject"
            value={course}
            onChange={setCourse}
            maxLength={LIMITS.packCourse}
            placeholder="e.g. Physiology"
          />
        </div>
        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-lavender/45 bg-lilac-mist/45 p-3.5">
          <input
            type="checkbox"
            checked={reverseImported}
            onChange={(event) => setReverseImported(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-lavender-deep"
          />
          <span>
            <span className="block text-sm text-ink">Allow reverse study for these cards</span>
            <span className="mt-1 block text-xs leading-5 text-ink/55">
              Reverse mode will show the answer and ask you to type the question. Turn this off if the imported cards only make sense one way.
            </span>
          </span>
        </label>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-soft pt-4">
          <p className="text-xs leading-5 text-ink/55">
            {validCount > 0 ? (
              <>
                <span className="font-medium text-ink">{validCount}</span> {validCount === 1 ? "card" : "cards"} ready
                {pendingCount > 0 ? ` · ${pendingCount} still ${pendingCount === 1 ? "needs" : "need"} a look and won’t be saved.` : "."}
              </>
            ) : (
              "Fix at least one card to save the pack."
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={() => setStage("start")}>
              Paste again
            </Button>
            <Button onClick={() => void handleSave()} disabled={validCount === 0} loading={saving}>
              Save {validCount} {validCount === 1 ? "card" : "cards"}
            </Button>
          </div>
        </div>
        {saveError ? (
          <div className="mt-4">
            <Notice tone="error">{saveError}</Notice>
          </div>
        ) : null}
      </section>

      <div className="mt-5">
        <Button variant="ghost" onClick={() => navigate("create")} iconLeft={<Plus className="h-4 w-4" />}>
          Add more cards by hand
        </Button>
      </div>
    </div>
  );
}
