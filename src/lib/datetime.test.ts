import { describe, it, expect } from "vitest";
import { formatAppTime, appDateKey, zonedTimeToUtc } from "./datetime";

describe("app timezone (SAST)", () => {
  it("shows a UTC instant in South African time", () => {
    expect(formatAppTime("2026-12-07T09:00:00Z", "HH:mm")).toBe("11:00");
  });
  it("groups late-UTC instants on the SA calendar day", () => {
    expect(appDateKey("2026-12-07T23:30:00Z")).toBe("2026-12-08");
  });
  it("converts SA wall-clock to UTC", () => {
    expect(zonedTimeToUtc("2026-12-07", "11:00").toISOString()).toBe("2026-12-07T09:00:00.000Z");
  });
});
