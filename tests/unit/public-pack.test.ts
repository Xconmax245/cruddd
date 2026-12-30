import { describe, expect, it } from "vitest";
import {
  buildPublicLibraryList,
  buildPublicPack,
  isPublicPackId,
  publicImagePaths,
  type PublicLibraryRow,
  type PublicVersionRow,
} from "../../src/backend/core/public-pack";

const LIB_ID = "11111111-1111-4111-8111-111111111111";
const VERSION_ID = "22222222-2222-4222-8222-222222222222";

const library: PublicLibraryRow = { id: LIB_ID, current_version_id: VERSION_ID, hidden: false };
const version: PublicVersionRow = {
  id: VERSION_ID,
  library_pack_id: LIB_ID,
  approved_at: "2026-12-29T10:00:00.000Z",
  snapshot: {
    version: 1,
    pack: { title: "Upper limb", course: "Anatomy", description: "Brachial plexus and friends." },
    cards: [
      {
        id: `${LIB_ID}:card-1`,
        type: "text",
        question: "Nerve supplying the diaphragm?",
        answer: "Phrenic nerve",
        alternatives: ["Phrenic"],
        source: "Lecture 03",
        topic: "Thorax",
        reversible: true,
        submitted_by: "amina@example.edu.ng",
        owner_email: "amina@example.edu.ng",
      },
      {
        id: `${LIB_ID}:card-2`,
        type: "picture",
        question: "What is highlighted?",
        answer: "Axillary nerve",
        alternatives: [],
        source: "",
        topic: "Upper limb",
        reversible: false,
        image_id: "img-1",
        image_path: "owner-private/picture.png",
      },
    ],
    image_paths: { "img-1": "owner-private/picture.png" },
  },
};

describe("public pack projection", () => {
  it("accepts only UUID-shaped public pack ids", () => {
    expect(isPublicPackId(LIB_ID)).toBe(true);
    expect(isPublicPackId("")).toBe(false);
    expect(isPublicPackId("../admin")).toBe(false);
    expect(isPublicPackId("not-a-uuid")).toBe(false);
  });

  it("rejects hidden packs, missing current versions (pending) and mismatched versions", () => {
    expect(buildPublicPack({ ...library, hidden: true }, version)).toBeNull();
    expect(buildPublicPack(library, version)).not.toBeNull();
    expect(buildPublicPack({ ...library, current_version_id: null }, null)).toBeNull();
    expect(buildPublicPack(library, { ...version, id: "33333333-3333-4333-8333-333333333333" })).toBeNull();
    expect(
      buildPublicPack(library, { ...version, library_pack_id: "44444444-4444-4444-8444-444444444444" }),
    ).toBeNull();
    expect(buildPublicPack(library, null)).toBeNull();
  });

  it("projects only safe pack/card fields and signed image URLs", () => {
    const signed = { "owner-private/picture.png": "https://storage.example/signed?token=abc" };
    const pack = buildPublicPack(library, version, signed);
    expect(pack).not.toBeNull();
    expect(pack?.title).toBe("Upper limb");
    expect(pack?.course).toBe("Anatomy");
    expect(pack?.cardCount).toBe(2);
    expect(pack?.cards[0].alternatives).toEqual(["Phrenic"]);
    expect(pack?.cards[1].imageUrl).toBe("https://storage.example/signed?token=abc");

    const serialized = JSON.stringify(pack);
    expect(serialized).not.toContain("amina@example.edu.ng");
    expect(serialized).not.toContain("owner-private/picture.png");
    expect(serialized).not.toContain("submitted_by");
    expect(serialized).not.toContain("owner_email");
  });

  it("never gives picture cards a raw image path when signing fails", () => {
    const pack = buildPublicPack(library, version, {});
    expect(pack?.cards.find((c) => c.id.endsWith("card-2"))?.imageUrl).toBeNull();
  });

  it("lists only picture-card image paths for signing", () => {
    expect(publicImagePaths(version.snapshot)).toEqual(["owner-private/picture.png"]);
  });
});

describe("public library directory projection", () => {
  const entry = {
    library: { id: LIB_ID, current_version_id: VERSION_ID, hidden: false },
    version,
    updated_at: "2026-12-30T09:00:00.000Z",
  };

  it("projects only safe fields for published, non-hidden packs", () => {
    const result = buildPublicLibraryList([entry]);
    expect(result.total).toBe(1);
    expect(result.library[0]).toMatchObject({
      library_pack_id: LIB_ID,
      title: "Upper limb",
      course: "Anatomy",
      card_count: 2,
      topics: ["Thorax", "Upper limb"],
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("amina@example.edu.ng");
    expect(serialized).not.toContain("owner-private/picture.png");
    expect(serialized).not.toContain("image_paths");
  });

  it("drops hidden packs, pending packs and mismatched versions", () => {
    const hidden = { ...entry, library: { ...entry.library, hidden: true } };
    const pending = { ...entry, library: { ...entry.library, current_version_id: null }, version: null };
    const wrongVersion = { ...entry, version: { ...version, id: "33333333-3333-4333-8333-333333333333" } };
    expect(buildPublicLibraryList([hidden, pending, wrongVersion]).total).toBe(0);
  });

  it("filters by search, course and topic, then paginates", () => {
    const count = (filters: Parameters<typeof buildPublicLibraryList>[1]) =>
      buildPublicLibraryList([entry], filters).total;
    expect(count({ q: "limb" })).toBe(1);
    expect(count({ q: "kidney" })).toBe(0);
    expect(count({ course: "anatomy" })).toBe(1);
    expect(count({ course: "physiology" })).toBe(0);
    expect(count({ topic: "thorax" })).toBe(1);
    expect(count({ topic: "pelvis" })).toBe(0);

    const paged = buildPublicLibraryList([entry], { limit: 1, offset: 1 });
    expect(paged.total).toBe(1);
    expect(paged.library).toEqual([]);
  });
});
