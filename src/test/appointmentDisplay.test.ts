import { describe, expect, it, vi } from "vitest";
import { loadAppointmentDisplay } from "@/lib/appointmentDisplay";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
describe("appointment display identities", () => {
  it("matches names to the appointment, not the guardian across dependent records", async () => {
    rpc.mockImplementation(name => Promise.resolve(name === "list_public_doctors" ? { data: [{ profile_id: "doctor", country: "South Africa" }], error: null } : { error: null, data: [
      { appointment_id: "self", doctor_name: "Dr Test", doctor_avatar: "doctor.png", patient_name: "Guardian", dependent_name: null },
      { appointment_id: "child", doctor_name: "Dr Test", patient_name: "Child", dependent_name: "Child" },
    ] }));
    const rows = await loadAppointmentDisplay([{ id: "child", doctor_id: "doctor" }, { id: "self", doctor_id: "doctor" }]);
    expect(rows[0].patient.full_name).toBe("Child");
    expect(rows[1].patient.full_name).toBe("Guardian");
    expect(rows[1].doctor).toEqual({ full_name: "Dr. Test", avatar_url: "doctor.png", country: "South Africa" });
    expect(rpc).toHaveBeenLastCalledWith("get_appointment_display_names", { _appointment_ids: ["child", "self"] });
  });
  it("does not read any profiles for an empty appointment list", async () => {
    rpc.mockClear();
    expect(await loadAppointmentDisplay([])).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});