/**
 * Local user preferences (sound, motion, reduced-motion preference).
 * Stored on the device only, these are per-device settings, like the guest packs.
 */

"use client";

import { useSyncExternalStore } from "react";

export type ThemeSetting = "system" | "light" | "dark";

export interface UserSettings {
  /** Play short, soft cues on correct / incorrect answers. */
  sound: boolean;
  /** "system" follows prefers-reduced-motion; "full" always animates; "reduced" always settles. */
  motion: "system" | "full" | "reduced";
  /** "system" follows prefers-color-scheme; "light" / "dark" force a theme. */
  theme: ThemeSetting;
}

const KEY = "crudd.settings.v1";
export const DEFAULT_SETTINGS: UserSettings = { sound: false, motion: "system", theme: "system" };

let cached: UserSettings | null = null;

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function loadSettings(): UserSettings {
  if (cached) return cached;
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = readStorage();
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Partial<UserSettings>;
      cached = {
        sound: obj.sound === true,
        motion: obj.motion === "full" || obj.motion === "reduced" ? obj.motion : "system",
        theme: obj.theme === "light" || obj.theme === "dark" ? obj.theme : "system",
      };
      return cached;
    }
  } catch {
    // Fall through to defaults.
  }
  cached = { ...DEFAULT_SETTINGS };
  return cached;
}

export function saveSettings(next: UserSettings): UserSettings {
  cached = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable, keep in-memory preference.
  }
  try {
    window.dispatchEvent(new Event("crudd:settings"));
  } catch {
    // Event dispatch unavailable.
  }
  return next;
}

/** Resolve the theme preference against the OS setting. */
export function resolveTheme(setting: ThemeSetting = loadSettings().theme): "light" | "dark" {
  if (setting === "dark") return "dark";
  if (setting === "light") return "light";
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)";

function subscribeColorScheme(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(COLOR_SCHEME_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getColorSchemeSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(COLOR_SCHEME_QUERY).matches;
}

function getColorSchemeServerSnapshot(): boolean {
  return false;
}

/** Pure resolver for components that already hold settings and the OS preference. */
export function resolveThemeWithSystem(setting: ThemeSetting, systemDark: boolean): "light" | "dark" {
  if (setting === "dark") return "dark";
  if (setting === "light") return "light";
  return systemDark ? "dark" : "light";
}

/** OS dark-mode preference as reactive state (SSR-safe). */
export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeColorScheme, getColorSchemeSnapshot, getColorSchemeServerSnapshot);
}

/** Whether motion should currently be reduced based on the user setting and the OS. */
export function prefersReducedMotion(setting: UserSettings["motion"] = loadSettings().motion): boolean {
  if (typeof window === "undefined") return false;
  if (setting === "reduced") return true;
  if (setting === "full") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ------------------------------------------------------------------ */
/* Sound cues: tiny WebAudio chimes, no audio files, fail silently.   */
/* ------------------------------------------------------------------ */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

export function playCue(kind: "correct" | "incorrect" | "complete"): void {
  if (!loadSettings().sound) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = kind === "correct" ? [660, 880] : kind === "incorrect" ? [220, 180] : [523, 659, 784];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "incorrect" ? "triangle" : "sine";
    osc.frequency.value = freq;
    const start = now + i * 0.075;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.24);
  });
}
