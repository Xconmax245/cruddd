import { describe, expect, it } from "vitest";
import {
  AI_GUIDE_KEY,
  AI_GUIDE_LEGACY_KEY,
  readAiGuideSeen,
  shouldAutoOpenAiGuide,
} from "../../src/lib/ai-guide";

function fakeStorage(entries: Record<string, string>): Pick<Storage, "getItem"> {
  return { getItem: (key: string) => entries[key] ?? null };
}

describe("AI cards guide auto-open", () => {
  it("opens only for a hydrated user with no packs who has not seen it", () => {
    expect(shouldAutoOpenAiGuide({ hydrated: true, packCount: 0, seen: false })).toBe(true);
    expect(shouldAutoOpenAiGuide({ hydrated: false, packCount: 0, seen: false })).toBe(false);
    expect(shouldAutoOpenAiGuide({ hydrated: true, packCount: 1, seen: false })).toBe(false);
    expect(shouldAutoOpenAiGuide({ hydrated: true, packCount: 0, seen: true })).toBe(false);
  });
});

describe("AI cards guide seen flag", () => {
  it("is unseen with empty storage", () => {
    expect(readAiGuideSeen(fakeStorage({}))).toBe(false);
  });

  it("stays seen after any dismissal", () => {
    expect(readAiGuideSeen(fakeStorage({ [AI_GUIDE_KEY]: "1" }))).toBe(true);
  });

  it("treats users who saw the old inline guide as already seen", () => {
    expect(readAiGuideSeen(fakeStorage({ [AI_GUIDE_LEGACY_KEY]: "1" }))).toBe(true);
  });

  it("never nags when storage is unavailable", () => {
    expect(readAiGuideSeen(null)).toBe(true);
    expect(
      readAiGuideSeen({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe(true);
  });

  it("only counts the exact stored value", () => {
    expect(readAiGuideSeen(fakeStorage({ [AI_GUIDE_KEY]: "yes" }))).toBe(false);
  });
});
