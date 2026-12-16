import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import AppointmentList from "@/components/patient/AppointmentList";
import DoctorAppointments from "@/components/doctor/DoctorAppointments";

const appointments = vi.hoisted(() => [297,450].map((amount,index) => ({
  id: `appointment-${index}`, patient_id: "patient", doctor_id: "doctor", status: "confirmed",
  scheduled_at: "2026-12-01T10:00:00Z", duration_minutes: 30,
  payment: { amount, currency: "NGN" },
})));
vi.mock("@/lib/appointmentDisplay", () => ({
  loadAppointmentDisplay: async (rows: any[]) => rows.map(row => ({ ...row,
    doctor: { full_name: "Dr Test", country: "South Africa" }, patient: { full_name: "Patient Test" },
  })),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: [], error: null }),
  from: (table: string) => {
    const query: any = {
      select: () => query, eq: () => query, in: () => query, order: () => query,
      maybeSingle: async () => ({ data: { id: "doctor", profile_id: "doctor" }, error: null }),
      then: (resolve: (value: any) => void) => Promise.resolve({ data: table === "appointments" ? appointments : [], error: null }).then(resolve),
    };
    return query;
  },
}}));
afterEach(cleanup);
describe("appointment dashboard consultation currency", () => {
  it("shows R297.00 and R450.00 on the patient dashboard even if a payment label is stale", async () => {
    render(<MemoryRouter><AppointmentList user={{ id: "patient" } as User} /></MemoryRouter>);
    expect(await screen.findByText("R297.00")).toBeInTheDocument();
    expect(screen.getByText("R450.00")).toBeInTheDocument();
    expect(screen.queryByText(/NGN/)).not.toBeInTheDocument();
  });
  it("shows the same Rand amounts on the doctor dashboard", async () => {
    render(<MemoryRouter><DoctorAppointments user={{ id: "doctor" } as User} /></MemoryRouter>);
    expect(await screen.findByText("R297.00")).toBeInTheDocument();
    expect(screen.getByText("R450.00")).toBeInTheDocument();
    expect(screen.queryByText(/NGN/)).not.toBeInTheDocument();
  });
});