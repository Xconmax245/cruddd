"use client";

import { lagosDateOf } from "@/backend/core/dates";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "8:42 pm" style time in the device's locale. */
export function formatTime(iso: string | number | Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "12 Mar 2026" style date. */
export function formatDate(iso: string | number | Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShortDate(iso: string | number | Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Relative "2h ago" / "yesterday" in local terms. */
export function timeAgo(iso: string | number | Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return formatShortDate(iso);
}

/** 1:05 or 0:42 from milliseconds. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** "Lagos time", the app's canonical day. */
export function todayLagos(): string {
  return lagosDateOf(Date.now());
}

export function isoDateToDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function dateToIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function weekdayName(iso: string): string {
  return DAYS[isoDateToDate(iso).getUTCDay()] ?? "";
}

export function weekdayShortFromIso(iso: string): string {
  return DAYS_SHORT[isoDateToDate(iso).getUTCDay()] ?? "";
}

export function monthLabel(iso: string): string {
  return MONTHS[isoDateToDate(iso).getUTCMonth()] ?? "";
}

/** Greeting appropriate to the Lagos-time hour. */
export function greetingForNow(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hour12: false }).format(new Date()),
  );
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Contextual performance message (UI_AND_MOTION_DIRECTIVE §5.6). */
export function resultMessage(accuracy: number, total: number): string {
  if (total === 0) return "Nothing answered yet.";
  if (accuracy >= 0.95) return "Okay, professor.";
  if (accuracy >= 0.8) return "You're cooking.";
  if (accuracy >= 0.6) return "Not bad. Not bad at all.";
  if (accuracy >= 0.4) return "We found a few things to revisit.";
  if (accuracy > 0) return "Your mistakes have been collected.";
  return "Respectfully, revise this.";
}
