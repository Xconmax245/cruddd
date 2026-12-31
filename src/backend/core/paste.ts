/**
 * Paste import + export (BUILD_DIRECTIVE §4).
 *
 * Format, one card per line (5 fields):
 *   question | answer | alt1; alt2 | source | topic
 *
 *  - Only question and answer are required; empty fields are allowed.
 *  - Trim fields; ignore blank lines, code fences and a header row.
 *  - Flag bad lines with line number and reason (never silently drop them).
 *  - Export uses the same format; export -> import reproduces text cards.
 */

import { LIMITS, type CardFields } from "./types";

export const FIELD_SEPARATOR = "|";
export const ALTERNATIVE_SEPARATOR = ";";
export const FIELD_NAMES = ["question", "answer", "alternatives", "source", "topic"] as const;
export const HEADER_ROW = "question | answer | alt1; alt2 | source | topic";
export const LONG_ANSWER_MAX_WORDS = 4;

/**
 * The copy button prompt (owner decision 2026-12-28: keep it short and let the
 * AI ask for notes). Never shown on screen by default.
 */
export const AI_PROMPT =
  "Make flashcards from the notes I attach or send next. If I haven't sent them, ask for them. Reply only with one card per line:\n" +
  "question | answer | other accepted answers separated by ; | source | topic\n" +
  "Answers must be short term-style recall: 1 to 4 words at most (a name, term, number, list or short value), never a full sentence, clause or definition copied from my notes. If a fact only exists as a sentence, split it into separate cards so each answer stays a short term, and put synonyms, abbreviations or spelling variants in the other accepted answers field.\n" +
  "Do not trade answer length for weak questions: every question must be exam-grade, testing mechanisms, distinctions, exceptions, values and applications straight from my notes, and must stay rigorous and difficult even though the answer is short. One fact per card, only facts from my notes, inside one code block.\n" +
  "Make every question and answer clear enough to study in both directions: normal mode shows the question and asks for the answer; reverse mode shows the answer and asks for the question. Do not add extra fields or commentary.";

export type ParsedLine =
  | {
      kind: "card";
      /** 1-based source line number. */
      line: number;
      raw: string;
      fields: CardFields;
    }
  | {
      kind: "error";
      line: number;
      raw: string;
      /** Human-readable reasons, tied to this line. */
      reasons: string[];
      /** Best-effort parsed fields so the user can fix the line in place. */
      fields: CardFields;
    }
  | {
      kind: "ignored";
      line: number;
      raw: string;
      reason: "blank" | "fence" | "header" | "separator" | "chat";
    };

export interface ParseResult {
  lines: ParsedLine[];
  cards: CardFields[];
  errors: Extract<ParsedLine, { kind: "error" }>[];
  ignoredCount: number;
}

export function splitAlternatives(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of raw.split(ALTERNATIVE_SEPARATOR)) {
    const value = piece.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** Render alternatives back into the paste/export field. */
export function joinAlternatives(alternatives: readonly string[]): string {
  return alternatives.map((a) => a.trim()).filter(Boolean).join("; ");
}

/** Normalise a question for duplicate detection (case/space/punctuation-insensitive). */
export function questionKey(question: string): string {
  return question
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.,;:!?]+$/g, "");
}

/**
 * Count words in an answer (whitespace-separated tokens; numbers and
 * hyphenated terms count as one word).
 */
export function answerWordCount(answer: string): number {
  const trimmed = answer.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/**
 * True when an answer is longer than the short-recall target. This is a soft
 * import warning only: it never blocks saving a card.
 */
export function isLongAnswer(answer: string): boolean {
  return answerWordCount(answer) > LONG_ANSWER_MAX_WORDS;
}

/**
 * Validate a card's fields. Used by the parser, the card editor and the server
 * so every path enforces the same limits ("one shared, tested function").
 */
export function validateCardFields(fields: CardFields): string[] {
  const reasons: string[] = [];
  const question = fields.question.trim();
  const answer = fields.answer.trim();

  if (!question) reasons.push("Question is required.");
  if (!answer) reasons.push("Answer is required.");

  if (question.length > LIMITS.cardQuestion) {
    reasons.push(`Question is longer than ${LIMITS.cardQuestion} characters.`);
  }
  if (answer.length > LIMITS.cardAnswer) {
    reasons.push(`Answer is longer than ${LIMITS.cardAnswer} characters.`);
  }
  if (fields.source.length > LIMITS.cardSource) {
    reasons.push(`Source is longer than ${LIMITS.cardSource} characters.`);
  }
  if (fields.topic.length > LIMITS.cardTopic) {
    reasons.push(`Topic is longer than ${LIMITS.cardTopic} characters.`);
  }
  if (fields.alternatives.length > LIMITS.cardMaxAlternatives) {
    reasons.push(`Use at most ${LIMITS.cardMaxAlternatives} alternative answers.`);
  }
  for (const alt of fields.alternatives) {
    if (alt.length > LIMITS.cardAlternative) {
      reasons.push(`An alternative answer is longer than ${LIMITS.cardAlternative} characters.`);
      break;
    }
  }
  for (const [label, value] of [
    ["Question", question],
    ["Answer", answer],
    ["Source", fields.source],
    ["Topic", fields.topic],
    ...fields.alternatives.map((a): [string, string] => ["Alternative answer", a]),
  ] as const) {
    if (value.includes(FIELD_SEPARATOR)) reasons.push(`${label} cannot contain "|".`);
    if (/[\r\n]/.test(value)) reasons.push(`${label} must be on one line.`);
  }

  return Array.from(new Set(reasons));
}

function looksLikeHeader(fields: string[]): boolean {
  if (fields.length < 2) return false;
  const first = fields[0].trim().toLowerCase();
  const second = fields[1].trim().toLowerCase();
  return first === "question" && (second === "answer" || second.startsWith("answer "));
}

function isFence(line: string): boolean {
  const t = line.trim();
  return t.startsWith("```") || t.startsWith("~~~");
}

/* ---------------- forgiving parser helpers ---------------- */

/** Remove markdown bullet/numbering decoration around a card line. */
function stripWrapping(raw: string): string {
  let t = raw.trim();
  if (!t) return t;
  // Blockquote marker.
  t = t.replace(/^>\s?/, "");
  // Leading bullets / numbering like "- ", "* ", "1. ", "1) ", "(1) ", "• ".
  for (let i = 0; i < 2; i += 1) {
    const next = t.replace(/^(?:[-*•]\s+|\(?\d{1,3}[.)]\s+)/, "");
    if (next === t) break;
    t = next;
  }
  // Wrapping bold/italic/backticks around the whole line.
  t = t.replace(/^\*\*(.+)\*\*$/, "$1");
  t = t.replace(/^__(.+)__$/, "$1");
  t = t.replace(/^`(.+)`$/, "$1");
  return t.trim();
}

function cleanCell(value: string): string {
  return value
    .trim()
    .replace(/^\*\*(.+)\*\*$/, "$1")
    .replace(/^__(.+)__$/, "$1")
    .replace(/^`(.+)`$/, "$1")
    .trim();
}

function isTableSeparator(cells: string[]): boolean {
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()) || /^:?-+:?$/.test(cell.trim()));
}

function splitStructuredLine(line: string): string[] | null {
  // Tabs first: a TSV row from a spreadsheet or Gemini table.
  if (line.includes("\t")) {
    return line.split("\t").map(cleanCell);
  }
  if (line.includes(FIELD_SEPARATOR)) {
    const tableRow = line.startsWith("|") && line.endsWith("|");
    let parts = line.split(FIELD_SEPARATOR).map(cleanCell);
    if (tableRow) {
      // Markdown tables wrap every row in outer pipes; drop the empty ends.
      parts = parts.slice(1, -1);
    } else {
      // A trailing pipe is ignored rather than producing an extra empty field.
      if (parts.length > 1 && parts[parts.length - 1] === "") parts = parts.slice(0, -1);
      // A leading pipe is only an outer table border when at least two cells follow.
      if (parts.length > 2 && parts[0] === "") parts = parts.slice(1);
    }
    return parts;
  }
  return null;
}

const Q_PREFIX = /^(?:(?:Q|Question)\s*#?\d*\s*[:.\-–)]\s*)(.+)$/i;
const A_PREFIX = /^(?:(?:A|Answer)\s*#?\d*\s*[:.\-–)]\s*)(.+)$/i;
const QA_INLINE = /^(?:(?:Q|Question)\s*#?\d*\s*[:.\-–)]\s*)(.+?)\s+(?:(?:A|Answer)\s*#?\d*\s*[:.\-–)]\s*)(.+)$/i;

function emptyFields(partial: Partial<CardFields> = {}): CardFields {
  return {
    question: partial.question ?? "",
    answer: partial.answer ?? "",
    alternatives: partial.alternatives ?? [],
    source: partial.source ?? "",
    topic: partial.topic ?? "",
  };
}

/** Friendly reasons only: never show format jargon to students. */
function friendlyReasons(fields: CardFields, extra: string[] = []): string[] {
  const mapped = validateCardFields(fields).map((reason) => {
    if (reason === "Question is required.") return "This line needs a question.";
    if (reason === "Answer is required.") return "This line needs an answer.";
    if (reason.includes('cannot contain "|"')) return "Remove the | symbol from this line.";
    return reason;
  });
  return Array.from(new Set([...extra, ...mapped]));
}

/**
 * Parse a pasted block into per-line results plus the list of valid cards.
 *
 * Forgiving on purpose (owner decision 2026-12-28): accepts "q | a" lines,
 * tabs, markdown tables and "Q: ... / A: ..." pairs, strips numbering and
 * bullets, ignores chat text, fences, header rows and table rules, and never
 * guesses a missing answer.
 */
export function parsePaste(input: string): ParseResult {
  const lines: ParsedLine[] = [];
  let sawCard = false;
  let pendingQuestion: { line: number; raw: string; question: string } | null = null;

  const pushError = (lineNo: number, raw: string, fields: CardFields, reasons: string[]) => {
    lines.push({ kind: "error", line: lineNo, raw, reasons, fields });
  };

  const flushPending = () => {
    if (!pendingQuestion) return;
    const fields = emptyFields({ question: pendingQuestion.question });
    pushError(
      pendingQuestion.line,
      pendingQuestion.raw,
      fields,
      friendlyReasons(fields, ["This line needs an answer."]),
    );
    pendingQuestion = null;
  };

  const pushCard = (lineNo: number, raw: string, fields: CardFields) => {
    const reasons = friendlyReasons(fields);
    if (reasons.length > 0) {
      // Avoid duplicate "needs an answer" wording from extra reasons.
      pushError(lineNo, raw, fields, reasons);
      return;
    }
    sawCard = true;
    lines.push({ kind: "card", line: lineNo, raw, fields });
  };

  const rawLines = input.replace(/\r\n?/g, "\n").split("\n");
  rawLines.forEach((raw, index) => {
    const lineNo = index + 1;

    if (raw.trim() === "") {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "blank" });
      return;
    }
    if (isFence(raw)) {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "fence" });
      return;
    }

    const cleaned = stripWrapping(raw)
      // Bold/italic labels like "**Q:** ..." or "**Answer**: ..." are common AI output.
      .replace(/\*\*(Q|Question|A|Answer)(\s*#?\d*)?\s*([:.\-–)])\*\*/gi, "$1$2$3")
      .replace(/\*\*(Q|Question|A|Answer)(\s*#?\d*)?\*\*\s*([:.\-–)])/gi, "$1$2$3")
      .trim();

    // Markdown headings and other prose are chat text.
    if (/^#{1,6}\s/.test(cleaned)) {
      flushPending();
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "chat" });
      return;
    }

    // Inline "Q: ... A: ..." pair.
    const inline = QA_INLINE.exec(cleaned);
    if (inline) {
      flushPending();
      const fields = emptyFields({ question: inline[1].trim(), answer: cleanCell(inline[2]) });
      pushCard(lineNo, raw, fields);
      return;
    }

    // "Q: ..." line starts a pair; the next "A:" line completes it.
    const qMatch = Q_PREFIX.exec(cleaned);
    if (qMatch) {
      flushPending();
      pendingQuestion = { line: lineNo, raw, question: qMatch[1].trim() };
      return;
    }

    // "A: ..." line completes the pending question.
    const aMatch = A_PREFIX.exec(cleaned);
    if (aMatch) {
      const answer = cleanCell(aMatch[1]);
      if (pendingQuestion) {
        const pending = pendingQuestion;
        pendingQuestion = null;
        const fields = emptyFields({ question: pending.question, answer });
        pushCard(pending.line, pending.raw, fields);
      } else {
        const fields = emptyFields({ answer });
        pushError(lineNo, raw, fields, ["This line needs a question."]);
      }
      return;
    }

    const cells = splitStructuredLine(cleaned);
    if (!cells) {
      // No pipe, tab or Q/A shape: conversational text from the AI. Ignore it.
      flushPending();
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "chat" });
      return;
    }

    flushPending();

    if (isTableSeparator(cells)) {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "separator" });
      return;
    }

    if (!sawCard && looksLikeHeader(cells)) {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "header" });
      return;
    }

    const extraReasons: string[] = [];
    if (cells.length > FIELD_NAMES.length) {
      extraReasons.push("This line has too many parts — keep it to question, answer, alternatives, source and topic.");
    }
    const usable = cells.length > FIELD_NAMES.length ? cells.slice(0, FIELD_NAMES.length) : cells;
    const [rawQuestion = "", rawAnswer = "", rawAlternatives = "", rawSource = "", rawTopic = ""] = usable;
    const fields = emptyFields({
      question: cleanCell(rawQuestion),
      answer: cleanCell(rawAnswer),
      alternatives: splitAlternatives(rawAlternatives),
      source: cleanCell(rawSource),
      topic: cleanCell(rawTopic),
    });

    if (cells.length < 2) {
      pushError(lineNo, raw, fields, friendlyReasons(fields, ["This line needs an answer."]));
      return;
    }
    if (extraReasons.length > 0) {
      pushError(lineNo, raw, fields, [...extraReasons, ...friendlyReasons(fields)]);
      return;
    }
    pushCard(lineNo, raw, fields);
  });

  flushPending();

  const cards = lines.filter((l): l is Extract<ParsedLine, { kind: "card" }> => l.kind === "card").map((l) => l.fields);
  const errors = lines.filter((l): l is Extract<ParsedLine, { kind: "error" }> => l.kind === "error");
  return {
    lines,
    cards,
    errors,
    ignoredCount: lines.filter((l) => l.kind === "ignored").length,
  };
}

/** Serialise one card to the export line. */
export function formatCardLine(card: CardFields): string {
  return [
    card.question.trim(),
    card.answer.trim(),
    joinAlternatives(card.alternatives),
    card.source.trim(),
    card.topic.trim(),
  ].join(" | ");
}

export interface ExportResult {
  text: string;
  exportedCount: number;
  excludedPictureCount: number;
}

/**
 * Export cards in paste format. Text cards round-trip; picture cards are
 * excluded with a notice (BUILD_DIRECTIVE §4).
 */
export function exportCards(
  cards: ReadonlyArray<CardFields & { type?: "text" | "picture" }>,
): ExportResult {
  const textCards = cards.filter((c) => (c.type ?? "text") === "text");
  const excludedPictureCount = cards.length - textCards.length;
  const text = textCards
    .map((c) => formatCardLine(c))
    .join("\n");
  return { text, exportedCount: textCards.length, excludedPictureCount };
}

export const PICTURE_EXCLUDED_NOTICE =
  "Picture cards are not included in text exports. Only text cards were exported.";

/**
 * Find questions that appear more than once (normalised). Returns groups of
 * card indices, useful for the "warn on duplicate questions" requirement.
 */
export function findDuplicateGroups<T extends { question: string }>(cards: readonly T[]): number[][] {
  const groups = new Map<string, number[]>();
  cards.forEach((card, index) => {
    const key = questionKey(card.question);
    if (!key) return;
    const list = groups.get(key);
    if (list) list.push(index);
    else groups.set(key, [index]);
  });
  return Array.from(groups.values()).filter((g) => g.length > 1);
}
