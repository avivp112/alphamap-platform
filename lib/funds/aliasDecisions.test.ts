import { describe, it, expect } from "vitest";
import { parseDecision, parseCandidateDecisions, parseReview, resolveAliases, splitMultiInvestor } from "./aliasDecisions.ts";
import { investorKey } from "./investorNames.ts";

describe("parseDecision", () => {
  it("reads the three decisions", () => {
    expect(parseDecision("separate").kind).toBe("separate");
    expect(parseDecision("same: SoftBank Vision Fund")).toMatchObject({ kind: "same", target: "SoftBank Vision Fund" });
    expect(parseDecision("not_institution").kind).toBe("not_institution");
  });
  it("לבדוק never merges, also inside same:", () => {
    expect(parseDecision("לבדוק").kind).toBe("check");
    expect(parseDecision("same: SoftBank Group (לבדוק)")).toMatchObject({ kind: "check", target: "SoftBank Group" });
  });
  it("keeps the hint of a separate", () => expect(parseDecision("separate (היום HongShan)").hint).toBe("היום HongShan"));
  it("פיצול", () => expect(parseDecision("פיצול: שני משקיעים").kind).toBe("split"));
});

describe("parseCandidateDecisions", () => {
  it("splits on ' ; ' and on the arrow", () => {
    const c = parseCandidateDecisions("Accel Partners → same ; Accel-KKR → separate ; Accel Ventures → לבדוק");
    expect(c.map((x) => [x.name, x.dec.kind])).toEqual([["Accel Partners", "same"], ["Accel-KKR", "separate"], ["Accel Ventures", "check"]]);
  });
});

describe("parseReview + resolveAliases", () => {
  const rows = [
    { name: "Accel", decision: "separate", candidate_decisions: "Accel Partners → same ; Accel-KKR → separate ; Accel Ventures → לבדוק ; Accel India → same", note: "" },
    { name: "Accel Partners", decision: "same: Accel", candidate_decisions: "", note: "" },
    { name: "Iconiq Growth", decision: "same: Iconiq Capital", candidate_decisions: "ICONIQ → same: Iconiq Capital", note: "" },
    { name: "Sequoia Capital", decision: "separate", candidate_decisions: "Sequoia Capital India → same: Peak XV Partners ; Sequoia → same", note: "" },
    { name: "Gaingels", decision: "not_institution", candidate_decisions: "", note: "" },
  ];
  const p = parseReview(rows);
  const r = resolveAliases(p.assignments);
  it("merges what is decided", () => {
    const m = Object.fromEntries(r.merged.map((x) => [x.alias, x.final]));
    expect(m["Accel Partners"]).toBe("Accel"); expect(m["Accel India"]).toBe("Accel"); expect(m["ICONIQ"]).toBe("Iconiq Capital"); expect(m["Sequoia Capital India"]).toBe("Peak XV Partners"); expect(m["Sequoia"]).toBe("Sequoia Capital");
  });
  it("never merges separate / לבדוק", () => {
    expect(r.merged.some((x) => x.alias === "Accel-KKR" || x.alias === "Accel Ventures")).toBe(false);
    expect(p.check).toEqual([{ a: "Accel", b: "Accel Ventures", why: "לבדוק" }]);
    expect(p.separate).toEqual([{ a: "Accel", b: "Accel-KKR" }]);
  });
  it("not_institution is out", () => expect(p.notInstitution).toEqual(["Gaingels"]));
  it("an alias sent to two canonicals is a contradiction and is not merged", () => {
    const c = resolveAliases([
      { alias: "Greylock", target: "Greylock Partners", source: "queue_removed_on_list", row: "x", uncertain: false, note: "" },
      { alias: "Greylock Partners", target: "Greylock", source: "review_top_decided", row: "y", uncertain: false, note: "" },
      { alias: "Foo", target: "A", source: "s1", row: "r", uncertain: false, note: "" },
      { alias: "Foo", target: "B", source: "s2", row: "r", uncertain: false, note: "" },
    ]);
    expect(c.merged).toEqual([]);
    expect(c.contradictions.map((x) => x.kind).sort()).toEqual(["direction", "direction", "two_canonicals"]);
  });
  it("follows a chain", () => {
    const c = resolveAliases([{ alias: "A", target: "B", source: "s", row: "r", uncertain: false, note: "" }, { alias: "B", target: "C", source: "s", row: "r", uncertain: false, note: "" }]);
    expect(Object.fromEntries(c.merged.map((x) => [x.alias, x.final]))).toEqual({ A: "C", B: "C" });
  });
  it("an uncertain alias is listed apart", () => {
    const c = resolveAliases([{ alias: "SoftBank", target: "SoftBank Group", source: "s", row: "r", uncertain: true, note: "" }]);
    expect(c.merged).toEqual([]); expect(c.uncertain).toHaveLength(1);
  });
});

describe("splitMultiInvestor", () => {
  const known = new Set(["new enterprise associates", "sr one", "kohlberg kravis roberts", "accel", "index ventures"].map((k) => investorKey(k).exact_key));
  it("splits two known investors", () => {
    expect(splitMultiInvestor("New Enterprise Associates (NEA) and SR One", known)).toEqual(["New Enterprise Associates", "SR One"]);
    expect(splitMultiInvestor("Accel & Index Ventures", known)).toEqual(["Accel", "Index Ventures"]);
  });
  it("does not split one firm's name", () => {
    expect(splitMultiInvestor("Kohlberg Kravis Roberts & Co.", known)).toBeNull();
    expect(splitMultiInvestor("Kleiner Perkins Caufield & Byers", known)).toBeNull();
    expect(splitMultiInvestor("Hellman & Friedman", known)).toBeNull();
  });
});
