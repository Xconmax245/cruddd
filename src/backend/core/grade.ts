/**
 * Grading, the single shared, tested grading function (BUILD_DIRECTIVE §5).
 *
 * Rules:
 *  - Normalise Unicode (NFKC), lowercase, trim, collapse spaces, unify quote
 *    marks, drop trailing ., ; : ! ?
 *  - Keep meaningful symbols such as + and -
 *  - Exact match against the answer or any alternative. No fuzzy matching:
 *    "ileum" must never match "ilium".
 *
 * The same implementation runs on the client (instant feedback, offline guests)
 * and on the server (authoritative grading for challenges). The SQL migration
 * `crudd_grade` mirrors these rules for RLS-checked run persistence; the
 * TypeScript version is the reference.
 */

import type { CardFields } from "./types";

/** Unicode quote / apostrophe / prime characters unified to ASCII. */
const QUOTE_MAP: Record<string, string> = {
  "\u2018": "'", // left single
  "\u2019": "'", // right single
  "\u201A": "'", // single low-9
  "\u201B": "'", // single high-reversed-9
  "\u2032": "'", // prime
  "\u02BC": "'", // modifier letter apostrophe
  "\u0060": "'", // grave accent
  "\u00B4": "'", // acute accent
  "\u201C": '"', // left double
  "\u201D": '"', // right double
  "\u201E": '"', // double low-9
  "\u201F": '"', // double high-reversed-9
  "\u2033": '"', // double prime
  "\u00AB": '"', // left guillemet
  "\u00BB": '"', // right guillemet
  "\uFF02": '"', // fullwidth quotation mark
  "\uFF07": "'", // fullwidth apostrophe
};

const QUOTE_RE = /[\u2018\u2019\u201A\u201B\u2032\u02BC\u0060\u00B4\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB\uFF02\uFF07]/g;

/** Zero-width and BOM characters that must not survive normalisation. */
const INVISIBLE_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

/** Trailing sentence punctuation that is ignored. Interior punctuation is kept. */
const TRAILING_PUNCT_RE = /[\s.,;:!?]+$/;

/** Dash-like characters unified to ASCII hyphen-minus. */
const DASH_RE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

/**
 * Normalise a typed answer or accepted answer for comparison.
 * Pure, deterministic, locale-independent.
 */
export function normalizeAnswer(input: string): string {
  if (typeof input !== "string") return "";
  let s = input.normalize("NFKC");
  s = s.replace(INVISIBLE_RE, "");
  s = s.replace(QUOTE_RE, (ch) => QUOTE_MAP[ch] ?? ch);
  s = s.replace(DASH_RE, "-");
  // Lowercase after NFKC so decomposed capitals never slip through.
  s = s.toLowerCase();
  // Collapse every run of whitespace (including NBSP and newlines) to one space.
  s = s.replace(/\s+/gu, " ").trim();
  // Drop trailing sentence punctuation (possibly repeated, with spaces before it).
  let previous: string;
  do {
    previous = s;
    s = s.replace(TRAILING_PUNCT_RE, "");
  } while (s !== previous);
  return s.trim();
}

/** Accept an answer if it exactly matches the answer or any alternative after normalisation. */
export function gradeAnswer(typed: string, answer: string, alternatives: readonly string[] = []): boolean {
  const candidate = normalizeAnswer(typed);
  if (candidate === "") return false;
  const accepted = [answer, ...alternatives];
  for (const raw of accepted) {
    if (typeof raw !== "string") continue;
    const target = normalizeAnswer(raw);
    if (target !== "" && candidate === target) return true;
  }
  return false;
}

/** Grade a text card in the requested mode. Reverse mode expects the question text. */
export function gradeCard(
  typed: string,
  card: Pick<CardFields, "question" | "answer" | "alternatives">,
  mode: "normal" | "reverse" = "normal",
): boolean {
  if (mode === "reverse") {
    return gradeAnswer(typed, card.question, []);
  }
  return gradeAnswer(typed, card.answer, card.alternatives);
}

/**
 * Final correctness used for scheduling and scoreboards: an explicit
 * "I was right" override wins over the strict result. Overrides only exist
 * for signed-in runs; challenges are graded on the server with no override.
 */
export function effectiveCorrect(strictCorrect: boolean, overridden: boolean): boolean {
  return strictCorrect || overridden;
}

/** Scoreboard figures must show strict and overridden numbers side by side. */
export function scoreCounts(attempts: ReadonlyArray<{ strict_correct: boolean; overridden: boolean }>): {
  answered: number;
  strict: number;
  overridden: number;
} {
  let strict = 0;
  let overridden = 0;
  for (const a of attempts) {
    if (a.strict_correct) strict += 1;
    if (effectiveCorrect(a.strict_correct, a.overridden)) overridden += 1;
  }
  return { answered: attempts.length, strict, overridden };
}
