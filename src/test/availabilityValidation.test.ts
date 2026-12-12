import { describe, expect, it } from "vitest";
import { availabilityAwareCompletion, validateAvailabilityDay } from "@/lib/availabilityValidation";
const range = (start_time: string, end_time: string, slot_duration_minutes = 30) => ({ start_time, end_time, slot_duration_minutes });
describe("weekly availability", () => {
  it("blocks Mabula's overlapping Sunday ranges", () => {
    expect(validateAvailabilityDay([range("09:00", "12:00", 15), range("09:00", "17:00")])).toContain("overlap");
  });
  it("allows adjacent and split ranges", () => {
    expect(validateAvailabilityDay([range("09:00", "12:00"), range("12:00", "17:00")])).toBeNull();
    expect(validateAvailabilityDay([range("14:00", "17:00"), range("09:30", "12:00")])).toBeNull();
  });
  it("rejects quarter-hour times and nonzero seconds", () => {
    expect(validateAvailabilityDay([range("09:15", "12:00")])).toContain(":00 or :30");
    expect(validateAvailabilityDay([range("09:00:01", "12:00")])).toContain(":00 or :30");
  });
  it("rejects inverted, empty and invalid-duration ranges", () => {
    expect(validateAvailabilityDay([range("12:00", "09:00")])).toContain("before");
    expect(validateAvailabilityDay([])).not.toBeNull();
    expect(validateAvailabilityDay([range("09:00", "12:00", 0)])).toContain("duration");
  });
  it("does not change visit duration to slot spacing", () => {
    expect(validateAvailabilityDay([range("09:00", "12:00", 15)])).toBeNull();
  });
  it("caps an otherwise complete profile without availability below 90%", () => {
    expect(availabilityAwareCompletion(9, 10, false)).toBe(80);
    expect(availabilityAwareCompletion(10, 10, true)).toBe(100);
    expect(availabilityAwareCompletion(5, 10, false)).toBe(50);
  });
});
