import { describe, it, expect } from "vitest";
import { ageOn, isMinor, needsAdultInvite, defaultEmergencyContact } from "@/lib/dependants";
import { sameSchemeForm } from "@/lib/medicalAid";

const day = (s: string) => new Date(`${s}T12:00:00`);

describe("dependant age", () => {
  it("uses the South African birthday date even on another device timezone", () => {
    expect(isMinor("2008-12-14", new Date("2026-12-13T22:01:00Z"))).toBe(false);
  });
  it("rejects invalid birth dates", () => {
    expect(ageOn("2008-02-31", day("2026-12-14"))).toBeNaN();
  });
  it("is a minor the day before the 18th birthday and an adult on it", () => {
    expect(isMinor("2008-12-14", day("2026-12-13"))).toBe(true);
    expect(isMinor("2008-12-14", day("2026-12-14"))).toBe(false);
    expect(ageOn("2008-12-14", day("2026-12-14"))).toBe(18);
  });
  it("prompts an invite only for adults without their own account", () => {
    const base = { date_of_birth: "2000-01-01", linked_user_id: null, invitation_status: "none" };
    expect(needsAdultInvite(base, day("2026-12-14"))).toBe(true);
    expect(needsAdultInvite({ ...base, invitation_status: "accepted" }, day("2026-12-14"))).toBe(false);
    expect(needsAdultInvite({ ...base, date_of_birth: "2015-01-01" }, day("2026-12-14"))).toBe(false);
  });
});

describe("emergency contact default", () => {
  it("uses the guardian when empty and keeps edited values", () => {
    const g = { full_name: "Thandi Mokoena", phone: "+27 82 000 0000" };
    expect(defaultEmergencyContact({ name: "", phone: null }, g)).toEqual({ name: "Thandi Mokoena", phone: "+27 82 000 0000" });
    expect(defaultEmergencyContact({ name: "Gogo", phone: "123" }, g)).toEqual({ name: "Gogo", phone: "123" });
  });
});

describe("same scheme as main member", () => {
  it("copies scheme, plan and membership number and keeps only the dependant code", () => {
    const main = { scheme_name: "Discovery Health", plan: "Classic Saver", membership_number: "M123" };
    const f = sameSchemeForm(main, { full_name: "Thandi Mokoena", id_number: "8001015009087", date_of_birth: "1980-01-01" }, "02", true);
    expect(f).toMatchObject({ scheme_name: "Discovery Health", plan: "Classic Saver", membership_number: "M123",
      dependent_code: "02", is_main_member: false, main_member_name: "Thandi Mokoena" });
  });
});
