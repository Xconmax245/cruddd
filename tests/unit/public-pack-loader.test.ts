import { describe, expect, it } from "vitest";
import { loadPublicPackWith } from "@/backend/server/public-pack";

type Client = Parameters<typeof loadPublicPackWith>[0];

const LIB_ID = "11111111-1111-4111-8111-111111111111";
const VERSION_ID = "22222222-2222-4222-8222-222222222222";

function fakeClient(opts: {
  libraries: Array<Record<string, unknown>>;
  versions: Record<string, Record<string, unknown>>;
  calls: string[];
}): Client {
  const from = (table: string) => {
    opts.calls.push(table);
    const filters: Record<string, unknown> = {};
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      maybeSingle: async () => {
        if (table === "library_packs") {
          const row =
            opts.libraries.find((r) => r.id === filters.id && r.hidden === filters.hidden) ?? null;
          return { data: row, error: null };
        }
        if (table === "library_versions") {
          const row = opts.versions[String(filters.id)];
          const match = row && row.library_pack_id === filters.library_pack_id ? row : null;
          return { data: match, error: null };
        }
        return { data: null, error: { message: `unexpected table ${table}` } };
      },
    };
    return builder;
  };
  const storage = {
    from: () => ({
      createSignedUrls: async (paths: string[], ttl: number) => ({
        data: paths.map((path) => ({ path, signedUrl: `https://signed.example/${encodeURIComponent(path)}?ttl=${ttl}` })),
        error: null,
      }),
    }),
  };
  return { from, storage } as unknown as Client;
}

function validVersion() {
  return {
    id: VERSION_ID,
    library_pack_id: LIB_ID,
    approved_at: "2026-12-29T10:00:00.000Z",
    snapshot: {
      version: 1,
      pack: { title: "Renal Basics", course: "Physiology", description: "Kidney notes." },
      cards: [
        {
          id: `${LIB_ID}:c1`,
          type: "text",
          question: "Functional unit of the kidney?",
          answer: "Nephron",
          alternatives: [],
          source: "Guyton",
          topic: "Kidney",
          reversible: true,
          image_id: null,
          image_path: null,
        },
        {
          id: `${LIB_ID}:c2`,
          type: "picture",
          question: "What is highlighted?",
          answer: "Nephron",
          alternatives: [],
          source: "",
          topic: "Kidney",
          reversible: false,
          image_id: "img1",
          image_path: "hidden-owner/pic.png",
        },
      ],
      image_paths: { img1: "hidden-owner/pic.png" },
    },
  };
}

describe("public pack server loader", () => {
  it("returns null and reads no version for hidden or pending packs", async () => {
    const calls: string[] = [];
    const hidden = fakeClient({
      libraries: [{ id: LIB_ID, current_version_id: VERSION_ID, hidden: true }],
      versions: { [VERSION_ID]: validVersion() },
      calls,
    });
    expect(await loadPublicPackWith(hidden, LIB_ID)).toBeNull();
    expect(calls).toEqual(["library_packs"]);

    const pendingCalls: string[] = [];
    const pending = fakeClient({
      libraries: [{ id: LIB_ID, current_version_id: null, hidden: false }],
      versions: {},
      calls: pendingCalls,
    });
    expect(await loadPublicPackWith(pending, LIB_ID)).toBeNull();
    expect(pendingCalls).toEqual(["library_packs"]);
  });

  it("reads only library_packs and library_versions for a valid public pack", async () => {
    const calls: string[] = [];
    const client = fakeClient({
      libraries: [{ id: LIB_ID, current_version_id: VERSION_ID, hidden: false }],
      versions: { [VERSION_ID]: validVersion() },
      calls,
    });
    const pack = await loadPublicPackWith(client, LIB_ID, "images");
    expect(pack?.title).toBe("Renal Basics");
    expect(pack?.cardCount).toBe(2);
    // Never touches submissions, private packs, cards, profiles or feedback.
    expect(calls).toEqual(["library_packs", "library_versions"]);

    const serialized = JSON.stringify(pack);
    expect(serialized).not.toContain("hidden-owner/pic.png");
    expect(pack?.cards[1].imageUrl).toContain("https://signed.example/");
  });

  it("returns null for invalid ids without querying", async () => {
    const calls: string[] = [];
    const client = fakeClient({ libraries: [], versions: {}, calls });
    expect(await loadPublicPackWith(client, "not-a-uuid")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("rejects a current version belonging to another library pack", async () => {
    const calls: string[] = [];
    const wrongPackVersion = { ...validVersion(), library_pack_id: "99999999-9999-4999-8999-999999999999" };
    const client = fakeClient({
      libraries: [{ id: LIB_ID, current_version_id: VERSION_ID, hidden: false }],
      versions: { [VERSION_ID]: wrongPackVersion },
      calls,
    });
    expect(await loadPublicPackWith(client, LIB_ID)).toBeNull();
  });
});
