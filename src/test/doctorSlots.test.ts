import { describe, expect, it, vi } from "vitest";
import { fetchDoctorSlots, firstDoctorSlot, slotsOnDate } from "@/lib/doctorSlots";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const slots = [
  { doctor_id: "doctor-a", start_at: "2026-12-08T09:00:00Z", end_at: "2026-12-08T09:30:00Z" },
  { doctor_id: "doctor-b", start_at: "2026-12-07T09:00:00Z", end_at: "2026-12-07T09:30:00Z" },
  { doctor_id: "doctor-a", start_at: "2026-12-07T10:00:00Z", end_at: "2026-12-07T11:00:00Z" },
];
describe("shared doctor slots", () => {
  it("reads the same server result for booking and directory without private appointment queries", async () => {
    rpc.mockResolvedValue({ data: slots, error: null });
    expect(await fetchDoctorSlots("doctor-a")).toEqual(slots);
    expect(rpc).toHaveBeenLastCalledWith("list_available_doctor_slots", { _doctor_id: "doctor-a" });
    expect(await fetchDoctorSlots()).toEqual(slots);
    expect(rpc).toHaveBeenLastCalledWith("list_available_doctor_slots", { _doctor_id: undefined });
  });
  it("finds the earliest available time for the selected doctor only", () => {
    expect(firstDoctorSlot(slots, "doctor-a")?.start_at).toBe("2026-12-07T10:00:00Z");
    expect(firstDoctorSlot(slots, "doctor-c")).toBeUndefined();
  });
  it("preserves server start and end times when selecting a date", () => {
    expect(slotsOnDate(slots, new Date("2026-12-08T09:00:00Z"))).toEqual([slots[0]]);
    expect(Date.parse(slots[2].end_at) - Date.parse(slots[2].start_at)).toBe(60 * 60000);
  });
  it("does not disguise access failures as an empty schedule", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("denied") });
    await expect(fetchDoctorSlots("doctor-a")).rejects.toThrow("denied");
  });
});
 describe('available-now window', () => {
  it('includes a slot starting exactly 30 minutes from now, but not later', async () => {
    const { isAvailableNow } = await import('@/lib/doctorSlots');
    const now = Date.parse('2026-12-18T07:00:00Z');
    expect(isAvailableNow('2026-12-18T07:30:00Z', now)).toBe(true);
    expect(isAvailableNow('2026-12-18T07:30:01Z', now)).toBe(false);
    expect(isAvailableNow(null, now)).toBe(false);
    expect(isAvailableNow('2026-12-18T06:59:00Z', now)).toBe(false);
  });
 });
