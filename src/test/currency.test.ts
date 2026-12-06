import { describe, expect, it } from "vitest";
import { formatCurrency, getCurrencyCode } from "@/lib/currency";
import { consultationCurrency } from "../../supabase/functions/paystack-payment/currency";

describe("doctor-country money formatting", () => {
  it.each(["South Africa", "ZA", "za", "south africa", "ZAR"])("uses Rand for %s", country => {
    expect(formatCurrency(390, country)).toBe("R390.00");
    expect(getCurrencyCode(country)).toBe("ZAR");
  });
  it("formats the reported appointment amounts as Rand", () => {
    expect(formatCurrency(297, "South Africa")).toBe("R297.00");
    expect(formatCurrency(450, "South Africa")).toBe("R450.00");
  });
  it("keeps non-consultation reports in their explicitly recorded currency", () => {
    expect(formatCurrency(450, "USD")).toBe("$450.00");
    expect(formatCurrency(450, "CHF")).toBe("CHF 450.00");
    expect(getCurrencyCode("Nigeria")).toBe("NGN");
  });
  it("defaults missing consultation country to Rand, not the patient location", () => {
    expect(formatCurrency(390, null)).toBe("R390.00");
  });
});

describe("Doctors Onlining Paystack currency", () => {
  it.each(["test", "live"])("explicitly uses ZAR in %s mode even with a different requested currency", mode => {
    expect(consultationCurrency(mode, "NGN")).toBe("ZAR");
    expect(consultationCurrency(mode, "USD")).toBe("ZAR");
  });
});