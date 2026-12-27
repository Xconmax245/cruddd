import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CRUDD · Active-Recall Flashcards",
    short_name: "CRUDD",
    description:
      "Quick active-recall flashcards for Imperviax Department students. Built to stay fast, sharp, and offline-ready.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fdfcff",
    theme_color: "#fdfcff",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
