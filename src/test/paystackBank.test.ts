import { describe, expect, it } from "vitest";
import { bankNameCandidates, normalizeBankName } from "../../supabase/functions/_shared/paystack-bank";

describe("Paystack South African bank matching", () => {
  it("matches FNB to First National Bank", () => {
    expect(bankNameCandidates("FNB")).toContain("firstnationalbank");
  });
  it("normalises punctuation and spacing before matching", () => {
    expect(normalizeBankName("Standard Bank")).toBe("standardbank");
    expect(normalizeBankName("Capitec Bank")).toBe("capitecbank");
  });
  it("does not invent a bank code for an unknown bank", () => {
    expect(bankNameCandidates("Unknown Mutual")).toEqual(["unknownmutual"]);
  });
});
