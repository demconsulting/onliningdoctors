/** A birthday is a calendar date, not a stored age flag. Use the platform's SAST day. */
export const ADULT_AGE = 18;
export function ageOn(dateOfBirth: string, today = new Date()): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return NaN;
  const [y,m,d] = dateOfBirth.split("-").map(Number);
  const birth = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(birth.getTime()) || birth.getUTCFullYear() !== y || birth.getUTCMonth() + 1 !== m || birth.getUTCDate() !== d) return NaN;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(today);
  const part = (name: string) => Number(parts.find(p => p.type === name)?.value);
  return part("year") - y - (part("month") < m || (part("month") === m && part("day") < d) ? 1 : 0);
}
export const isMinor = (dateOfBirth: string, today = new Date()) => ageOn(dateOfBirth, today) < ADULT_AGE;
