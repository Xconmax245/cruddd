"use client";

import { useEffect } from "react";
import AOS from "aos";
import { MotionConfig } from "motion/react";
import { AnimateUIProvider } from "@animate-ui/react/provider";
import { ReducedMotionConfig } from "@animate-ui/react/utils/motion";
import { loadSettings, resolveTheme } from "@/lib/settings";

/**
 * Owns both motion systems:
 *  - AOS for scroll-triggered reveals ([data-aos] elements inside every screen)
 *  - Motion's MotionConfig for component-level animation
 *  - Animate UI's provider so every primitive shares the same tempo and tokens
 *
 * AOS is initialised once and then refreshed whenever the route changes or
 * the user flips the in-app motion preference, so elements mounted after
 * navigation still animate in.
 */
export function MotionAndScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    const prefersReduced = () => {
      const current = loadSettings();
      return (
        current.motion === "reduced" ||
        (current.motion === "system" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      );
    };

    const applyMotionAttr = () => {
      document.documentElement.dataset.motion = prefersReduced() ? "reduced" : "full";
    };
    const applyThemeAttr = () => {
      document.documentElement.dataset.theme = resolveTheme(loadSettings().theme);
    };
    applyMotionAttr();
    applyThemeAttr();

    AOS.init({
      duration: 560,
      easing: "ease-out-cubic",
      once: true,
      offset: 40,
      delay: 0,
      mirror: false,
      anchorPlacement: "top-bottom",
      disableMutationObserver: false,
      disable: () => prefersReduced(),
    });
    // Elements rendered before the first paint (the initial route) need one
    // settle pass after init.
    window.setTimeout(() => {
      try {
        AOS.refreshHard();
      } catch {
        // AOS not ready on very old browsers; the CSS fallback keeps content visible.
      }
    }, 0);

    const refreshAos = () => {
      try {
        AOS.refreshHard();
      } catch {
        // ignore
      }
    };

    const onMotionChange = () => {
      applyMotionAttr();
      refreshAos();
    };

    // Settings include both motion and theme preferences, so apply them together.
    const onSettingsChange = () => {
      applyMotionAttr();
      applyThemeAttr();
      refreshAos();
    };

    const onRouteChange = () => {
      applyThemeAttr();
      refreshAos();
    };

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMediaChange = () => onMotionChange();
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onColorSchemeChange = () => applyThemeAttr();
    window.addEventListener("crudd:settings", onSettingsChange);
    window.addEventListener("crudd:route", onRouteChange);
    media.addEventListener("change", onMediaChange);
    colorScheme.addEventListener("change", onColorSchemeChange);

    return () => {
      window.removeEventListener("crudd:settings", onSettingsChange);
      window.removeEventListener("crudd:route", onRouteChange);
      media.removeEventListener("change", onMediaChange);
      colorScheme.removeEventListener("change", onColorSchemeChange);
    };
  }, []);

  return (
    <AnimateUIProvider>
      <MotionConfig reducedMotion="user">
        <ReducedMotionConfig>{children}</ReducedMotionConfig>
      </MotionConfig>
    </AnimateUIProvider>
  );
}
