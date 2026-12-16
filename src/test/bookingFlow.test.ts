import { describe, expect, it } from "vitest";
import { bookableSpecialties, bookingPeople, bookingSummary, uniqueById } from "@/lib/bookingFlow";

const gp = { specialty_id: "gp", specialty: { name: "General Practitioners (GPs)" } };

describe("patient booking flow rules", () => {
  it("lists Myself once even when the family list repeats a person", () => {
    const people = bookingPeople([
      { id: "child", full_name: "Lucy", relationship: "Child" },
      { id: "child", full_name: "Lucy", relationship: "Child" },
      { id: "self", full_name: "Myself", relationship: "Self" },
    ]);
    expect(people).toEqual([{ value: "self", label: "Myself" }, { value: "child", label: "Lucy (Child)" }]);
  });

  it("de-duplicates specialties by id", () => {
    expect(uniqueById([{ id: "gp" }, { id: "gp" }, { id: "derm" }])).toHaveLength(2);
    const list = bookableSpecialties([
      { ...gp, card_payment: true, bookable: true },
      { ...gp, card_payment: true, bookable: true },
    ]);
    expect(list).toEqual([{ id: "gp", name: "General Practitioners (GPs)" }]);
  });

  it("hides specialties that have no bookable doctor", () => {
    const list = bookableSpecialties([
      { ...gp, card_payment: true, bookable: true },
      { specialty_id: "derm", specialty: { name: "Dermatologists" }, card_payment: false, medical_aid: false, bookable: false },
    ]);
    expect(list.map((s) => s.name)).toEqual(["General Practitioners (GPs)"]);
  });

  it("card booking totals the consultation fee with no extra patient fee", () => {
    expect(bookingSummary({ method: "card", privateFee: 450, payoutReady: true }))
      .toEqual({ consultationFee: 450, billedToMedicalAid: false, patientFees: [], total: 450, payTo: "online" });
  });

  it("medical aid with a co-payment charges the patient only the co-payment", () => {
    const summary = bookingSummary({ method: "medical_aid", privateFee: 450, payoutReady: true, medicalAid: { status: "copay_requested", approved_rate: 400, copayment_amount: 50 } });
    expect(summary).toMatchObject({ consultationFee: 400, billedToMedicalAid: true, patientFees: [{ label: "Co-payment", amount: 50 }], total: 50, payTo: "online" });
  });

  it("approved medical aid without a co-payment costs the patient nothing", () => {
    expect(bookingSummary({ method: "medical_aid", privateFee: 450, payoutReady: true, medicalAid: { status: "approved", approved_rate: 400, copayment_amount: null } }))
      .toMatchObject({ total: 0, patientFees: [], payTo: "none" });
  });

  it("a private conversion charges the full fee, paid to the practice when online payout is not ready", () => {
    expect(bookingSummary({ method: "medical_aid", privateFee: 450, payoutReady: false, medicalAid: { status: "private_requested" } }))
      .toMatchObject({ consultationFee: 450, billedToMedicalAid: false, total: 450, payTo: "practice" });
  });
});
