import { describe, expect, it } from "vitest";
import { gradeAnswer, gradeCard, normalizeAnswer, scoreCounts } from "@/backend/core/grade";

describe("normalizeAnswer", () => {
  it("lowercases, trims and collapses spaces", () => {
    expect(normalizeAnswer("  Left   VENTRICLE  ")).toBe("left ventricle");
  });

  it("normalises Unicode (NFKC) and fullwidth characters", () => {
    expect(normalizeAnswer("Ｎｅｐｈｒｏｎ")).toBe("nephron");
    expect(normalizeAnswer("a\u00A0b")).toBe("a b");
  });

  it("unifies curly quotes and primes", () => {
    expect(normalizeAnswer("\u201Ccardiac\u201D output")).toBe('"cardiac" output');
    expect(normalizeAnswer("woman\u2019s urine")).toBe("woman's urine");
    expect(normalizeAnswer("virchow\u2019 s triad")).toBe("virchow' s triad");
  });

  it("drops trailing sentence punctuation only", () => {
    expect(normalizeAnswer("nephron.")).toBe("nephron");
    expect(normalizeAnswer("nephron!")).toBe("nephron");
    expect(normalizeAnswer("nephron ?")).toBe("nephron");
    expect(normalizeAnswer("nephron,,,;;")).toBe("nephron");
    expect(normalizeAnswer("nephron :")).toBe("nephron");
  });

  it("keeps interior punctuation and meaningful symbols", () => {
    expect(normalizeAnswer("Na+")).toBe("na+");
    expect(normalizeAnswer("Ca2+")).toBe("ca2+");
    expect(normalizeAnswer("Cl-")).toBe("cl-");
    expect(normalizeAnswer("pH 7.4")).toBe("ph 7.4");
    expect(normalizeAnswer("H+ - K+")).toBe("h+ - k+");
  });

  it("treats an empty or blank string as empty", () => {
    expect(normalizeAnswer("")).toBe("");
    expect(normalizeAnswer("   ")).toBe("");
    expect(normalizeAnswer("...??")).toBe("");
  });
});

describe("gradeAnswer", () => {
  it("accepts the exact answer and any alternative", () => {
    expect(gradeAnswer("Nephron", "Nephron", [])).toBe(true);
    expect(gradeAnswer("nephron", "Nephron", ["renal tubule"])).toBe(true);
    expect(gradeAnswer("Renal  Tubule.", "Nephron", ["renal tubule"])).toBe(true);
  });

  it("handles case, spaces and punctuation", () => {
    expect(gradeAnswer("  NEPHRON!! ", "nephron", [])).toBe(true);
    expect(gradeAnswer("left ventricle.", "Left Ventricle", [])).toBe(true);
  });

  it("is exact on symbols: + and - must match", () => {
    expect(gradeAnswer("Na+", "Na+", [])).toBe(true);
    expect(gradeAnswer("Na", "Na+", [])).toBe(false);
    expect(gradeAnswer("Ca2", "Ca2+", [])).toBe(false);
    expect(gradeAnswer("Cl-", "Cl-", [])).toBe(true);
    expect(gradeAnswer("Cl", "Cl-", [])).toBe(false);
    expect(gradeAnswer("K", "Na+", [])).toBe(false);
  });

  it("never fuzzy-matches near-miss words", () => {
    expect(gradeAnswer("ileum", "ilium", [])).toBe(false);
    expect(gradeAnswer("ilium", "ileum", [])).toBe(false);
    expect(gradeAnswer("nephrons", "nephron", [])).toBe(false);
    expect(gradeAnswer("nephron", "nephrons", [])).toBe(false);
    expect(gradeAnswer("car", "card", [])).toBe(false);
    expect(gradeAnswer("meter", "metre", [])).toBe(false);
  });

  it("rejects blank answers even when the answer is blank", () => {
    expect(gradeAnswer("", "nephron", ["renal tubule"])).toBe(false);
    expect(gradeAnswer("   ", "nephron", [])).toBe(false);
    expect(gradeAnswer(".", "", [])).toBe(false);
  });

  it("ignores blank alternatives", () => {
    expect(gradeAnswer("x", "a", ["", "  ", "x"])).toBe(true);
    expect(gradeAnswer("x", "a", ["", "  "])).toBe(false);
  });

  it("supports reverse-mode grading against the question text", () => {
    const card = { question: "What is the functional unit of the kidney?", answer: "Nephron", alternatives: [] };
    expect(gradeCard("What is the functional unit of the kidney", card, "reverse")).toBe(true);
    expect(gradeCard("what is the functional unit of the kidney.", card, "reverse")).toBe(true);
    expect(gradeCard("Nephron", card, "reverse")).toBe(false);
    expect(gradeCard("What is the functional unit of the kidney", card, "normal")).toBe(false);
  });
});

describe("scoreCounts", () => {
  it("shows strict and overridden figures side by side", () => {
    const counts = scoreCounts([
      { strict_correct: true, overridden: false },
      { strict_correct: false, overridden: true },
      { strict_correct: false, overridden: false },
    ]);
    expect(counts).toEqual({ answered: 3, strict: 1, overridden: 2 });
  });
});
