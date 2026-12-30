/**
 * Grading, the single shared, tested grading function (BUILD_DIRECTIVE §5).
 *
 * Rules:
 *  - Normalise Unicode (NFKC), lowercase, trim, collapse spaces, unify quote
 *    marks, drop trailing ., ; : ! ?
 *  - Keep meaningful symbols such as + and -
 *  - Exact match against the answer or any alternative.
 *  - Owner-requested autocorrect (2026-12-27): accept a close match when at
 *    least 94% of the normalised text matches (Levenshtein similarity), and
 *    accept clear single-word variants such as ulna/ulnar or nephron/nephrons.
 *    Dangerous near-misses like "ileum"/"ilium" stay wrong; answers with
 *    numbers or meaningful symbols (+, -, decimals) still require an exact
 *    match.
 *  - Owner-requested sentence forgiveness (2026-12-30): when one side is a
 *    full sentence (3+ words) and the other is a meaningful whole-word phrase
 *    (4+ letters, not a common stopword) inside it, accept it. For example a
 *    long AI-written answer containing "polyhydroxyl" accepts the typed
 *    "polyhydroxyl", and a pasted sentence containing the short card answer
 *    is accepted too. Numbers and meaningful symbols still require an exact
 *    match.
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

/** Minimum Levenshtein similarity for typo-tolerant grading. */
export const FUZZY_MATCH_THRESHOLD = 0.94;

const FUZZY_TEXT_RE = /^[a-z' ]+$/;
const FUZZY_WORD_RE = /^[a-z]+$/;

/** Levenshtein edit distance between two normalised strings. */
function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length];
}

/**
 * True when two normalised answers differ only by a small typo or a clear
 * word-form variant. Symbols, numbers and punctuation are never fuzzed.
 */
function isCloseMatch(candidate: string, target: string): boolean {
  if (!FUZZY_TEXT_RE.test(candidate) || !FUZZY_TEXT_RE.test(target)) return false;
  const longer = Math.max(candidate.length, target.length);
  if (longer === 0) return false;
  const similarity = 1 - levenshteinDistance(candidate, target) / longer;
  if (similarity >= FUZZY_MATCH_THRESHOLD) return true;
  // Short medical words often differ only by an adjective/noun suffix:
  // ulna/ulnar, nephron/nephrons. Only single words of 4+ letters, and the
  // shorter word must form at least 75% of the longer one (so "car" stays
  // wrong for "card" and a partial question never passes).
  if (FUZZY_WORD_RE.test(candidate) && FUZZY_WORD_RE.test(target)) {
    const shorter = candidate.length <= target.length ? candidate : target;
    const longerWord = shorter === candidate ? target : candidate;
    if (
      shorter.length >= 4 &&
      shorter.length * 4 >= longerWord.length * 3 &&
      longerWord.startsWith(shorter)
    ) {
      return true;
    }
  }
  return false;
}

const SENTENCE_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "are", "was", "were",
  "has", "have", "had", "not", "but", "you", "your", "can", "may", "also", "which",
  "what", "when", "where", "who", "how", "all", "any", "each", "more", "most", "some",
  "such", "than", "then", "they", "them", "their", "there", "these", "those", "will",
  "would", "should", "could", "about", "after", "before", "between", "during", "under",
  "over", "only", "very", "just", "like", "used", "using", "called", "known", "its",
  "it's", "is", "of", "to", "in", "on", "at", "by", "as", "or", "if", "be", "do",
  "does", "did", "an", "a",
]);

function plainPhrase(text: string): string {
  return text.replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Accept a meaningful phrase that appears whole inside a longer sentence (or
 * the other way round). Keeps numbers and meaningful symbols strict.
 */
function isSentenceMatch(candidate: string, target: string): boolean {
  if (!candidate || !target || candidate === target) return false;
  if (/[0-9+-]/.test(candidate) || /[0-9+-]/.test(target)) return false;
  const a = plainPhrase(candidate);
  const b = plainPhrase(target);
  if (!a || !b) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.length < 4) return false;
  if (!shorter.includes(" ") && SENTENCE_STOPWORDS.has(shorter)) return false;
  if (longer.split(" ").length < 3) return false;
  return ` ${longer} `.includes(` ${shorter} `);
}

/** Accept an answer if it exactly matches the answer or any alternative after normalisation. */
export function gradeAnswer(typed: string, answer: string, alternatives: readonly string[] = []): boolean {
  const candidate = normalizeAnswer(typed);
  if (candidate === "") return false;
  const accepted = [answer, ...alternatives];
  for (const raw of accepted) {
    if (typeof raw !== "string") continue;
    const target = normalizeAnswer(raw);
    if (target !== "" && (candidate === target || isCloseMatch(candidate, target) || isSentenceMatch(candidate, target))) return true;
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
