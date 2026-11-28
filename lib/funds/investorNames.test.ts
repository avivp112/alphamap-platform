import { describe, it, expect } from "vitest";
import { genericDescription, investorKey, hostOf, ambiguousClusters, splitLeadInvestors, looksLikePerson, looksLikeAngelGroup, looksLikePlaceholder, candidatePairs } from "./investorNames.ts";

describe("investorKey — conservative", () => {
  it("keeps Index / Index Ventures / Index Capital as three different exact keys", () => {
    const ks = ["Index", "Index Ventures", "Index Capital"].map(investorKey);
    expect(new Set(ks.map((k) => k.exact_key)).size).toBe(3);
    expect(new Set(ks.map((k) => k.loose_key))).toEqual(new Set(["index"]));
  });
  it("removes legal suffixes only", () => {
    expect(investorKey("Accel Partners, L.P.").exact_key).toBe("accel partners");
    expect(investorKey("Hellman & Friedman LLC").exact_key).toBe("hellman and friedman");
    expect(investorKey("Étoile & Co. L.L.C.").exact_key).toBe("etoile and");
    expect(investorKey("Atomico GmbH").exact_key).toBe("atomico");
  });
  it("does not strip fund numbers from the exact key; offers a candidate parent instead", () => {
    const k = investorKey("Sequoia Capital Fund VII L.P.");
    expect(k.exact_key).toBe("sequoia capital fund vii");
    expect(k.firm_candidate_key).toBe("sequoia capital");
    expect(k.fund_series).toBe(7);
    expect(investorKey("Index Ventures Growth VI").firm_candidate_key).toBe("index ventures growth");
  });
  it("does not eat a name that is only a numeral or only a legal word", () => {
    expect(investorKey("IV").exact_key).toBe("iv");
    expect(investorKey("Ltd").exact_key).toBe("ltd");
    expect(investorKey("Group 11").firm_candidate_key).toBe("group");   // a candidate only; never merged
  });
  it("a plain firm has no parent candidate", () => expect(investorKey("Accel").firm_candidate_key).toBeNull());
});

describe("splitLeadInvestors", () => {
  it("splits several names", () => expect(splitLeadInvestors("Accel, Index Ventures; Sequoia")).toEqual(["Accel", "Index Ventures", "Sequoia"]));
  it("does not split before a legal suffix", () => expect(splitLeadInvestors("Bain Capital, LP, Accel")).toEqual(["Bain Capital, LP", "Accel"]));
  it("empty", () => { expect(splitLeadInvestors(null)).toEqual([]); expect(splitLeadInvestors(" ")).toEqual([]); });
});

describe("hints", () => {
  it("looksLikePerson flags people, not obvious firms", () => {
    expect(looksLikePerson("Jane Smith")).toBe(true);
    expect(looksLikePerson("Index Ventures")).toBe(false);
    expect(looksLikePerson("Accel")).toBe(false);
    expect(looksLikePerson("Y Combinator")).toBe(false);
    expect(looksLikePerson("Kleiner Perkins")).toBe(true);   // a known false positive: the script only applies the hint to rare names not on the list
  });
  it("angel groups", () => { expect(looksLikeAngelGroup("Tel Aviv Angels")).toBe(true); expect(looksLikeAngelGroup("Accel")).toBe(false); expect(looksLikeAngelGroup("SV Angel")).toBe(false); expect(looksLikeAngelGroup("The Games Syndicate")).toBe(true); });
  it("organisations the first version took for people (12 of 20 in the sample)", () => {
    for (const n of ["Cognition Foundry", "High Alpha", "Current Yield", "Coca-Cola HBC", "Newton Biocapital", "Natural Resources Canada", "Insulet Corporation", "The Engine", "Good Friends", "Mirae Asset", "Aristocrat Leisure", "Cohen Circle", "Sagard NewGen", "Cox Farms", "Pamtrima Aviation AB", "Galia Gestion", "Positivo Tecnologia"]) expect(looksLikePerson(n)).toBe(false);
  });
  it("people are still people", () => { for (const n of ["Evan Cheng", "Fabian Axthelm", "Dave Tisch", "Navin Honagudi", "Christine Herron", "Laurent Asscher", "Stanley Druckenmiller", "Marijn Dekkers", "Bill Gates", "Jack Altman", "Mark Cuban"]) expect(looksLikePerson(n)).toBe(true); });
  it("firms named like people are not people", () => { for (const n of ["General Atlantic", "Goldman Sachs", "Thoma Bravo", "Warburg Pincus", "QED Investors"]) expect(looksLikePerson(n)).toBe(false); });
});

describe("hostOf", () => {
  it("strips scheme, www and path", () => expect(hostOf("https://www.indexventures.com/team")).toBe("indexventures.com"));
  it("accepts a bare domain, rejects junk", () => { expect(hostOf("accel.com")).toBe("accel.com"); expect(hostOf(null)).toBeNull(); });
});

describe("ambiguousClusters", () => {
  it("reports shared loose keys only", () => {
    expect(ambiguousClusters(["Index", "Index Ventures", "Accel"].map(investorKey))).toEqual([{ loose_key: "index", exact_keys: ["index", "index ventures"] }]);
  });
});

describe("looksLikePlaceholder", () => {
  it.each(["<UNKNOWN>", "Unknown", "The <UNKNOWN>", "undisclosed", "Not disclosed", "existing investors", "Angel investors", "13 other investors from HOMMA round", "Silicon Valley investors", "Ohio investors", "Series A expansion", "Group of investors"])("%s", (x) => expect(looksLikePlaceholder(x)).toBe(true));
  it.each(["Accel", "Index Ventures", "Investcorp", "Insight Partners", "Alumni Ventures", "Y Combinator", "QED Investors", "Viking Global Investors", "Ibex Investors"])("not %s", (x) => expect(looksLikePlaceholder(x)).toBe(false));
});

describe("candidatePairs", () => {
  const pairs = candidatePairs([
    ["Accel", 132], ["Accel Partners", 27], ["Accel India", 1], ["Andreessen Horowitz", 137], ["Andreesen Horowitz", 1], ["Andreessen Horowitz (a16z)", 9], ["a16z", 9],
    ["Insight Venture Partners", 13], ["IVP", 35], ["Index Ventures", 73], ["Index Capital", 2], ["Sequoia Capital", 139], ["Sequoia Capital Fund VII", 2],
  ].map(([raw, rounds]) => ({ raw: raw as string, rounds: rounds as number })));
  const has = (a: string, b: string, reason?: string) => pairs.some((p) => ((p.a === a && p.b === b) || (p.a === b && p.b === a)) && (!reason || p.reason === reason));
  it("finds the obvious candidates", () => {
    expect(has("Accel", "Accel Partners")).toBe(true);
    expect(has("Accel", "Accel India", "token_prefix")).toBe(true);
    expect(has("Andreessen Horowitz", "Andreesen Horowitz", "typo")).toBe(true);
    expect(has("Andreessen Horowitz", "Andreessen Horowitz (a16z)")).toBe(true);   // found as a token prefix first; the pair is what matters
    expect(has("a16z", "Andreessen Horowitz (a16z)", "parenthetical_alias")).toBe(true);
    expect(has("Insight Venture Partners", "IVP", "initialism")).toBe(true);
    expect(has("Sequoia Capital", "Sequoia Capital Fund VII")).toBe(true);
  });
  it("does not call different firms typos of each other", () => {
    const p2 = candidatePairs([["Thrive Capital", 32], ["Tribe Capital", 10], ["Volition Capital", 4], ["Volution Capital", 1], ["Intel Capital", 40], ["Inven Capital", 2], ["Softbank Vision Fund 2", 48], ["SoftBank Vision Fund II", 9]].map(([raw, rounds]) => ({ raw: raw as string, rounds: rounds as number })));
    const bad = (a: string, b: string) => p2.some((p) => p.reason === "typo" && ((p.a === a && p.b === b) || (p.a === b && p.b === a)));
    expect(bad("Thrive Capital", "Tribe Capital")).toBe(false);
    expect(bad("Volition Capital", "Volution Capital")).toBe(false);
    expect(bad("Intel Capital", "Inven Capital")).toBe(false);
  });
  it("lists Index Ventures / Index Capital as a CANDIDATE pair for a human; nothing here merges", () => {
    expect(has("Index Ventures", "Index Capital", "same_loose_key")).toBe(true);
    expect(investorKey("Index Ventures").exact_key).not.toBe(investorKey("Index Capital").exact_key);
  });
});

describe("review of 2026-11-28", () => {
  it("the six organisations Aviv found among the sampled individuals are not people", () => {
    for (const n of ["Grupo Ribera", "Newtree Impact", "Farmabase Saude Animal", "Thiel Fellowship", "European Union", "Bullinger Enterprises"]) expect(looksLikePerson(n)).toBe(false);
  });
  it("his 14 correct people are still people", () => {
    for (const n of ["Maynard Webb", "Ratmir Timashev", "Seth Goldstein", "Diogo Mónica", "Grace Cassy", "Wang Xiaochuan", "Christine Herron", "Shervin Pishevar", "Yuval Tal", "Ben Ling", "Trevor Wright", "Gaurav Juneja", "Xiaoyin Zhang"]) expect(looksLikePerson(n)).toBe(true);
  });
  it("Business angels is a generic description, the number is information only", () => {
    expect(genericDescription("Business angels")).toEqual({ generic: true, count: null });
    expect(genericDescription("Business angels (6)")).toEqual({ generic: true, count: 6 });
    expect(genericDescription("Tel Aviv Angels").generic).toBe(false);
  });
});
