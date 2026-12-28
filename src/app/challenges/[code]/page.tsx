"use client";

import { useParams } from "next/navigation";
import { CruddApp } from "@/app/page";

/**
 * Shared challenge links: /challenges/<code>.
 * Opens the app straight on the challenge landing screen for that code.
 */
export default function ChallengeLinkPage() {
  const params = useParams<{ code: string }>();
  const raw = params?.code;
  const code = Array.isArray(raw) ? raw[0] : typeof raw === "string" ? decodeURIComponent(raw) : "";
  return <CruddApp key={code} initialChallengeCode={code} />;
}
