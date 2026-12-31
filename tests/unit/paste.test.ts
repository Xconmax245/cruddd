import { describe, expect, it } from "vitest";
import {
  AI_PROMPT,
  answerWordCount,
  exportCards,
  isLongAnswer,
  findDuplicateGroups,
  formatCardLine,
  HEADER_ROW,
  parsePaste,
  questionKey,
  validateCardFields,
} from "@/backend/core/paste";

const LINE = "What is the functional unit of the kidney? | Nephron | Renal tubule; nephronic unit | Renal physiology | Kidney";

describe("parsePaste", () => {
  it("parses a full 5-field line", () => {
    const r = parsePaste(LINE);
    expect(r.errors).toHaveLength(0);
    expect(r.cards).toEqual([
      {
        question: "What is the functional unit of the kidney?",
        answer: "Nephron",
        alternatives: ["Renal tubule", "nephronic unit"],
        source: "Renal physiology",
        topic: "Kidney",
      },
    ]);
  });

  it("allows empty optional fields", () => {
    const r = parsePaste("Q1 | A1\nQ2 | A2 | | source only | \nQ3 | A3 |  |  | topic");
    expect(r.errors).toHaveLength(0);
    expect(r.cards[0]).toEqual({ question: "Q1", answer: "A1", alternatives: [], source: "", topic: "" });
    expect(r.cards[1].source).toBe("source only");
    expect(r.cards[1].topic).toBe("");
    expect(r.cards[2].alternatives).toEqual([]);
    expect(r.cards[2].source).toBe("");
    expect(r.cards[2].topic).toBe("topic");
  });

  it("ignores blank lines, code fences and a header row", () => {
    const input = ["```", HEADER_ROW, "", "Q1 | A1 | | | ", "   ", "```", "Q2 | A2"].join("\n");
    const r = parsePaste(input);
    expect(r.cards).toHaveLength(2);
    expect(r.errors).toHaveLength(0);
    expect(r.ignoredCount).toBe(5);
    const ignored = r.lines.filter((l) => l.kind === "ignored").map((l) => l.reason);
    expect(ignored).toEqual(["fence", "header", "blank", "blank", "fence"]);
  });

  it("only ignores a header row before the first card", () => {
    // A header shape that appears after cards is a legitimate card, not a header.
    const r = parsePaste("Q1 | A1\nquestion | answer\nheading | answer | alt | src | topic");
    expect(r.cards).toHaveLength(3);
    expect(r.ignoredCount).toBe(0);
    // The same rows at the top are ignored as header lines.
    const h = parsePaste(`${HEADER_ROW}\nquestion | answer\nQ1 | A1`);
    expect(h.cards).toHaveLength(1);
    expect(h.lines.filter((l) => l.kind === "ignored")).toHaveLength(2);
  });

  it("flags structured lines with friendly reasons", () => {
    const input = ["Q1 | A1", "question only |", "| answer only", "Q | A | a | s | t | extra"].join("\n");
    const r = parsePaste(input);
    expect(r.cards).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4]);
    expect(r.errors[0].reasons.join(" ")).toMatch(/needs an answer/i);
    expect(r.errors[1].reasons.join(" ")).toMatch(/needs a question/i);
    expect(r.errors[2].reasons.join(" ")).toMatch(/too many parts/i);
    // Friendly wording: no format jargon in the reasons.
    expect(r.errors.flatMap((e) => e.reasons).join(" ")).not.toMatch(/separator|field|\|/i);
  });

  it("never guesses a missing answer", () => {
    const r = parsePaste("Q: Which muscle abducts the arm?\nQ: What is 2 + 2?\nA: 4");
    expect(r.cards).toHaveLength(1);
    expect(r.cards[0]).toMatchObject({ question: "What is 2 + 2?", answer: "4" });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].line).toBe(1);
    expect(r.errors[0].fields.question).toBe("Which muscle abducts the arm?");
    expect(r.errors[0].fields.answer).toBe("");
  });

  it("accepts markdown tables, chat text, fences and headers", () => {
    const input = [
      "Here are your flashcards:",
      "",
      "```markdown",
      "| Question | Answer | Other answers | Source | Topic |",
      "| --- | --- | --- | --- | --- |",
      "| What is the functional unit of the kidney? | Nephron | Renal tubule; nephronic unit | Renal physiology | Kidney |",
      "| Which nerve supplies the diaphragm? | Phrenic nerve | C3-C5 | Gross anatomy | Thorax |",
      "```",
      "Let me know if you want more cards!",
    ].join("\n");
    const r = parsePaste(input);
    expect(r.errors).toHaveLength(0);
    expect(r.cards).toHaveLength(2);
    expect(r.cards[0].answer).toBe("Nephron");
    expect(r.cards[0].alternatives).toEqual(["Renal tubule", "nephronic unit"]);
    expect(r.cards[1]).toMatchObject({ question: "Which nerve supplies the diaphragm?", answer: "Phrenic nerve" });
    const reasons = r.lines.filter((l) => l.kind === "ignored").map((l) => l.reason);
    expect(reasons).toContain("chat");
    expect(reasons).toContain("header");
    expect(reasons).toContain("separator");
  });

  it("accepts tabs and strips numbering and bullets", () => {
    const input = [
      "What is ATP?\tAdenosine triphosphate\t\tBiochemistry\tEnergy",
      "- 1. What is the pH of blood? | 7.4 | | Physiology",
      "2) Which organ produces insulin? | Pancreas",
    ].join("\n");
    const r = parsePaste(input);
    expect(r.errors).toHaveLength(0);
    expect(r.cards).toHaveLength(3);
    expect(r.cards[0]).toMatchObject({ question: "What is ATP?", answer: "Adenosine triphosphate", topic: "Energy" });
    expect(r.cards[1].question).toBe("What is the pH of blood?");
    expect(r.cards[2].question).toBe("Which organ produces insulin?");
  });

  it("accepts Q/A pairs on separate lines and on one line", () => {
    const input = [
      "1. Q: What is the powerhouse of the cell?",
      "   A: Mitochondria",
      "2) Q: What is the pH of arterial blood? A: 7.4",
      "Question: Which vitamin prevents scurvy?",
      "Answer: Vitamin C",
      "- **Q:** Which blood cells carry oxygen?",
      "  **A:** Red blood cells",
    ].join("\n");
    const r = parsePaste(input);
    expect(r.errors).toHaveLength(0);
    expect(r.cards).toHaveLength(4);
    expect(r.cards[0]).toMatchObject({ question: "What is the powerhouse of the cell?", answer: "Mitochondria" });
    expect(r.cards[1]).toMatchObject({ question: "What is the pH of arterial blood?", answer: "7.4" });
    expect(r.cards[2]).toMatchObject({ question: "Which vitamin prevents scurvy?", answer: "Vitamin C" });
    expect(r.cards[3]).toMatchObject({ question: "Which blood cells carry oxygen?", answer: "Red blood cells" });
  });

  it("does not silently discard invalid structured lines", () => {
    const r = parsePaste("Q1 | A1\nQ2 |\nQ3 | A3");
    expect(r.cards).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
    expect(r.lines.filter((l) => l.kind !== "ignored")).toHaveLength(3);
  });

  it("flags over-limit fields", () => {
    const longQ = "q".repeat(501);
    const longA = "a".repeat(121);
    const r = parsePaste(`${longQ} | ok\nQ | ${longA}\nQ | A | ${Array.from({ length: 11 }, (_, i) => "x" + i).join("; ")}`);
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0].reasons.join(" ")).toMatch(/500 characters/);
    expect(r.errors[1].reasons.join(" ")).toMatch(/120 characters/);
    expect(r.errors[2].reasons.join(" ")).toMatch(/at most 10/);
  });

  it("trims whitespace around fields and alternatives and drops empty alternatives", () => {
    const r = parsePaste("  Q  |  A  |  a1 ;; a2 ;  |  src  |  topic  ");
    expect(r.cards[0]).toEqual({
      question: "Q",
      answer: "A",
      alternatives: ["a1", "a2"],
      source: "src",
      topic: "topic",
    });
  });
});

describe("export round-trip", () => {
  it("exporting then importing reproduces text cards", () => {
    const cards = [
      { question: "Q1", answer: "A1", alternatives: ["a", "b"], source: "S", topic: "T", type: "text" as const },
      { question: "Q 2?", answer: "A 2", alternatives: [], source: "", topic: "", type: "text" as const },
      { question: "Q3", answer: "A3", alternatives: ["x"], source: "book", topic: "", type: "text" as const },
    ];
    const exported = exportCards(cards);
    expect(exported.exportedCount).toBe(3);
    expect(exported.excludedPictureCount).toBe(0);
    const reparsed = parsePaste(exported.text);
    expect(reparsed.errors).toHaveLength(0);
    expect(reparsed.cards).toEqual(
      cards.map(({ type: _drop, ...rest }) => {
        void _drop;
        return rest;
      }),
    );
  });

  it("excludes picture cards with a notice", () => {
    const exported = exportCards([
      { question: "Q", answer: "A", alternatives: [], source: "", topic: "", type: "text" },
      { question: "Label", answer: "Heart", alternatives: [], source: "", topic: "", type: "picture" },
    ]);
    expect(exported.exportedCount).toBe(1);
    expect(exported.excludedPictureCount).toBe(1);
    expect(exported.text.split("\n")).toHaveLength(1);
  });

  it("formats a card in the exact 5-field order", () => {
    expect(formatCardLine({ question: "Q", answer: "A", alternatives: ["a", "b"], source: "S", topic: "T" })).toBe("Q | A | a; b | S | T");
  });
});

describe("validateCardFields", () => {
  it("rejects pipe characters because they break the format", () => {
    const reasons = validateCardFields({ question: "a | b", answer: "c", alternatives: [], source: "", topic: "" });
    expect(reasons.join(" ")).toMatch(/\|/);
  });
});

describe("helpers", () => {
  it("AI prompt asks for the short one-code-block format", () => {
    expect(AI_PROMPT).toBe(
      "Make flashcards from the notes I attach or send next. If I haven't sent them, ask for them. Reply only with one card per line:\n" +
        "question | answer | other accepted answers separated by ; | source | topic\n" +
        "Answers must be short term-style recall: 1 to 4 words at most (a name, term, number, list or short value), never a full sentence, clause or definition copied from my notes. If a fact only exists as a sentence, split it into separate cards so each answer stays a short term, and put synonyms, abbreviations or spelling variants in the other accepted answers field.\n" +
        "Do not trade answer length for weak questions: every question must be exam-grade, testing mechanisms, distinctions, exceptions, values and applications straight from my notes, and must stay rigorous and difficult even though the answer is short. One fact per card, only facts from my notes, inside one code block.\n" +
        "Make every question and answer clear enough to study in both directions: normal mode shows the question and asks for the answer; reverse mode shows the answer and asks for the question. Do not add extra fields or commentary.",
    );
  });

  it("flags answers longer than 4 words as a soft warning", () => {
    expect(answerWordCount("Polyhydroxy aldehydes or ketones")).toBe(4);
    expect(isLongAnswer("Polyhydroxy aldehydes or ketones")).toBe(false);
    expect(isLongAnswer("Carbon, hydrogen and oxygen")).toBe(false);
    expect(isLongAnswer("Sodium-potassium ATPase pump")).toBe(false);
    expect(isLongAnswer("They lack mitochondria and depend on glycolysis for ATP")).toBe(true);
    expect(answerWordCount("   ")).toBe(0);
    expect(isLongAnswer("")).toBe(false);
  });

  it("detects duplicate questions in the same pack", () => {
    const groups = findDuplicateGroups([
      { question: "What is the kidney's unit?" },
      { question: "Other" },
      { question: "What is the kidney’s unit" },
    ]);
    expect(groups).toEqual([[0, 2]]);
    expect(questionKey("  Same? ")).toBe("same");
  });
});
