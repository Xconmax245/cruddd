"use client";

import { useSyncExternalStore } from "react";

/* Minimal typing for the non-standard install prompt event. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface InstallState {
  /** Running as an installed app (standalone display or navigator.standalone). */
  installed: boolean;
  /** A native install prompt is captured and ready to be shown. */
  canPrompt: boolean;
}

const SERVER_STATE: InstallState = { installed: false, canPrompt: false };
let state: InstallState = SERVER_STATE;
let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) return true;
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function setState(next: InstallState) {
  if (next.installed === state.installed && next.canPrompt === state.canPrompt) return;
  state = next;
  emit();
}

function init() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  state = { installed: isStandalone(), canPrompt: false };

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    setState({ ...state, canPrompt: true });
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    setState({ installed: true, canPrompt: false });
  });

  if (typeof window.matchMedia === "function") {
    const query = window.matchMedia("(display-mode: standalone)");
    const sync = (event: MediaQueryListEvent) => {
      if (event.matches) setState({ installed: true, canPrompt: false });
    };
    if (typeof query.addEventListener === "function") query.addEventListener("change", sync);
  }
}

// Capture the prompt as early as the module loads so a deferred event is not missed.
if (typeof window !== "undefined") init();

function subscribe(listener: () => void) {
  init();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): InstallState {
  init();
  return state;
}

function getServerSnapshot(): InstallState {
  return SERVER_STATE;
}

/** Live install state shared by the header button and Settings screen. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Show the browser's native install prompt. Returns false if none is available. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  const prompt = deferredPrompt;
  deferredPrompt = null;
  setState({ ...state, canPrompt: false });
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    return choice.outcome;
  } catch {
    return "unavailable";
  }
}

/** True when the device/browser looks like iOS Safari (no beforeinstallprompt). */
export function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return ios && !/Chrome|CriOS|FxiOS|Edg|OPR/.test(ua);
}
