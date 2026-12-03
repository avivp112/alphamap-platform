import { describe, it, expect } from "vitest";
import { partnerClass, isFullName, isGroupLabel } from "./partners.ts";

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

describe("partnerClass: the owner's rule (2026-11-30)", () => {
  it.each([["Investment Partner", "partner"], ["Partner, Capital Markets", "partner"], ["General Partner", "partner"], ["Founding Partner", "partner"]])("%s counts", (t, c) => expect(partnerClass(t)).toBe(c));
  it.each([["Advisory Partner", "advisor"], ["Limited Partner", "other"], ["Partner Relations", "other"], ["Partner Acceleration", "other"], ["Partnerships Manager", "other"], ["Head of Partnerships", "other"], ["Scout", "advisor"], ["Operating Partner", "operating_partner"], ["Venture Partner", "venture_partner"]])("%s → %s", (t, c) => expect(partnerClass(t)).toBe(c));
  it.each(["Early", "Growth", "Investment", "Investment Team", "Investment All", "All"])("%s is a group label, not a role", (t) => expect(isGroupLabel(t)).toBe(true));
  it("real titles are not group labels", () => { expect(isGroupLabel("Partner")).toBe(false); expect(isGroupLabel("Investment Partner")).toBe(false); expect(isGroupLabel("Investor, Early")).toBe(false); });
});

describe("partnerClass: Partner, <non-investing field>", () => {
  it.each(["Partner, Capital Formation", "Partner, Research", "Partner, Investor Relations", "Partner & Head of Platform", "Partner, Talent", "Partner, Operations", "Partner, Finance", "Partner, Legal", "Partner, Community", "Partner, Marketing"])("%s is other", (t) => expect(partnerClass(t)).toBe("other"));
  it.each(["Partner", "Partner, Capital Markets", "Partner, Seed", "Partner, Healthcare", "Investment Partner"])("%s still counts", (t) => expect(partnerClass(t)).toBe("partner"));
});

import { seniorityOf } from "./partners.ts";
describe("seniorityOf: the owner's rule (2026-11-30)", () => {
  it.each(["Partner", "General Partner", "Managing Partner", "Founding Partner", "Investment Partner", "Partner, Healthcare", "Managing Director", "Managing Director Investments", "Senior Managing Director", "Managing Director, DeVC", "Founder and Investor Investments", "Co-Founder & Managing Partner", "Founder & General Partner"])("%s → senior_investor", (t) => expect(seniorityOf(t)).toBe("senior_investor"));
  it.each(["Managing Director, Finance", "Managing Director, Platform", "Platform Managing Director", "Director", "Venture Partner", "Operating Partner", "Advisory Partner", "Scout", "Limited Partner", "Partner, Capital Formation", "Partner, Research", "Partner Relations", "Principal", "Vice President", "Associate", "Founder & CEO", "Partner Emeritus", "CFO"])("%s → other", (t) => expect(seniorityOf(t)).toBe("other"));
  it("no title → unknown", () => { expect(seniorityOf("")).toBe("unknown"); });
});

describe("more non-investing fields (Lux 'Partner, Accounting')", () => {
  it.each(["Partner, Accounting", "Partner, Tax", "Partner, Fund Operations", "Partner, Communications", "Partner, Recruiting"])("%s → other", (t) => { expect(partnerClass(t)).toBe("other"); expect(seniorityOf(t)).toBe("other"); });
  it("Managing Director, Accounting is not a senior investor", () => expect(seniorityOf("Managing Director, Accounting")).toBe("other"));
});

describe("a Partner whose own job is not investing (Craft's 'Partner & COO')", () => {
  it.each(["Partner & COO", "Partner and CFO", "Partner, Chief Operating Officer", "Partner & Head of Platform"])("%s → other", (t) => expect(seniorityOf(t)).toBe("other"));
  it.each(["General Partner & CFO", "Managing Partner and COO", "Partner & Chief Investment Officer", "Partner"])("%s → senior_investor", (t) => expect(seniorityOf(t)).toBe("senior_investor"));
});

describe("a non-investing field BEFORE 'Partner' (Hetz 'Business Development Partner')", () => {
  it.each(["Business Development Partner", "Research Partner", "Talent Partner", "Sales Partner", "Investor Relations Partner"])("%s → other", (t) => expect(seniorityOf(t)).toBe("other"));
  it.each(["Investment Partner", "Founding Partner", "Managing Partner", "Venture Partner"].filter((t) => t !== "Venture Partner"))("%s still counts", (t) => expect(seniorityOf(t)).toBe("senior_investor"));
});

describe("a Partner whose own job is a chief / head of something that is not investing", () => {
  it.each(["Partner & Head of IR", "Partner & Chief Product Officer", "Partner & Head of People", "Partner, Chief Technology Officer"])("%s → other", (t) => expect(seniorityOf(t)).toBe("other"));
  it.each(["Partner & Chief Investment Officer", "General Partner & Head of IR"])("%s stays a senior investor", (t) => expect(seniorityOf(t)).toBe("senior_investor"));
});

describe("tier-2 review: Partner, Propulsion; AI Partner", () => {
  it("'Partner, Propulsion' (a platform team) and 'AI Partner' (practitioners) are other; 'Partner, Investing' is senior", () => {
    expect(seniorityOf("Partner, Propulsion")).toBe("other"); expect(seniorityOf("AI Partner")).toBe("other"); expect(seniorityOf("Partner, Investing")).toBe("senior_investor"); expect(seniorityOf("Partner, Investing & Research")).toBe("senior_investor");
  });
});

import { namesAnotherOrganization } from "./partners.ts";
describe("a title that names another organisation is not a role in the firm (8VC's page of friends)", () => {
  it.each([["Managing Director, Granaria Holdings", true], ["EVP and CIO, Schneider", true], ["Founder, Intuit", true], ["VC, Magi Ventures", true], ["Partner, Healthcare", false], ["Managing Director, Finance", false], ["Partner, Investing", false], ["General Partner", false], ["Vice President, DeVC Investments", false]])("%s → %s", (t, want) => expect(namesAnotherOrganization(t as string, "8VC")).toBe(want));
  it("the firm's own name after the comma is its own", () => { expect(namesAnotherOrganization("Partner, Bain Capital Ventures", "Bain Capital Ventures")).toBe(false); expect(seniorityOf("Managing Director, Granaria Holdings", "8VC")).toBe("other"); expect(partnerClass("Managing Director, Granaria Holdings", "8VC")).toBe("advisor"); });
});

describe("isFullName: initials as a first name", () => {
  it.each([["A.J. Aldana", true], ["M.G. Thibaut", true], ["J.R. Smith", true], ["C.J. Fitzgerald", true], ["Jane Smith", true], ["Jane Q. Smith", true], ["Dana", false], ["J. Smith", false], ["Smith", false], ["jane@x.com", false], ["A.J.", false]])("%s → %s", (n, want) => expect(isFullName(n as string)).toBe(want));
});

describe("tier-3 review: Board Partner, Partner Portfolio Success", () => { it.each(["Board Partner", "Advisory Partner", "Partner, Portfolio Success"])("%s → other", (t) => expect(seniorityOf(t)).toBe("other")); });
