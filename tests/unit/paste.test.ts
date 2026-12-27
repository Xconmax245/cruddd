import { describe, expect, it } from "vitest";
import {
  AI_PROMPT,
  exportCards,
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

  it("flags bad lines with line number and reason", () => {
    const input = ["Q1 | A1", "missing separator here", " | answer only", "question only |", "Q | A | a | s | t | extra"].join("\n");
    const r = parsePaste(input);
    expect(r.cards).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(r.errors[0].reasons.join(" ")).toMatch(/separator/i);
    expect(r.errors[1].reasons.join(" ")).toMatch(/Question is required/);
    expect(r.errors[2].reasons.join(" ")).toMatch(/Answer is required/);
    expect(r.errors[3].reasons.join(" ")).toMatch(/many/i);
  });

  it("flags missing question and answer on otherwise valid lines", () => {
    const r = parsePaste(" | Nephron | | | \nQ | | | | ");
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0].reasons).toContain("Question is required.");
    expect(r.errors[1].reasons).toContain("Answer is required.");
    // Best-effort fields are returned so the user can fix the line in place.
    expect(r.errors[0].fields.answer).toBe("Nephron");
    expect(r.errors[1].fields.question).toBe("Q");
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

  it("does not silently discard invalid lines", () => {
    const r = parsePaste("Q1 | A1\nbad line\nQ2 | A2");
    expect(r.cards).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
    expect(r.lines.filter((l) => l.kind !== "ignored")).toHaveLength(3);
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
    expect(reparsed.cards).toEqual(cards.map(({ type: _drop, ...rest }) => { void _drop; return rest; }));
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
  it("AI prompt asks for the exact format and alternative accepted answers", () => {
    expect(AI_PROMPT).toBe(
      "Turn my notes into flashcards. Output only lines in this format:\n" +
        "question | answer | other accepted answers separated by ; | source | topic\n" +
        "One fact per card. Answers of 1 to 5 words. In the third field, include any other accepted answers, synonyms, abbreviations, or spelling variants separated by ; whenever they exist; otherwise leave it empty. Never use | inside a field. Use only facts in my notes. Leave unknown fields empty.\n" +
        "Notes: [paste here]",
    );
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
