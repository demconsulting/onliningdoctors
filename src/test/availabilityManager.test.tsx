import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AvailabilityManager from "@/components/doctor/AvailabilityManager";
const mock = vi.hoisted(() => ({ rows: [] as any[], rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => { const q = { select: () => q, eq: () => Promise.resolve({ data: mock.rows }) }; return q; },
  rpc: mock.rpc,
} }));
beforeEach(() => { mock.rows = []; mock.rpc.mockReset().mockResolvedValue({ error: null }); });
describe("availability save protection", () => {
  it("shows an inline overlap error and does not save", async () => {
    mock.rows = [
      { day_of_week: 0, start_time: "09:00:00", end_time: "12:00:00", slot_duration_minutes: 15, is_available: true },
      { day_of_week: 0, start_time: "09:00:00", end_time: "17:00:00", slot_duration_minutes: 30, is_available: true },
    ];
    render(<AvailabilityManager user={{ id: "doctor" } as any} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("overlap");
    expect(screen.getByRole("button", { name: "Save Availability" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save Availability" }));
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("saves a valid schedule through the transactional operation", async () => {
    mock.rows = [{ day_of_week: 0, start_time: "09:00:00", end_time: "17:00:00", slot_duration_minutes: 30, is_available: true }];
    render(<AvailabilityManager user={{ id: "doctor" } as any} />);
    fireEvent.click(await screen.findByRole("button", { name: "Save Availability" }));
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("save_my_doctor_availability", { _ranges: [{ doctor_id: "doctor", day_of_week: 0, start_time: "09:00", end_time: "17:00", is_available: true, slot_duration_minutes: 30 }] }));
  });
});
