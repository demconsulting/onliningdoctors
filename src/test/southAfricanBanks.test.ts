import { describe, expect, it } from "vitest";
import { copyDoctorBank, existingPaystackBankCode, getSouthAfricanBank, universalBranchCode } from "@/lib/southAfricanBanks";

describe("South African bank choices", () => {
  it.each([
    ["FNB", "250655"], ["Absa", "632005"], ["Standard Bank", "051001"],
    ["Nedbank", "198765"], ["Capitec Bank", "470010"], ["Discovery Bank", "679000"],
    ["Investec", "580105"], ["TymeBank", "678910"], ["African Bank", "430000"],
    ["Bidvest Bank", "462005"], ["Postbank", "460005"], ["Bank Zero", "888000"], ["OM Bank", "352000"],
  ])("fills the universal branch code for %s", (bank, code) => expect(universalBranchCode(bank)).toBe(code));
  it("recognises existing FNB aliases without guessing a typo", () => {
    expect(getSouthAfricanBank("First National Bank")?.name).toBe("FNB");
    expect(getSouthAfricanBank("FBB")).toBeUndefined();
  });
  it("copies only doctor bank details, never payout approval or the subaccount", () => {
    const doctor = { bank_name: "First National Bank", account_name: "Dr Example", account_number: "1234567890", is_payout_verified: true, paystack_subaccount_code: "ACCT_example" };
    expect(copyDoctorBank(doctor)).toEqual({ bank_name: "FNB", account_name: "Dr Example", account_number: "1234567890" });
  });
  it("does not reuse the old Paystack bank code when the bank changes", () => {
    expect(existingPaystackBankCode("Standard Bank", "FNB", "provider-fnb")).toBeUndefined();
  });
  it("keeps the provider code for the same bank, never substituting the universal branch code", () => {
    expect(existingPaystackBankCode("FNB", "First National Bank", "provider-fnb")).toBe("provider-fnb");
  });
});