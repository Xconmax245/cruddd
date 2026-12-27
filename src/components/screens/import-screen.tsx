"use client";

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clipboard,
  Copy,
  FileText,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import {
  AI_PROMPT,
  HEADER_ROW,
  parsePaste,
  type ParsedLine,
  type ParseResult,
} from "@/backend/core/paste";
import { LIMITS } from "@/backend/core/types";
import { useApp } from "@/lib/app-context";
import { makeId, type LocalCard, type LocalPack } from "@/lib/guest-store";
import { BackLink, Button, Field, Label, Notice, SelectField, SwapText, toast } from "@/components/ui/primitives";
import { pluralize } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";
import { DissolveGhost, prefersReducedMotionNow, type InputGhost } from "@/components/motion/input-dissolve";

const EXAMPLE_LINES = [
  "What is the functional unit of the kidney? | Nephron | Renal tubule; nephronic unit | Renal physiology L4 | Renal",
  "Which nerve supplies the diaphragm? | Phrenic nerve | C3-C5 | Gross anatomy | Thorax",
  "What is the most abundant protein in plasma? | Albumin | | Physiology | Blood",
].join("\n");

export function ImportScreen() {
  const { packs, savePack, navigate } = useApp();
  const [raw, setRaw] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [targetPackId, setTargetPackId] = useState<string>(packs[0]?.id ?? "__new__");
  const [newPackTitle, setNewPackTitle] = useState("");
  const [newPackCourse, setNewPackCourse] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [fixedLine, setFixedLine] = useState<number | null>(null);
  const [showFixed, setShowFixed] = useState(false);
  const [pasteGhost, setPasteGhost] = useState<InputGhost | null>(null);
  const pasteGhostKey = useRef(0);

  const lineCount = raw.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "").length;

  const handleParse = (text = raw) => {
    const parsed = parsePaste(text);
    setResult(parsed);
    setShowFixed(false);
  };

  const handleFixLine = (lineNumber: number, replacement: string) => {
    const rawLines = raw.replace(/\r\n?/g, "\n").split("\n");
    if (lineNumber >= 1 && lineNumber <= rawLines.length) {
      rawLines[lineNumber - 1] = replacement;
      const updated = rawLines.join("\n");
      setRaw(updated);
      setResult(parsePaste(updated));
      setFixedLine(lineNumber);
      window.setTimeout(() => setFixedLine(null), 1200);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2200);
      toast({ title: "Prompt copied", tone: "success" });
    } catch {
      setPromptOpen(true);
      toast({ title: "Select the prompt text and copy it", tone: "info" });
    }
  };

  const cardCountForTarget = targetPackId === "__new__" ? 0 : (packs.find((p) => p.id === targetPackId)?.cards.length ?? 0);
  const newTotal = cardCountForTarget + (result?.cards.length ?? 0);
  const overLimit = newTotal > LIMITS.cardsPerPack;

  const visibleLines = useMemo(() => {
    if (!result) return [];
    const all = result.lines.filter((l): l is Exclude<ParsedLine, { kind: "ignored" }> => l.kind !== "ignored");
    if (showFixed) return all;
    return all.filter((l) => l.kind !== "card");
  }, [result, showFixed]);

  const validCount = result?.cards.length ?? 0;
  const errorCount = result?.errors.length ?? 0;

  const canConfirm = Boolean(
    result &&
      validCount > 0 &&
      errorCount === 0 &&
      !overLimit &&
      (targetPackId !== "__new__" || newPackTitle.trim().length > 0),
  );

  const handleConfirm = () => {
    if (!result || !canConfirm) return;
    const now = new Date().toISOString();
    const cards: LocalCard[] = result.cards.map((fields) => ({
      id: makeId("card"),
      type: "text",
      reversible: false,
      updatedAt: now,
      ...fields,
    }));

    if (targetPackId === "__new__") {
      const created: LocalPack = {
        id: makeId("pack"),
        title: newPackTitle.trim(),
        course: newPackCourse.trim(),
        description: "",
        cards,
        updatedAt: now,
      };
      savePack(created);
      toast({ title: `Created "${created.title}"`, description: `${pluralize(cards.length, "card")} imported.`, tone: "success" });
    } else {
      const target = packs.find((p) => p.id === targetPackId);
      if (!target) return;
      savePack({ ...target, cards: [...target.cards, ...cards], updatedAt: now });
      toast({ title: `Added to "${target.title}"`, description: `${pluralize(cards.length, "card")} imported.`, tone: "success" });
    }
    navigate("packs");
  };

  return (
    <div>
      <BackLink onClick={() => navigate("packs")}>Back to packs</BackLink>

      <Label>Add cards by pasting</Label>
      <h1 className="mt-4 max-w-2xl font-display text-5xl leading-[0.95] tracking-[-0.04em] text-ink sm:text-6xl">
        Paste your notes as cards.
      </h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        One card per line: type the question, then a vertical bar ( | ), then the answer. You can add alternative answers, a
        source and a topic after that, but only the first two are needed. Check the preview, then save.
      </p>

      <div className="mt-8 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        {/* --------------------------- Left column --------------------------- */}
        <div className="space-y-4">
          <section className="rounded-[24px] border border-border-soft bg-cloud p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-ink">
                <Clipboard className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
                The format
              </div>
              <Label>Question | Answer | more</Label>
            </div>
            <code className="mt-4 block overflow-x-auto rounded-xl bg-ink px-4 py-3.5 text-xs leading-6 text-cloud">
              {HEADER_ROW}
            </code>
            <p className="mt-3 text-xs leading-5 text-ink/55">
              Only question and answer are required. Alternatives are separated by a semicolon ( ; ). Blank lines and a header
              row are skipped automatically.
            </p>

            <div className="mt-5">
              <div className="mb-2 flex items-baseline justify-between">
                <label htmlFor="paste-lines" className="text-xs text-ink/75">
                  Step 1: paste your lines
                </label>
                <span className="text-[11px] tabular-nums text-ink/40">{pluralize(lineCount, "line")}</span>
              </div>
              <div className="relative">
                <textarea
                  id="paste-lines"
                  value={raw}
                  onChange={(e) => {
                    setRaw(e.target.value);
                    if (result) setResult(null);
                  }}
                  rows={9}
                  spellCheck={false}
                  placeholder={EXAMPLE_LINES}
                  className="min-h-48 w-full resize-y rounded-xl border border-border-soft bg-cloud px-4 py-3 font-mono text-[13px] leading-6 text-ink outline-none transition placeholder:text-ink/30 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
                />
                <DissolveGhost
                  ghost={pasteGhost}
                  onDone={() => setPasteGhost(null)}
                  multiline
                  className="inset-px bg-cloud px-4 py-3 font-mono text-[13px] leading-6"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRaw(EXAMPLE_LINES);
                    setResult(null);
                  }}
                  className="group inline-flex min-h-10 items-center gap-1.5 text-xs text-ink/55 underline decoration-ink/20 underline-offset-4 hover:text-ink hover:decoration-ink"
                >
                  <Sparkles
                    className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110"
                    aria-hidden="true"
                  />
                  Try an example
                </button>
                {raw ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (raw.trim() && !prefersReducedMotionNow()) {
                        pasteGhostKey.current += 1;
                        setPasteGhost({ key: pasteGhostKey.current, text: raw });
                      } else {
                        setPasteGhost(null);
                      }
                      setRaw("");
                      setResult(null);
                    }}
                    className="inline-flex min-h-10 items-center text-xs text-ink/50 hover:text-error"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mt-4">
              <Button onClick={() => handleParse()} disabled={!raw.trim()} fullWidth size="lg">
                <Upload className="h-4 w-4" aria-hidden="true" />
                Check my lines
              </Button>
            </div>
          </section>
        </div>

        {/* --------------------------- Right column -------------------------- */}
        <div className="space-y-4">
          <section className="rounded-[24px] border border-border-soft bg-cloud p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Label>Step 2: check the cards</Label>
                <h2 className="mt-2 font-display text-3xl text-ink">Does this look right?</h2>
              </div>
              {result ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] text-success">
                    <Check className="h-3 w-3" aria-hidden="true" /> {validCount} valid
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] ${
                      errorCount > 0 ? "bg-error/10 text-error" : "bg-surface-muted text-ink/50"
                    }`}
                  >
                    <AlertCircle className="h-3 w-3" aria-hidden="true" /> {errorCount} flagged
                  </span>
                </div>
              ) : null}
            </div>

            {!result ? (
              <div className="mt-6 flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-ink/15 px-6 py-10 text-center">
                <FileText className="h-6 w-6 text-ink/25" aria-hidden="true" />
                <p className="mt-3 max-w-xs text-sm leading-6 text-ink/50">
                  Your parsed cards and any flagged lines will appear here, line by line.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink/55">
                  <span>
                    <SwapText text={`${validCount} valid · ${errorCount} flagged`} className="font-medium text-ink" />
                  </span>
                  {result.ignoredCount > 0 ? (
                    <span>Ignored {pluralize(result.ignoredCount, "blank / fence / header line")}.</span>
                  ) : null}
                </div>

                {visibleLines.length === 0 && validCount > 0 && errorCount === 0 ? (
                  <Notice tone="success" className="mt-4">
                    All {pluralize(validCount, "line")} parsed cleanly.
                    <button
                      type="button"
                      onClick={() => setShowFixed(true)}
                      className="ml-1 font-medium underline decoration-success/40 underline-offset-4 hover:decoration-success"
                    >
                      Show the cards
                    </button>
                  </Notice>
                ) : null}

                {visibleLines.length > 0 ? (
                  <div className="mt-4 space-y-2.5">
                    {visibleLines.map((line, idx) => (
                      <motion.div
                        key={`${line.kind}-${line.line}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.3, ease: MOTION_EASE.standard }}
                        className={`rounded-xl border p-4 ${
                          line.kind === "card"
                            ? "border-success/25 bg-success/5"
                            : fixedLine === line.line
                              ? "border-success/50 bg-success/10"
                              : "border-error/30 bg-error/5"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 w-6 shrink-0 text-xs tabular-nums text-ink/45">{line.line}</span>
                          <div className="min-w-0 flex-1 text-sm">
                            {line.kind === "card" ? (
                              <>
                                <p className="text-ink">{line.fields.question}</p>
                                <p className="mt-1 text-xs leading-5 text-ink/65">
                                  <span className="text-ink/45">Answer:</span> {line.fields.answer}
                                  {line.fields.alternatives.length > 0 ? ` · also: ${line.fields.alternatives.join("; ")}` : ""}
                                  {line.fields.topic ? ` · ${line.fields.topic}` : ""}
                                  {line.fields.source ? ` · ${line.fields.source}` : ""}
                                </p>
                              </>
                            ) : (
                              <div className="space-y-2">
                                <ul className="space-y-0.5 text-xs leading-5 text-error">
                                  {line.reasons.map((reason) => (
                                    <li key={reason} className="flex items-start gap-1.5">
                                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      {reason}
                                    </li>
                                  ))}
                                </ul>
                                <input
                                  type="text"
                                  key={`${line.line}-${line.raw}`}
                                  defaultValue={line.raw}
                                  aria-label={`Fix line ${line.line}`}
                                  onBlur={(e) => {
                                    if (e.target.value !== line.raw) handleFixLine(line.line, e.target.value);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleFixLine(line.line, (e.target as HTMLInputElement).value);
                                    }
                                  }}
                                  className="min-h-11 w-full rounded-lg border border-error/40 bg-cloud px-3 font-mono text-xs text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
                                />
                                <p className="text-[11px] leading-5 text-ink/50">
                                  Edit the line to the right format, then press Enter or tap outside to re-check it.
                                </p>
                              </div>
                            )}
                          </div>
                          {line.kind === "card" ? (
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
                          )}
                        </div>
                      </motion.div>
                    ))}
                  </div>
                ) : null}

                <div className="mt-6 space-y-4 border-t border-border-soft pt-5">
                  <SelectField
                    label="Save imported cards into"
                    value={targetPackId}
                    onChange={setTargetPackId}
                    options={[
                      { value: "__new__", label: "Create a new pack" },
                      ...packs.map((pack) => ({
                        value: pack.id,
                        label: `${pack.title} (${pluralize(pack.cards.length, "card")})`,
                      })),
                    ]}
                  />

                  {targetPackId === "__new__" ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="New pack title"
                        required
                        value={newPackTitle}
                        onChange={setNewPackTitle}
                        placeholder="e.g. Renal physiology"
                        maxLength={LIMITS.packTitle}
                      />
                      <Field
                        label="Course"
                        value={newPackCourse}
                        onChange={setNewPackCourse}
                        placeholder="e.g. Physiology"
                        maxLength={LIMITS.packCourse}
                      />
                    </div>
                  ) : null}

                  {overLimit ? (
                    <Notice tone="warning">
                      This would bring the pack to {newTotal} cards, over the {LIMITS.cardsPerPack}-card limit. Pick another pack
                      or create a new one.
                    </Notice>
                  ) : null}

                  {errorCount > 0 ? (
                    <Notice tone="warning">
                      Fix or remove the {pluralize(errorCount, "flagged line")} before importing. Invalid lines are never
                      silently dropped.
                    </Notice>
                  ) : null}

                  <div className="flex flex-wrap justify-end gap-2">
                    {result ? (
                      <Button variant="ghost" onClick={() => setResult(null)}>
                        Edit the paste
                      </Button>
                    ) : null}
                    <Button disabled={!canConfirm} onClick={handleConfirm}>
                      Confirm import ({validCount})
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Prompt utility (UI §5.10) */}
          <section className="rounded-[24px] border border-border-soft bg-lilac-mist/50 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Label>Prompt for your own chatbot</Label>
                <p className="mt-1.5 text-xs leading-5 text-ink/60">
                  Copy this into your notes chatbot, paste your notes at the end, and bring the lines back here. It asks the AI
                  to fill the third field with any alternative accepted answers.
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setPromptOpen((v) => !v)} iconLeft={<Wand2 className="h-4 w-4" />}>
                  {promptOpen ? "Hide" : "View"}
                </Button>
                <Button variant="secondary" onClick={() => void handleCopyPrompt()}>
                  {copiedPrompt ? (
                    <>
                      <Check className="h-4 w-4 text-success" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy prompt
                    </>
                  )}
                </Button>
              </div>
            </div>
            <AnimatePresence initial={false}>
              {promptOpen ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.26, ease: MOTION_EASE.standard }}
                  className="overflow-hidden"
                >
                  <pre className="mt-3 whitespace-pre-wrap rounded-xl border border-border-soft bg-cloud p-3.5 text-xs leading-5 text-ink/80">
                    {AI_PROMPT}
                  </pre>
                </motion.div>
              ) : null}
            </AnimatePresence>
            <p className="mt-3 flex items-start gap-1.5 text-xs leading-5 text-ink/65">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lavender-deep" aria-hidden="true" />
              Always check AI output against your lecture notes before importing. CRUDD never sends your notes anywhere.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
