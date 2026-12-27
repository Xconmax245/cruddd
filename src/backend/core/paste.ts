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

/** The exact copy button prompt required by BUILD_DIRECTIVE §4. */
export const AI_PROMPT =
  "Turn my notes into flashcards. Output only lines in this format:\n" +
  "question | answer | other accepted answers separated by ; | source | topic\n" +
  "One fact per card. Answers of 1 to 5 words. In the third field, include any other accepted answers, synonyms, abbreviations, or spelling variants separated by ; whenever they exist; otherwise leave it empty. Never use | inside a field. Use only facts in my notes. Leave unknown fields empty.\n" +
  "Notes: [paste here]";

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
      reason: "blank" | "fence" | "header";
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

/** Parse a pasted block into per-line results plus the list of valid cards. */
export function parsePaste(input: string): ParseResult {
  const lines: ParsedLine[] = [];
  let sawCard = false;

  const rawLines = input.replace(/\r\n?/g, "\n").split("\n");
  rawLines.forEach((raw, index) => {
    const lineNo = index + 1;
    const trimmed = raw.trim();

    if (trimmed === "") {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "blank" });
      return;
    }
    if (isFence(raw)) {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "fence" });
      return;
    }

    const parts = raw.split(FIELD_SEPARATOR);
    if (!sawCard && looksLikeHeader(parts)) {
      lines.push({ kind: "ignored", line: lineNo, raw, reason: "header" });
      return;
    }

    const reasons: string[] = [];
    if (parts.length < 2) {
      reasons.push('Missing separators: use "question | answer | alternatives | source | topic".');
    } else if (parts.length > FIELD_NAMES.length) {
      reasons.push(`Too many "|" separators (${parts.length - 1}); a line has at most ${FIELD_NAMES.length} fields. Never use "|" inside a field.`);
    }

    const [rawQuestion = "", rawAnswer = "", rawAlternatives = "", rawSource = "", rawTopic = ""] = parts;
    const fields: CardFields = {
      question: rawQuestion.trim(),
      answer: rawAnswer.trim(),
      alternatives: splitAlternatives(rawAlternatives),
      source: rawSource.trim(),
      topic: rawTopic.trim(),
    };

    if (parts.length >= 2 && parts.length <= FIELD_NAMES.length) {
      reasons.push(...validateCardFields(fields));
    } else {
      // Still surface missing question/answer alongside the structural error.
      if (parts.length === 1 && !fields.question) reasons.push("Question is required.");
      if (!fields.answer && parts.length === 1) reasons.push("Answer is required.");
    }

    if (reasons.length > 0) {
      lines.push({ kind: "error", line: lineNo, raw, reasons, fields });
      return;
    }
    sawCard = true;
    lines.push({ kind: "card", line: lineNo, raw, fields });
  });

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
