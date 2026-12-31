import type { Metadata, Viewport } from "next";
import { MotionAndScrollProvider } from "@/components/providers/motion-provider";
import { SensoryProvider } from "@/components/providers/sensory-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "CRUDD · Active-Recall Flashcards",
  description:
    "Quick active-recall flashcards for Imperviax Department students. Built to stay fast, sharp, and offline-ready.",
  appleWebApp: {
    capable: true,
    title: "CRUDD",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "512x512", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fdfcff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
  width: "device-width",
  initialScale: 1,
};

// Applies the stored theme before first paint so dark mode never flashes light.
const THEME_BOOT_SCRIPT = `(function(){try{var raw=localStorage.getItem("crudd.settings.v1");var s=raw?JSON.parse(raw):null;var t=s&&s.theme;var dark=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=dark?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        {/* Runs synchronously before first paint so the stored theme never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-cloud font-sans text-ink antialiased selection:bg-lavender selection:text-ink">
        <SensoryProvider>
          <MotionAndScrollProvider>{children}</MotionAndScrollProvider>
        </SensoryProvider>
      </body>
    </html>
  );
}
