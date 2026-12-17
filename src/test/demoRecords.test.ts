import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

import { isDemoDoctor, isDemoTransaction, NO_DEMO_RECORDS, parseDemoRecords, withoutDemo, withoutDemoDoctors } from "@/lib/demoRecords";

const demo = parseDemoRecords({
  users: [
    { id: "demo-patient", full_name: "Demo Patient", email: "demo@example.com", is_doctor: false, flag: "demo" },
    { id: "demo-doctor", full_name: "Thabo Mokoena", email: null, is_doctor: true, flag: "demo" },
  ],
  practices: [{ id: "demo-practice", name: "Demo Health", status: "approved" }],
  doctor_ids: ["demo-doctor", "member-of-demo-practice"],
  counts: { appointments: 32, payments: 32, notifications: 5 },
});

describe("demo records", () => {
  it("treats a transaction as demo when the patient, the doctor or the paid practice is demo", () => {
    expect(isDemoTransaction({ patient_id: "demo-patient", doctor_id: "real-doctor" }, demo)).toBe(true);
    expect(isDemoTransaction({ patient_id: "real-patient", doctor_id: "demo-doctor" }, demo)).toBe(true);
    expect(isDemoTransaction({ patient_id: "real-patient", doctor_id: "real-doctor", payout_practice_id: "demo-practice" }, demo)).toBe(true);
    expect(isDemoTransaction({ patient_id: "real-patient", doctor_id: "real-doctor", payout_practice_id: "real-practice" }, demo)).toBe(false);
  });

  it("counts a doctor in a demo practice as demo", () => {
    expect(isDemoDoctor("member-of-demo-practice", demo)).toBe(true);
    expect(isDemoDoctor("real-doctor", demo)).toBe(false);
    expect(isDemoDoctor(null, demo)).toBe(false);
  });

  it("leaves demo payments, payouts and doctors out of reports", () => {
    const payments = [
      { id: 1, patient_id: "demo-patient", doctor_id: "real-doctor" },
      { id: 2, patient_id: "real-patient", doctor_id: "real-doctor" },
    ];
    expect(withoutDemo(payments, demo).map(p => p.id)).toEqual([2]);
    expect(withoutDemo([{ doctor_id: "demo-doctor" }, { doctor_id: "real-doctor" }], demo)).toEqual([{ doctor_id: "real-doctor" }]);
    expect(withoutDemoDoctors([{ profile_id: "demo-doctor" }, { profile_id: "real-doctor" }], demo)).toEqual([{ profile_id: "real-doctor" }]);
    expect(withoutDemo(null, demo)).toEqual([]);
  });

  it("hides nothing when no record is marked demo", () => {
    expect(withoutDemo([{ patient_id: "demo-patient" }], NO_DEMO_RECORDS)).toHaveLength(1);
    expect(demo.counts).toEqual({ appointments: 32, payments: 32, notifications: 5 });
  });
});
