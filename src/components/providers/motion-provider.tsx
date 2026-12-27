"use client";

import { useEffect } from "react";
import AOS from "aos";
import { MotionConfig } from "framer-motion";
import { loadSettings, resolveTheme } from "@/lib/settings";

export function MotionAndScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    const applyMotionAttr = () => {
      const current = loadSettings();
      const reduced =
        current.motion === "reduced" ||
        (current.motion === "system" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      document.documentElement.dataset.motion = reduced ? "reduced" : "full";
    };
    const applyThemeAttr = () => {
      document.documentElement.dataset.theme = resolveTheme(loadSettings().theme);
    };
    applyMotionAttr();
    applyThemeAttr();

    const prefersReduced = () =>
      loadSettings().motion === "reduced" ||
      (loadSettings().motion === "system" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    AOS.init({
      duration: prefersReduced() ? 0 : 480,
      easing: "ease-out-cubic",
      once: true,
      offset: 28,
      disable: () => prefersReduced(),
    });

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMediaChange = () => {
      applyMotionAttr();
      AOS.refreshHard();
    };
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onColorSchemeChange = () => {
      applyThemeAttr();
    };
    const onSettingsChange = () => {
      applyMotionAttr();
      applyThemeAttr();
    };
    media.addEventListener("change", onMediaChange);
    colorScheme.addEventListener("change", onColorSchemeChange);
    window.addEventListener("crudd:settings", onSettingsChange);
    return () => {
      media.removeEventListener("change", onMediaChange);
      colorScheme.removeEventListener("change", onColorSchemeChange);
      window.removeEventListener("crudd:settings", onSettingsChange);
    };
  }, []);

  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
