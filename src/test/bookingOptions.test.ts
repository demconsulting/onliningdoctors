import { describe, expect, it } from "vitest";
import { bookingOptionsFromDoctor, bookingOptionsFromRpc, bookingStatusLabel, publicBookingLabel } from "@/lib/bookingOptions";

describe("doctor booking options", () => {
  it("never defaults to card payments when the server returns no options", () => {
    expect(bookingOptionsFromDoctor(null)).toMatchObject({ card: false, medicalAid: false, bookable: false, status: "not_bookable" });
    expect(publicBookingLabel("not_bookable")).toBe("Coming soon");
  });

  it("keeps payout readiness available for a medical-aid-only doctor's co-payment", () => {
    const options = bookingOptionsFromRpc({ card: false, medical_aid: true, bookable: true, payout_ready: true });
    expect(options.status).toBe("medical_aid_only");
    expect(options.payoutReady).toBe(true);
  });

  it("shows medical aid only when no active payout account supports cards", () => {
    const options = bookingOptionsFromRpc({ card: false, medical_aid: true, bookable: true, reasons: ["no bank details"] });
    expect(options).toMatchObject({ card: false, medicalAid: true, bookable: true, status: "medical_aid_only" });
    expect(publicBookingLabel(options.status)).toBe("Medical aid only");
    expect(options.reasons).toEqual(["no bank details"]);
  });

  it("allows both methods only when the server enables both", () => {
    expect(bookingOptionsFromDoctor({ card_payment: true, medical_aid: true, bookable: true }).status).toBe("card_and_medical_aid");
    expect(bookingStatusLabel("card_and_medical_aid")).toBe("Card + medical aid");
    expect(publicBookingLabel("card_and_medical_aid")).toBe("Medical Aid & Card Payments");
  });

  it("shows only card payments on doctor cards unless medical aid with schemes is also available", () => {
    const cardOnly = bookingOptionsFromDoctor({ card_payment: true, medical_aid: false, bookable: true });
    expect(publicBookingLabel(cardOnly.status)).toBe("Card payments");
  });

  it("does not mark a doctor bookable when both methods are false", () => {
    expect(bookingOptionsFromRpc({ card: false, medical_aid: false, bookable: true }).bookable).toBe(false);
  });
});
