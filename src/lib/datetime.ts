import { format as dfFormat } from "date-fns";

/**
 * All instants are stored in UTC. Everything shown to people uses the
 * platform's display timezone (South African time) so patients, doctors,
 * emails and prescriptions always agree.
 */
export const APP_TIME_ZONE = "Africa/Johannesburg";
export const APP_TIME_ZONE_LABEL = "South African time (SAST)";

type DateInput = Date | string | number;

const toDate = (v: DateInput) => (v instanceof Date ? v : new Date(v));

/**
 * Returns a Date whose *local* fields equal the wall-clock time in `timeZone`.
 * Only use the result for display/grouping, never send it back to the server.
 */
export function toZonedWallClock(value: DateInput, timeZone = APP_TIME_ZONE): Date {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return d;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return new Date(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"), d.getMilliseconds());
}

/** date-fns `format`, but in the app timezone. */
export function formatAppTime(value: DateInput, pattern: string, timeZone = APP_TIME_ZONE): string {
  const z = toZonedWallClock(value, timeZone);
  return Number.isNaN(z.getTime()) ? "" : dfFormat(z, pattern);
}

export const formatAppDate = (v: DateInput) => formatAppTime(v, "d MMM yyyy");
export const formatAppClock = (v: DateInput) => formatAppTime(v, "HH:mm");
export const formatAppDateTime = (v: DateInput) => formatAppTime(v, "d MMM yyyy, HH:mm");

/** yyyy-MM-dd of the instant in the app timezone. */
export const appDateKey = (v: DateInput, timeZone = APP_TIME_ZONE) => formatAppTime(v, "yyyy-MM-dd", timeZone);

/** yyyy-MM-dd of a calendar-picker day (picked in the browser's local calendar). */
export const pickerDateKey = (d: Date) => dfFormat(d, "yyyy-MM-dd");

/** Converts a wall-clock date + "HH:mm" in the app timezone into a UTC instant. */
export function zonedTimeToUtc(dateKey: string, hhmm: string, timeZone = APP_TIME_ZONE): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const z = toZonedWallClock(guess, timeZone);
  const offset = Date.UTC(z.getFullYear(), z.getMonth(), z.getDate(), z.getHours(), z.getMinutes()) - guess;
  return new Date(guess - offset);
}

/** "Today" / "Tomorrow" / "Mon 7 Dec" for an instant, judged on the SA calendar. */
export function appRelativeDay(value: DateInput, now: DateInput = new Date()): string {
  const key = appDateKey(value);
  const today = toZonedWallClock(now);
  if (key === dfFormat(today, "yyyy-MM-dd")) return "Today";
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  if (key === dfFormat(tomorrow, "yyyy-MM-dd")) return "Tomorrow";
  return formatAppTime(value, "EEE d MMM");
}
