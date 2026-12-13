import { describe, expect, it } from "vitest";
import {
  canSubmitIdentity,
  normalizeIdentityCountry,
  normalizeIdentityDetails,
  validateIdentityDetails,
} from "@/lib/patientIdentity";

describe("patient identity submission", () => {
  it("normalises an existing country name and ID number before submission", () => {
    expect(normalizeIdentityCountry("South Africa")).toBe("ZA");
    expect(normalizeIdentityDetails({ idType: "national_id", countryCode: "South Africa", idNumber: "  ab123456 " })).toEqual({
      idType: "national_id",
      countryCode: "ZA",
      idNumber: "AB123456",
    });
  });

  it("requires a two-letter issuing country and a plausible ID number", () => {
    expect(validateIdentityDetails({ idType: "passport", countryCode: "", idNumber: "A123456" })).toBe("Select the issuing country.");
    expect(validateIdentityDetails({ idType: "passport", countryCode: "ZA", idNumber: "12" })).toBe("Enter a valid ID or passport number.");
    expect(validateIdentityDetails({ idType: "passport", countryCode: "ZA", idNumber: "A123456" })).toBeNull();
  });

  it("does not allow another submission while pending or verified", () => {
    expect(canSubmitIdentity("not_uploaded")).toBe(true);
    expect(canSubmitIdentity("rejected")).toBe(true);
    expect(canSubmitIdentity("pending")).toBe(false);
    expect(canSubmitIdentity("verified")).toBe(false);
  });
});
