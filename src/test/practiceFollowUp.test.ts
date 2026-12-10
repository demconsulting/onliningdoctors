import { describe, expect, it } from "vitest";
import { practiceFollowUp, maskedAccount } from "@/lib/practiceFollowUp";

const practice = { id: "p1", owner_id: "d1", practice_name: "Practice One", email: "owner@example.com", owner_hpcsa_number: "MP0877751", bank_name: "FNB", account_number: "1234567890" };
const doctor = { profile_id: "d1", license_number: "MP0877751", bank_name: "FNB", account_number: "1234567890" };

describe("Practice owner follow-up", () => {
  it("flags Dr Mabula's differing HPCSA and unrecognised FBB bank", () => {
    const [result] = practiceFollowUp([{ ...practice, owner_hpcsa_number: "M00877751", bank_name: "FBB" }], [doctor]);
    expect(result.hpcsaMismatch).toBe(true);
    expect(result.bankMismatch).toBe(true);
  });
  it("compares normalised HPCSA numbers and recognised bank aliases", () => {
    const [result] = practiceFollowUp([{ ...practice, owner_hpcsa_number: " mp-0877751 ", bank_name: "First National Bank" }], [doctor]);
    expect(result.hpcsaMismatch).toBe(false);
    expect(result.bankMismatch).toBe(false);
  });
  it("flags a separate account at the same bank for review", () => {
    expect(practiceFollowUp([{ ...practice, account_number: "1111222233" }], [doctor])[0].bankMismatch).toBe(true);
  });
  it("warns both practices about a shared email ignoring whitespace and case", () => {
    const results = practiceFollowUp([practice, { ...practice, id: "p2", practice_name: "Practice Two", email: " OWNER@EXAMPLE.COM " }], [doctor]);
    expect(results[0].duplicateEmails).toEqual(["Practice Two"]);
    expect(results[1].duplicateEmails).toEqual(["Practice One"]);
  });
  it("does not warn when emails differ", () => {
    expect(practiceFollowUp([practice, { ...practice, id: "p2", email: "different@example.com" }], [doctor])[0].duplicateEmails).toEqual([]);
  });
  it("masks account numbers in the comparison", () => {
    expect(maskedAccount("1234567890")).toBe("•••• 7890");
  });
});