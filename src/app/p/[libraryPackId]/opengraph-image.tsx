import { ImageResponse } from "next/og";
import { cache } from "react";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PublicPackData } from "@/backend/core/public-pack";
import { loadPublicPack } from "@/backend/server/public-pack";
import { APP_NAME } from "@/lib/brand";

export const alt = "Study pack preview";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const getPack = cache(async (id: string): Promise<PublicPackData | null> => {
  try {
    return await loadPublicPack(id);
  } catch {
    return null;
  }
});

const getFonts = cache(async () => {
  const dir = path.join(process.cwd(), "public", "fonts");
  const [manosque, chillax] = await Promise.all([
    readFile(path.join(dir, "Manosque-Regular.woff")),
    readFile(path.join(dir, "Chillax-Medium.woff")),
  ]);
  return [
    { name: "Manosque", data: manosque, style: "normal" as const, weight: 400 as const },
    { name: "Chillax", data: chillax, style: "normal" as const, weight: 500 as const },
  ];
});

/**
 * Social preview for /p/{libraryPackId}: pack name, card count and a clean
 * branded image. Hidden or invalid packs get a generic "not found" card so a
 * hidden title can never leak into a preview.
 */
export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ libraryPackId: string }>;
}) {
  const { libraryPackId } = await params;
  const [pack, fonts] = await Promise.all([getPack(libraryPackId), getFonts()]);
  const title = pack ? pack.title : "Pack not found";
  const cardLabel = pack ? `${pack.cardCount} ${pack.cardCount === 1 ? "card" : "cards"}` : "Pack unavailable";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#FDFCFF",
          color: "#19171F",
          padding: "68px",
          fontFamily: "Chillax",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            right: "-90px",
            top: "-90px",
            width: "380px",
            height: "380px",
            borderRadius: "999px",
            background: "#EDE7FF",
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            right: "150px",
            bottom: "-74px",
            width: "200px",
            height: "200px",
            borderRadius: "64px",
            background: "#B9A7F5",
            transform: "rotate(18deg)",
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            right: "128px",
            top: "132px",
            width: "26px",
            height: "26px",
            borderRadius: "999px",
            background: "#C7F36B",
            display: "flex",
          }}
        />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "62px",
                height: "62px",
                borderRadius: "18px 22px 18px 22px",
                background: "#19171F",
                color: "#C7F36B",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "Manosque",
                fontSize: "40px",
              }}
            >
              c
            </div>
            <div style={{ display: "flex", fontSize: "32px", letterSpacing: "-1.2px" }}>
              {APP_NAME.toLowerCase()}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              background: "#C7F36B",
              color: "#19171F",
              borderRadius: "999px",
              padding: "10px 22px",
              fontSize: "21px",
            }}
          >
            {pack ? "Free study pack · No sign-up" : "Unavailable"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", maxWidth: "880px" }}>
          <div
            style={{
              fontFamily: "Manosque",
              fontSize: pack && pack.title.length > 44 ? "68px" : "88px",
              lineHeight: 0.98,
              letterSpacing: "-2.5px",
              maxWidth: "880px",
            }}
          >
            {title}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: "14px", marginTop: "26px" }}>
            <div style={{ display: "flex", fontSize: "34px", color: "#19171F" }}>
              {cardLabel}
            </div>
            {pack?.course ? (
              <div style={{ display: "flex", fontSize: "27px", color: "#5d5869" }}>· {pack.course}</div>
            ) : null}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "23px", color: "#5d5869" }}>
          <div style={{ display: "flex" }}>Study one card at a time. Type the answer. Make it stick.</div>
          <div style={{ display: "flex", width: "18px", height: "18px", borderRadius: "999px", background: "#19171F" }} />
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
