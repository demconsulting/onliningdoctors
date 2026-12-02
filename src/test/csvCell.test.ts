import { describe, it, expect } from "vitest";
import { csvCell } from "@/lib/csvCell";
describe("csvCell", () => {
  it("neutralises formula prefixes", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
  });
  it("quotes plain values", () => expect(csvCell('Dr "A"')).toBe(`"Dr ""A"""`));
});
