import { describe, expect, it } from "vitest";
import {
  HPCSA_FORMAT_MESSAGE,
  isValidHpcsaNumber,
  normalizeHpcsaNumber,
} from "@/lib/hpcsa";
import { practiceRegistrationDetails, practiceRegistrationSchema } from "@/lib/practiceRegistration";

const practice = {
  practice_name: "Solo Medical Practice",
  practice_number: "1234567",
  bhf_number: "1234567",
  owner_doctor_name: "Dr Example",
  owner_hpcsa_number: "MP123456",
  email: "doctor@example.com",
  phone: "0810000000",
  address: "10 Medical Street",
  bank_name: "FNB",
  account_name: "Solo Medical Practice",
  account_number: "1234567890",
  is_medical_aid_practice: true,
};

describe("HPCSA registration numbers", () => {
  it("normalises case, spaces and dashes before validation", () => {
    expect(normalizeHpcsaNumber(" mp-087 7751 ")).toBe("MP0877751");
    expect(isValidHpcsaNumber(" mp-087 7751 ")).toBe(true);
  });

  it.each(["MP0877751", "PS0123456", "DP0012345", "MD123456", "MCP120345"])(
    "accepts the stated 2–3 letter and 6–7 digit format: %s",
    value => expect(isValidHpcsaNumber(value)).toBe(true),
  );

  it.each(["MED-3423", "MP-12345", "M00877751", "MED1212Demo", "MP08777", "MP08777510", "1P0877751", "MP087775A", ""])(
    "rejects a value outside the stated format: %s",
    value => expect(isValidHpcsaNumber(value)).toBe(false),
  );

  it("stores a normalised owner HPCSA number during practice registration", () => {
    expect(practiceRegistrationDetails({ ...practice, owner_hpcsa_number: " mp-123 456 " }).owner_hpcsa_number)
      .toBe("MP123456");
  });

  it("rejects an invalid owner HPCSA number with a useful message", () => {
    const result = practiceRegistrationSchema.safeParse({ ...practice, owner_hpcsa_number: "MED-3423" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.errors[0]?.message).toBe(HPCSA_FORMAT_MESSAGE);
  });
});
