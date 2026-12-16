import { describe, expect, it } from "vitest";
import { canRequestWithdrawal, earningsViews, isPaidByPractice, paidByLabel, paymentPaidTo, type PayoutSummary } from "@/lib/payoutTarget";
import { earningMonths, earningTotals, earningsCsv, earningsForMonth, monthLabel, type MonthlyDoctorEarning } from "@/lib/practiceEarnings";
import { payoutSnapshot } from "../../supabase/functions/paystack-payment/split";

const base: PayoutSummary = {
  target_type: "doctor", practice_id: null, practice_name: null, is_ready: true, is_owner: false,
  pending_practice_id: null, pending_practice_name: null, pending_reason: null, own_payout_ready: true, invites: [],
};
const member: PayoutSummary = { ...base, target_type: "practice", practice_id: "p1", practice_name: "Sunrise Medical" };

describe("who pays the doctor", () => {
  it("shows 'Paid by <practice name>' with no withdrawal and no bank details for practice members", () => {
    expect(paidByLabel(member)).toBe("Paid by Sunrise Medical");
    expect(canRequestWithdrawal(member)).toBe(false);
    expect(earningsViews(member).map(v => v.value)).toEqual(["wallet", "payouts"]);
  });
  it("keeps withdrawal and bank details for independent doctors", () => {
    expect(canRequestWithdrawal(base)).toBe(true);
    expect(earningsViews(base).map(v => v.value)).toEqual(["wallet", "bank", "payouts"]);
  });
  it("treats a doctor with a pending practice application as independent", () => {
    const pending: PayoutSummary = { ...base, pending_practice_id: "p1", pending_practice_name: "Sunrise Medical", pending_reason: "owner_approval" };
    expect(isPaidByPractice(pending)).toBe(false);
    expect(canRequestWithdrawal(pending)).toBe(true);
  });
});

describe("payout recorded on each payment", () => {
  it("stores the practice when the practice is the payout target", () => {
    expect(payoutSnapshot({ target_type: "practice", practice_id: "p1", practice_name: "Sunrise Medical" }, "ACCT_practice")).toEqual({
      payout_target_type: "practice", payout_practice_id: "p1", payout_practice_name: "Sunrise Medical", payout_subaccount_code: "ACCT_practice",
    });
  });
  it("stores the doctor's own account otherwise", () => {
    expect(payoutSnapshot({ target_type: "doctor", practice_id: null }, "ACCT_doctor")).toEqual({
      payout_target_type: "doctor", payout_practice_id: null, payout_practice_name: null, payout_subaccount_code: "ACCT_doctor",
    });
  });
  it("refuses a practice payment that names no practice", () => {
    expect(() => payoutSnapshot({ target_type: "practice", practice_id: null }, "ACCT_x")).toThrow();
  });
  it("labels past payments from their own record, not today's practice", () => {
    expect(paymentPaidTo({ payout_target_type: "practice", payout_practice_name: "Old Practice" })).toBe("Old Practice");
    expect(paymentPaidTo({ payout_target_type: "doctor" })).toBe("You");
  });
});

describe("practice earnings per doctor per month", () => {
  const rows: MonthlyDoctorEarning[] = [
    { month: "2026-12-01", doctor_id: "a", doctor_name: "Thandi Nkosi", doctor_title: "Dr", hpcsa_number: "MP0123456", consultations: 2, gross: 900, platform_fee: 150, net: 750, currency: "ZAR" },
    { month: "2026-11-01", doctor_id: "a", doctor_name: "Thandi Nkosi", doctor_title: "Dr", hpcsa_number: "MP0123456", consultations: 1, gross: 450, platform_fee: 75, net: 375, currency: "ZAR" },
    { month: "2026-12-01", doctor_id: "b", doctor_name: "=Sam Mokoena", doctor_title: null, hpcsa_number: null, consultations: 1, gross: 297, platform_fee: 65, net: 232, currency: "ZAR" },
  ];
  it("lists months newest first and filters by month", () => {
    expect(earningMonths(rows)).toEqual(["2026-12-01", "2026-11-01"]);
    expect(monthLabel("2026-12-01")).toBe("December 2026");
    expect(earningsForMonth(rows, "2026-12-01")).toHaveLength(2);
    expect(earningsForMonth(rows, "all")).toHaveLength(3);
  });
  it("totals what the practice received", () => {
    expect(earningTotals(earningsForMonth(rows, "2026-12-01"))).toEqual({ consultations: 3, gross: 1197, platform_fee: 215, net: 982 });
  });
  it("exports one line per doctor per month", () => {
    const lines = earningsCsv(rows).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('"Month","Doctor","HPCSA number","Consultations","Consultation fees","Platform fees","Paid to practice","Currency"');
    expect(lines[1]).toBe('"December 2026","Dr. Thandi Nkosi","MP0123456","2","900.00","150.00","750.00","ZAR"');
    expect(lines[3]).not.toContain('"=');
  });
});
