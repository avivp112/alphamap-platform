import { describe, it, expect } from "vitest";
import { partnerClass, isFullName } from "./partners.ts";

describe("partnerClass (rule 4)", () => {
  it.each([["Partner", "partner"], ["General Partner", "partner"], ["Managing Partner", "partner"], ["Founding Partner", "partner"], ["Co-Founder & Partner", "partner"], ["Partner, Seed", "partner"], ["Senior Partner", "partner"]])("%s → %s", (t, c) => expect(partnerClass(t)).toBe(c));
  it.each([["Venture Partner", "venture_partner"], ["Operating Partner", "operating_partner"], ["Entrepreneur in Residence", "eir"], ["EIR", "eir"], ["Advisor", "advisor"], ["Scout", "advisor"], ["Talent Partner", "other"], ["Platform Partner", "other"], ["Principal", "other"], ["Associate", "other"], ["CFO", "other"], ["", "other"]])("%s → %s", (t, c) => expect(partnerClass(t)).toBe(c));
});
describe("isFullName", () => {
  it("full names", () => { expect(isFullName("Jane Smith")).toBe(true); expect(isFullName("Jane Q. Smith")).toBe(true); expect(isFullName("Dr. Jane Smith")).toBe(true); });
  it("not full names", () => { for (const n of ["Jane", "J. S.", "jane@x.com", "", "Team 8"]) expect(isFullName(n)).toBe(false); });
});

describe("partnerClass: not working partners", () => {
  it.each(["Partner Emeritus", "Emerita Partner", "Retired Partner", "Honorary Partner", "Former General Partner"])("%s is not counted", (t) => expect(partnerClass(t)).toBe("other"));
});
