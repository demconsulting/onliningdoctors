import { describe, expect, it } from "vitest";
import { DOCTOR_TABS, resolveDoctorTab } from "@/lib/doctorDashboardTabs";
import { applicablePricingTiers, visiblePricingTiers } from "@/lib/pricingTiers";

describe("doctor dashboard tabs", () => {
  it("has the nine tabs in the owner's order", () => {
    expect(DOCTOR_TABS.map(t => t.label)).toEqual([
      "Today", "Appointments", "Patients", "Prescriptions", "Schedule & Fees",
      "Earnings & Payouts", "Medical Aid", "Profile", "More",
    ]);
  });
  it("opens the merged tab for an old tab name", () => {
    expect(resolveDoctorTab("calendar")).toEqual({ tab: "appointments", view: "calendar" });
    expect(resolveDoctorTab("practice-patients")).toEqual({ tab: "patients", view: "in-person" });
    expect(resolveDoctorTab("payments")).toEqual({ tab: "earnings", view: "bank" });
    expect(resolveDoctorTab("pricing").tab).toBe("schedule");
    expect(resolveDoctorTab("wellness")).toEqual({ tab: "more", view: "wellness" });
    expect(resolveDoctorTab(null).tab).toBe("today");
    expect(resolveDoctorTab("nonsense").tab).toBe("today");
  });
});

describe("pricing tiers by specialty", () => {
  it("shows no Specialist tier to a GP", () => {
    expect(visiblePricingTiers("General Practitioners (GPs)", "fees")).toEqual(["private", "follow_up"]);
    expect(applicablePricingTiers("General Practitioners (GPs)")).not.toContain("specialist");
  });
  it("shows no Specialist tier before a specialty is chosen", () => {
    expect(visiblePricingTiers(null, "fees")).toEqual(["private", "follow_up"]);
  });
  it("shows the Specialist tier to a specialist", () => {
    expect(visiblePricingTiers("Dermatologists", "fees")).toEqual(["private", "follow_up", "specialist"]);
  });
  it("keeps the medical aid price out of Schedule & Fees and alone in Medical Aid", () => {
    expect(visiblePricingTiers("Neurologists", "fees")).not.toContain("medical_aid");
    expect(visiblePricingTiers("Neurologists", "medical_aid")).toEqual(["medical_aid"]);
  });
});
