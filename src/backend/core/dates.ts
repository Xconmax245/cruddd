/**
 * Date helpers pinned to Africa/Lagos (BUILD_DIRECTIVE §6: streak calendar and
 * spaced scheduling use Lagos dates and the time answered).
 *
 * Nigeria observes WAT (UTC+1) all year with no daylight saving, so a fixed
 * +60 minute offset is exact. We still express it with Intl where available so
 * the intent is explicit and testable.
 */

export const LAGOS_TIME_ZONE = "Africa/Lagos";
const LAGOS_OFFSET_MINUTES = 60;
const LAGOS_OFFSET_MS = LAGOS_OFFSET_MINUTES * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A calendar date in Lagos as an ISO `YYYY-MM-DD` string. */
export type IsoDate = string;

function parseInstant(value: Date | string | number): Date {
  if (value instanceof Date) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return d;
}

/** Validate `YYYY-MM-DD` and that it names a real calendar day. */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Lagos calendar date (`YYYY-MM-DD`) for an instant. */
export function lagosDateOf(instant: Date | string | number): IsoDate {
  const d = parseInstant(instant);
  const shifted = new Date(d.getTime() + LAGOS_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parse a Lagos calendar date into a UTC-midnight Date suitable for day arithmetic. */
function dateToUtcMidnight(date: IsoDate): Date {
  if (!isIsoDate(date)) throw new RangeError(`Invalid ISO date: ${date}`);
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function utcMidnightToIso(d: Date): IsoDate {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Add (or subtract) whole days to a Lagos calendar date. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const base = dateToUtcMidnight(date);
  return utcMidnightToIso(new Date(base.getTime() + days * DAY_MS));
}

/** Signed whole-day difference `to - from`. */
export function diffDays(from: IsoDate, to: IsoDate): number {
  const a = dateToUtcMidnight(from).getTime();
  const b = dateToUtcMidnight(to).getTime();
  return Math.round((b - a) / DAY_MS);
}

/** Convert an instant to the UTC-midnight Date of its Lagos calendar day. */
export function lagosDayAsUtcMidnight(instant: Date | string | number): Date {
  return dateToUtcMidnight(lagosDateOf(instant));
}

/** Convert a Lagos calendar date to its starting instant (00:00 WAT) as a UTC Date. */
export function lagosMidnightInstant(date: IsoDate): Date {
  return new Date(dateToUtcMidnight(date).getTime() - LAGOS_OFFSET_MS);
}

/** Start (00:00 WAT) and exclusive end (+1 day) instants for a Lagos calendar date. */
export function lagosDayRange(date: IsoDate): { start: Date; end: Date } {
  const startMs = lagosMidnightInstant(date).getTime();
  return { start: new Date(startMs), end: new Date(startMs + DAY_MS) };
}

/** `YYYY-MM-DD` for a Date's UTC fields; used by SQL-facing helpers. */
export function toUtcDateString(d: Date): IsoDate {
  return utcMidnightToIso(d);
}
