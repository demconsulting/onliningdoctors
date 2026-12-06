import { describe, expect, it } from "vitest";
import { medicalAidPaymentRoute } from "@/lib/medicalAidPayment";

describe("medical-aid co-payment and private conversion routing", () => {
  it("uses card only when the doctor has an active payout account", () => {
    expect(medicalAidPaymentRoute({ status: "copay_requested", copaymentAmount: 120, payoutAccountActive: true })).toBe("card");
  });
  it("sends a R120 co-payment to the practice when card is unavailable", () => {
    expect(medicalAidPaymentRoute({ status: "copay_requested", copaymentAmount: 120, payoutAccountActive: false })).toBe("practice");
  });
  it("applies the same rule to a R390 private conversion", () => {
    expect(medicalAidPaymentRoute({ status: "private_requested", privateFee: 390, payoutAccountActive: false })).toBe("practice");
    expect(medicalAidPaymentRoute({ status: "private_requested", privateFee: 390, payoutAccountActive: true })).toBe("card");
  });
  it("does not request payment for a fully approved medical-aid consultation", () => {
    expect(medicalAidPaymentRoute({ status: "approved", copaymentAmount: null, payoutAccountActive: false })).toBe("none");
  });
});
