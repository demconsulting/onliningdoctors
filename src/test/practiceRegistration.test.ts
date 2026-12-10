import { describe, expect, it } from "vitest";
import { practiceRegistrationDetails, practiceRegistrationSchema } from "@/lib/practiceRegistration";

const solo = {
  practice_name: "Solo Medical Practice", practice_number: "", bhf_number: "1234567",
  owner_doctor_name: "Dr Example", owner_hpcsa_number: "MP123456", email: "doctor@example.com",
  phone: "0810000000", address: "10 Medical Street", bank_name: "FNB",
  account_name: "Solo Medical Practice", account_number: "1234567890", is_medical_aid_practice: true,
};

describe("Solo practice registration", () => {
  it("registers a solo medical aid practice without any additional doctors", () => {
    expect(practiceRegistrationDetails(solo)).toMatchObject({ practice_type: "solo", is_medical_aid_practice: true });
  });
  it("uses the BHF practice number for both stored numbers unless they differ", () => {
    expect(practiceRegistrationDetails(solo)).toMatchObject({ bhf_number: "1234567", practice_number: "1234567" });
  });
  it("preserves an explicitly different practice number", () => {
    expect(practiceRegistrationDetails({ ...solo, practice_number: "OTHER-123" })).toMatchObject({ bhf_number: "1234567", practice_number: "OTHER-123" });
  });
  it.each(["", "123456", "12345678", "ABCDEFG", "123-456"]) ("rejects a BHF number that is not seven digits: %s", bhf_number => {
    expect(practiceRegistrationSchema.safeParse({ ...solo, bhf_number }).success).toBe(false);
  });
  it("preserves the practice BHF for medical aid setup", () => {
    expect(practiceRegistrationDetails({ ...solo, bhf_number: " 7654321 " }).bhf_number).toBe("7654321");
  });
  it("keeps the owner's HPCSA mandatory", () => {
    expect(practiceRegistrationSchema.safeParse({ ...solo, owner_hpcsa_number: "" }).success).toBe(false);
  });
  it("rejects an unrecognised bank instead of storing a typo", () => {
    expect(practiceRegistrationSchema.safeParse({ ...solo, bank_name: "FBB" }).success).toBe(false);
  });
  it("stores a recognised bank's canonical name", () => {
    expect(practiceRegistrationDetails({ ...solo, bank_name: "First National Bank" }).bank_name).toBe("FNB");
  });
});