export interface AvailabilityRange {
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
}

export function validateAvailabilityDay(ranges: AvailabilityRange[]): string | null {
  if (!ranges.length) return "Add at least one time range or disable this day.";
  const aligned = /^(?:[01]\d|2[0-3]):(?:00|30)(?::00)?$/;
  for (const range of ranges) {
    if (!aligned.test(range.start_time) || !aligned.test(range.end_time)) return "Availability times must be on :00 or :30.";
    if (range.start_time.slice(0, 5) >= range.end_time.slice(0, 5)) return "Start must be before end.";
    if (!Number.isInteger(range.slot_duration_minutes) || range.slot_duration_minutes < 1) return "Visit duration must be a positive whole number.";
  }
  const sorted = [...ranges].sort((a, b) => a.start_time.localeCompare(b.start_time));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start_time.slice(0, 5) < sorted[i - 1].end_time.slice(0, 5)) return "Time ranges overlap on this day. Adjust or remove a range before saving.";
  }
  return null;
}

// Availability is essential: other completed details cannot imply booking readiness.
export function availabilityAwareCompletion(done: number, total: number, hasAvailability: boolean): number {
  const percentage = total > 0 ? Math.round(done / total * 100) : 0;
  return hasAvailability ? percentage : Math.min(80, percentage);
}
