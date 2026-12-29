import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { PublicPackData } from "@/backend/core/public-pack";
import { loadPublicPack } from "@/backend/server/public-pack";
import { getServerEnv } from "@/backend/server/env";
import { APP_NAME } from "@/lib/brand";
import { PublicPackView } from "@/components/public/public-pack-view";

export const dynamic = "force-dynamic";

const getPack = cache(async (id: string): Promise<PublicPackData | null> => {
  try {
    return await loadPublicPack(id);
  } catch (err) {
    console.error("[public-pack] load failed:", err instanceof Error ? err.message : err);
    return null;
  }
});

function siteBase(): string {
  try {
    return getServerEnv().siteUrl.replace(/\/+$/, "");
  } catch {
    return "http://localhost:3000";
  }
}

function previewDescription(pack: PublicPackData): string {
  if (pack.description) return pack.description;
  const what = `${pack.cardCount} ${pack.cardCount === 1 ? "card" : "cards"}${pack.course ? ` for ${pack.course}` : ""}`;
  return `${what}. Study free — no sign-up needed.`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ libraryPackId: string }>;
}): Promise<Metadata> {
  const { libraryPackId } = await params;
  const pack = await getPack(libraryPackId);

  if (!pack) {
    return {
      title: `Pack not found · ${APP_NAME}`,
      description: "This study pack is unavailable.",
      robots: { index: false, follow: false },
    };
  }

  const description = previewDescription(pack);
  const ogTitle = `${pack.title} · ${pack.cardCount} ${pack.cardCount === 1 ? "card" : "cards"}`;
  const image = `/p/${encodeURIComponent(libraryPackId)}/opengraph-image`;

  return {
    metadataBase: new URL(siteBase()),
    title: `${ogTitle} · ${APP_NAME}`,
    description,
    alternates: { canonical: `/p/${libraryPackId}` },
    openGraph: {
      title: ogTitle,
      description,
      type: "article",
      url: `/p/${libraryPackId}`,
      siteName: APP_NAME,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: `${pack.title} — ${pack.cardCount} cards on ${APP_NAME}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [image],
    },
  };
}

export default async function PublicPackPage({
  params,
}: {
  params: Promise<{ libraryPackId: string }>;
}) {
  const { libraryPackId } = await params;
  const pack = await getPack(libraryPackId);
  if (!pack) notFound();

  return <PublicPackView pack={pack} shareUrl={`${siteBase()}/p/${libraryPackId}`} />;
}
