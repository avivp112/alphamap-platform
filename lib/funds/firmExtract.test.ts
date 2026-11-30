import { describe, it, expect } from "vitest";
import { buildLabeledSources, type RawSearchResult } from "../enrichment/sources.ts";
import { processFirmExtractionResponse, buildFirmExtractionRequest, firmExtractionTool } from "./firmExtract.ts";

const raw = (url: string, content: string): RawSearchResult => ({ url, content, provider: "jina", query_label: "website" });
const HOME = `Acme Ventures is a venture capital firm headquartered in London, United Kingdom. We invest in pre-seed and seed stage companies across Europe in fintech and climate. Founded in 2012, we manage over $500M as of June 2025. Typical cheques range from $500K to $3M. Pitch us at pitch@acme.vc.`;
const TEAM = `Our team\nJane Smith — Managing Partner. Former founder of Payly.\nBob Lee — Venture Partner\nCarol Ng — Principal\nDana — Partner\nEve Adams — Operating Partner`;
const PORT = `Portfolio\nCurrent\n![Payly logo](payly.png)\nZenith Robotics\nExits\nOldCo\nAnother Exit`;
const sources = buildLabeledSources([raw("https://acme.vc/", HOME), raw("https://acme.vc/team", TEAM), raw("https://acme.vc/portfolio", PORT)], "acme.vc");
const firm = { name: "Acme Ventures", website: "https://acme.vc", given_type: "vc" };
const W = (n: number) => `W${n}`;

describe("processFirmExtractionResponse", () => {
  const input = {
    investor_type: { value: "vc", source_id: W(1), evidence_quote: "Acme Ventures is a venture capital firm headquartered in London, United Kingdom." },
    description: { value: "x", source_id: W(1), evidence_quote: "Acme Ventures is a venture capital firm headquartered in London, United Kingdom." },
    headquarters: { city: "London", country: "United Kingdom", source_id: W(1), evidence_quote: "Acme Ventures is a venture capital firm headquartered in London, United Kingdom." },
    founded_year: { value: 2012, source_id: W(1), evidence_quote: "Founded in 2012, we manage over $500M as of June 2025." },
    stages: { value: ["Pre-Seed", "Seed", "Series A"], source_id: W(1), evidence_quote: "We invest in pre-seed and seed stage companies across Europe in fintech and climate." },
    sectors: { value: ["fintech", "climate", "biotech"], source_id: W(1), evidence_quote: "We invest in pre-seed and seed stage companies across Europe in fintech and climate." },
    check_size: { value: "$500K to $3M", source_id: W(1), evidence_quote: "Typical cheques range from $500K to $3M." },
    aum: { value: "over $500M", as_of: "2025-06", source_id: W(1), evidence_quote: "Founded in 2012, we manage over $500M as of June 2025." },
    accepts_pitches: { pitch_url: "pitch@acme.vc", source_id: W(1), evidence_quote: "Pitch us at pitch@acme.vc." },
    partners: [
      { full_name: "Jane Smith", title: "Managing Partner", background: "Former founder of Payly", source_id: W(2), evidence_quote: "Jane Smith — Managing Partner. Former founder of Payly." },
      { full_name: "Bob Lee", title: "Venture Partner", source_id: W(2), evidence_quote: "Bob Lee — Venture Partner" },
      { full_name: "Carol Ng", title: "Principal", source_id: W(2), evidence_quote: "Carol Ng — Principal" },
      { full_name: "Dana", title: "Partner", source_id: W(2), evidence_quote: "Dana — Partner" },
      { full_name: "Eve Adams", title: "Operating Partner", source_id: W(2), evidence_quote: "Eve Adams — Operating Partner" },
      { full_name: "Zed Invented", title: "Managing Partner", source_id: W(2), evidence_quote: "Zed Invented — Managing Partner" },
    ],
    portfolio: [
      { company_name: "Payly", section: "current", source_id: W(3) }, { company_name: "Zenith Robotics", section: "current", source_id: W(3) },
      { company_name: "OldCo", section: "exits", source_id: W(3) }, { company_name: "Invented Corp", section: "current", source_id: W(3) },
    ],
  };
  const r = processFirmExtractionResponse(input, sources, firm);
  const got = (f: string) => r.accepted.find((a) => a.field === f);
  const dropped = (f: string, v?: string) => r.dropped.find((d) => d.field === f && (!v || d.value.includes(v)));

  it("accepts the stated facts with their quote and source", () => {
    expect(got("investor_type")?.value).toBe("vc"); expect(got("headquarters")?.value).toBe("London, United Kingdom"); expect(got("founded_year")?.value).toBe("2012"); expect(got("check_size")?.value).toBe("$500K to $3M");
    expect(got("headquarters")?.source_url).toBe("https://acme.vc/"); expect(got("headquarters")?.source_type).toBe("company_site");
  });
  it("stages are what the quote names: a stage the model adds but the quote does not name is not in the value", () => { expect(got("stages")?.value).toBe("Pre-Seed | Seed"); });
  it("a sector not in the quote is dropped (biotech)", () => { expect(got("sectors")?.value).toBe("fintech | climate"); expect(dropped("sectors", "biotech")?.reason).toBe("item_not_in_quote"); });
  it("AUM is kept as written, with the date the source gives", () => { expect(got("aum")?.value).toBe("over $500M"); expect(got("aum")?.extra?.as_of).toBeTruthy(); expect(got("aum")?.extra?.as_of).toMatch(/2025/); });
  it("a generic pitch address is kept", () => expect(got("accepts_pitches")?.value).toBe("pitch@acme.vc"));
  it("partners: full names, titles as written, only Partner-level counted", () => {
    const p = Object.fromEntries(r.partners.map((x) => [x.full_name, x]));
    expect(p["Jane Smith"]).toMatchObject({ role_class: "partner", counted: true, background: "Former founder of Payly" });
    expect(p["Bob Lee"]).toMatchObject({ role_class: "venture_partner", counted: false });
    expect(p["Carol Ng"]).toMatchObject({ role_class: "other", counted: false });
    expect(p["Eve Adams"]).toMatchObject({ role_class: "operating_partner", counted: false });
    expect(dropped("partner", "Dana")?.reason).toBe("not_a_full_name");
    expect(dropped("partner", "Zed Invented")?.reason).toBe("quote_not_in_source");
  });
  it("portfolio: separated into active / exited by the site's own headings; an invented company is dropped", () => {
    const c = Object.fromEntries(r.portfolio.map((x) => [x.company_name, x.status]));
    expect(c).toMatchObject({ Payly: "active", "Zenith Robotics": "active", OldCo: "exited" });
    expect(dropped("portfolio", "Invented Corp")?.reason).toBe("name_not_on_the_page");
  });
});

describe("rules", () => {
  const base = (patch: object) => processFirmExtractionResponse(patch, sources, { name: "Acme Ventures", website: "https://acme.vc" });
  it("a city only and no explicit statement is an office (country marked), never the headquarters", () => {
    const s2 = buildLabeledSources([raw("https://acme.vc/", "Our office is on Fleet Street in London. We back founders.")], "acme.vc");
    const r = processFirmExtractionResponse({ headquarters: { city: "London", country: "United Kingdom", source_id: "W1", evidence_quote: "Our office is on Fleet Street in London." } }, s2, { name: "Acme Ventures", website: "https://acme.vc" });
    expect(r.accepted.find((a) => a.field === "headquarters")).toBeUndefined(); expect(r.accepted.find((a) => a.field === "office")?.extra?.country_basis).toBe("given_by_model_not_in_quote");
  });
  it("a value without a quote is dropped", () => expect(base({ check_size: { value: "$1M", source_id: "W1", evidence_quote: "" } }).dropped[0].reason).toBe("no_source_or_quote"));
  it("an invented quote is dropped", () => expect(base({ check_size: { value: "$9M", source_id: "W1", evidence_quote: "We write cheques of $9M in every deal." } }).dropped[0].reason).toBe("evidence_mismatch"));
  it("a quote about another firm on a third-party page is dropped (subject)", () => {
    const s3 = buildLabeledSources([{ url: "https://techblog.example/post", content: "Rival Capital was founded in 2005 in Paris.", provider: "serper", query_label: "x" }], "acme.vc");
    const r = processFirmExtractionResponse({ founded_year: { value: 2005, source_id: "S1", evidence_quote: "Rival Capital was founded in 2005 in Paris." } }, s3, { name: "Acme Ventures", website: "https://acme.vc" });
    expect(r.dropped[0].reason).toBe("subject_not_the_firm");
  });
  it("an investor type that differs from Aviv's is flagged, not changed", () => {
    const r = processFirmExtractionResponse({ investor_type: { value: "pe", source_id: "W1", evidence_quote: "Acme Ventures is a venture capital firm headquartered in London." } }, sources, { name: "Acme Ventures", website: "https://acme.vc", given_type: "vc" });
    expect(r.dropped[0].reason).toBe("quote_does_not_say_it");
    const r2 = processFirmExtractionResponse({ investor_type: { value: "vc", source_id: "W1", evidence_quote: "Acme Ventures is a venture capital firm headquartered in London, United Kingdom." } }, sources, { name: "Acme Ventures", website: "https://acme.vc", given_type: "cvc" });
    expect(r2.flags[0]).toMatch(/type_differs/);
  });
  it("a portfolio page without headings is all 'listed_in_portfolio'", () => {
    const s4 = buildLabeledSources([raw("https://acme.vc/portfolio", "Our companies\nPayly\nZenith Robotics")], "acme.vc");
    const r = processFirmExtractionResponse({ portfolio: [{ company_name: "Payly", section: "unspecified", source_id: "W1" }, { company_name: "Zenith Robotics", section: "unspecified", source_id: "W1" }] }, s4, { name: "Acme Ventures", website: "https://acme.vc" });
    expect(r.portfolio.map((p) => p.status)).toEqual(["listed_in_portfolio", "listed_in_portfolio"]); expect(r.flags[0]).toMatch(/not_separated/);
  });
  it("the request forces the tool and carries the sources", () => {
    const req = buildFirmExtractionRequest({ name: "Acme Ventures", website: "https://acme.vc" }, sources, "claude-haiku-5-5") as any;
    expect(req.tool_choice).toEqual({ type: "tool", name: "save_firm_extraction" }); expect(req.messages[0].content).toContain("[W2] https://acme.vc/team"); expect(req.temperature).toBeUndefined();
  });
});

describe("headquarters with a US state, general contact vs pitches", () => {
  const src = buildLabeledSources([raw("https://t.vc/contact", "T Capital contact page. T Capital office: 1 Main Street, New York, NY 10001. T Capital general correspondence: info@t.vc")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("an address 'New York, NY' is an office (city + US state), never the headquarters", () => {
    const r = processFirmExtractionResponse({ headquarters: { city: "New York", country: "United States", source_id: "W1", evidence_quote: "T Capital office: 1 Main Street, New York, NY 10001." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "office")?.value).toBe("New York, United States"); expect(r.accepted.find((a) => a.field === "headquarters")).toBeUndefined();
  });
  it("does not accept a state for a non-US country", () => {
    const r = processFirmExtractionResponse({ headquarters: { city: "New York", country: "Germany", source_id: "W1", evidence_quote: "T Capital office: 1 Main Street, New York, NY 10001." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "headquarters")).toBeUndefined();
  });
  it("a general address is general_contact, not accepts_pitches", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "info@t.vc", source_id: "W1", evidence_quote: "T Capital general correspondence: info@t.vc" } }, src, firm);
    expect(r.accepted.map((a) => a.field)).toEqual(["general_contact"]);
  });
});

describe("general addresses and absent values", () => {
  const src = buildLabeledSources([raw("https://t.vc/contact", "T Capital contact page. T Capital invites founders: send us your deck at contactus@t.vc. Founded: unknown")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("contactus@ is a general address, not a personal one", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "contactus@t.vc", source_id: "W1", evidence_quote: "T Capital invites founders: send us your deck at contactus@t.vc." } }, src, firm);
    expect(r.accepted.map((a) => a.field)).toEqual(["accepts_pitches"]);
  });
  it("a founded_year of 0 means 'not stated' and is not a rejection", () => {
    const r = processFirmExtractionResponse({ founded_year: { value: 0, source_id: "W1", evidence_quote: "x" } }, src, firm);
    expect(r.dropped.length).toBe(0);
  });
  it("a rejected partner keeps the model's title and quote for diagnosis", () => {
    const r = processFirmExtractionResponse({ partners: [{ full_name: "Jane Smith", title: "General Partner", source_id: "W1", evidence_quote: "Jane Smith ###### GP" }] }, src, firm);
    expect(r.dropped[0].quote).toContain("General Partner");
  });
});

describe("partners whose title is a group label or missing; relative pitch links", () => {
  const src = buildLabeledSources([raw("https://t.vc/team", "T Capital team\nCoen Armstrong Early\nJane Smith General Partner\nApply at [apply](/apply) to pitch T Capital.")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("keeps the person with an unknown role, never counted", () => {
    const r = processFirmExtractionResponse({ partners: [
      { full_name: "Coen Armstrong", title: "Early", source_id: "W1", evidence_quote: "Coen Armstrong Early" },
      { full_name: "Jane Smith", title: "General Partner", source_id: "W1", evidence_quote: "Jane Smith General Partner" }] }, src, firm);
    const coen = r.partners.find((p) => p.full_name === "Coen Armstrong")!;
    expect(coen.role_class).toBe("unknown"); expect(coen.title).toBe(""); expect(coen.counted).toBe(false);
    expect(r.partners.find((p) => p.full_name === "Jane Smith")!.counted).toBe(true);
  });
  it("an absolute pitch link whose path is on the page is accepted", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "https://t.vc/apply", source_id: "W1", evidence_quote: "Apply at [apply](/apply) to pitch T Capital." } }, src, firm);
    expect(r.accepted.map((a) => a.field)).toEqual(["accepts_pitches"]);
  });
});

describe("a person's card: the name and the title on separate lines", () => {
  const src = buildLabeledSources([raw("https://t.vc/team", "T Capital team\n\n### Taylor Brandt\nSan Francisco\nPartner, Early\n\n### Linda Brosig\nLondon\nInvestor, Growth")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("accepts the title found in the card, with the card as the quote", () => {
    const r = processFirmExtractionResponse({ partners: [{ full_name: "Taylor Brandt", title: "Partner, Early", source_id: "W1", evidence_quote: "San Francisco Partner, Early" }] }, src, firm);
    expect(r.partners[0].role_class).toBe("partner"); expect(r.partners[0].quote).toContain("Taylor Brandt"); expect(r.partners[0].quote).toContain("Partner, Early");
  });
  it("a name that is not on the page is still rejected", () => {
    const r = processFirmExtractionResponse({ partners: [{ full_name: "Zed Invented", title: "General Partner", source_id: "W1", evidence_quote: "Zed Invented General Partner" }] }, src, firm);
    expect(r.partners.length).toBe(0); expect(r.dropped[0].reason).toBe("quote_not_in_source");
  });
  it("the neighbour's title is not borrowed for a title that is not in the card", () => {
    const r = processFirmExtractionResponse({ partners: [{ full_name: "Linda Brosig", title: "General Partner", source_id: "W1", evidence_quote: "London General Partner" }] }, src, firm);
    expect(r.partners[0].role_class).toBe("unknown"); expect(r.partners[0].counted).toBe(false);
  });
});

describe("seniority is on the person, the title stays as written", () => {
  const src = buildLabeledSources([raw("https://t.vc/team", "T Capital team\nAbhishek Mohan Managing Director\nKim Lee Managing Director, Finance\nCoen Armstrong Early")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("a Managing Director on the investing side is a senior investor; one in finance is not; an unknown role is unknown", () => {
    const r = processFirmExtractionResponse({ partners: [
      { full_name: "Abhishek Mohan", title: "Managing Director", source_id: "W1", evidence_quote: "Abhishek Mohan Managing Director" },
      { full_name: "Kim Lee", title: "Managing Director, Finance", source_id: "W1", evidence_quote: "Kim Lee Managing Director, Finance" },
      { full_name: "Coen Armstrong", title: "Early", source_id: "W1", evidence_quote: "Coen Armstrong Early" }] }, src, firm);
    const by = (n: string) => r.partners.find((p) => p.full_name === n)!;
    expect(by("Abhishek Mohan").seniority).toBe("senior_investor"); expect(by("Abhishek Mohan").title).toBe("Managing Director");
    expect(by("Kim Lee").seniority).toBe("other"); expect(by("Coen Armstrong").seniority).toBe("unknown");
  });
});

describe("contact kinds: an address is never an invitation unless the quote says pitch", () => {
  const src = buildLabeledSources([raw("https://t.vc/contact", "T Capital. For general inquiries write to info@t.vc. Visit [contact](/contact). Founders: submit your pitch at hello@t.vc.")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("a general address is general_contact even when the quote does not mention the address", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "info@t.vc", source_id: "W1", evidence_quote: "T Capital. For general inquiries write to info@t.vc." } }, src, firm);
    expect(r.accepted.map((a) => a.field)).toEqual(["general_contact"]);
  });
  it("a link to the contact page alone is not stored", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "https://t.vc/contact", source_id: "W1", evidence_quote: "Visit [contact](/contact)." } }, src, firm);
    expect(r.accepted.length).toBe(0); expect(r.dropped[0].reason).toBe("only_a_link_to_a_contact_page");
  });
  it("the quote that invites pitches makes it accepts_pitches", () => {
    const r = processFirmExtractionResponse({ accepts_pitches: { pitch_url: "hello@t.vc", source_id: "W1", evidence_quote: "Founders: submit your pitch at hello@t.vc." } }, src, firm);
    expect(r.accepted.map((a) => a.field)).toEqual(["accepts_pitches"]);
  });
});

describe("whole words, not pieces; places; investing context", () => {
  const src = buildLabeledSources([
    raw("https://t.vc/", "T Capital is a venture firm. Domain Stage Status. We invest across Europe and Israel in fintech and climate."),
    raw("https://t.vc/portfolio/n8n", "n8n. Headquarters Berlin, Germany. T Capital is an investor."),
    raw("https://t.vc/team", "T Capital team. Location Bay Area Boston New York"),
  ], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("'AI' is not found inside 'Domain'", () => {
    const r = processFirmExtractionResponse({ sectors: { value: ["AI"], source_id: "W1", evidence_quote: "Domain Stage Status." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "sectors")).toBeUndefined(); expect(r.dropped[0].reason).toBe("item_not_in_quote");
  });
  it("a headquarters from a portfolio company's page is not the firm's", () => {
    const r = processFirmExtractionResponse({ headquarters: { city: "Berlin", country: "Germany", source_id: "W2", evidence_quote: "n8n. Headquarters Berlin, Germany." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "headquarters")).toBeUndefined();
  });
  it("offices listed as filters are not where the firm invests", () => {
    const r = processFirmExtractionResponse({ geographies: { value: ["Bay Area", "Boston", "New York"], source_id: "W3", evidence_quote: "Location Bay Area Boston New York" } }, src, firm);
    expect(r.accepted.find((a) => a.field === "geographies")).toBeUndefined(); expect(r.dropped.every((d) => d.reason === "quote_is_not_about_where_the_firm_invests")).toBe(true);
  });
  it("where the firm invests is accepted; a rejected value keeps the model's quote", () => {
    const r = processFirmExtractionResponse({ geographies: { value: ["Europe", "Israel", "Asia"], source_id: "W1", evidence_quote: "We invest across Europe and Israel in fintech and climate." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "geographies")?.value).toBe("Europe | Israel"); expect(r.dropped.find((d) => d.value === "Asia")?.quote).toContain("We invest across Europe");
  });
});

describe("founding statements", () => {
  const src = buildLabeledSources([raw("https://t.vc/", "T Capital is an early-stage venture capital firm. We began our journey in 2006.")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("'We began our journey in 2006' is a founding statement", () => {
    const r = processFirmExtractionResponse({ founded_year: { value: 2006, source_id: "W1", evidence_quote: "We began our journey in 2006." } }, src, firm);
    expect(r.accepted.find((a) => a.field === "founded_year")?.value).toBe("2006");
  });
});

describe("offices are a list; the headquarters only when a page says so (owner, 2026-12-01)", () => {
  const src = buildLabeledSources([raw("https://t.vc/contact", "T Capital contact. San Mateo, CA 94402. Bangalore, India. Port Louis, Mauritius. T Capital is headquartered in Singapore.")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  const o = (city: string, country: string, q: string) => ({ city, country, source_id: "W1", evidence_quote: q });
  it("three addresses are three offices and the headquarters stays empty", () => {
    const r = processFirmExtractionResponse({ offices: [o("San Mateo", "United States", "San Mateo, CA 94402."), o("Bangalore", "India", "Bangalore, India."), o("Port Louis", "Mauritius", "Port Louis, Mauritius.")] }, src, firm);
    expect(r.accepted.filter((a) => a.field === "office").map((a) => a.value)).toEqual(["San Mateo, United States", "Bangalore, India", "Port Louis, Mauritius"]);
    expect(r.accepted.find((a) => a.field === "headquarters")).toBeUndefined();
  });
  it("a page that says 'headquartered in' gives the headquarters", () => {
    const r = processFirmExtractionResponse({ headquarters: o("Singapore", "Singapore", "T Capital is headquartered in Singapore.") }, src, firm);
    expect(r.accepted.find((a) => a.field === "headquarters")?.value).toBe("Singapore, Singapore");
  });
  it("an office without its country in the quote is dropped; the same office twice is stored once", () => {
    const r = processFirmExtractionResponse({ offices: [o("Bangalore", "India", "Bangalore, India."), o("Bangalore", "India", "Bangalore, India."), o("Mumbai", "India", "San Mateo, CA 94402.")] }, src, firm);
    expect(r.accepted.filter((a) => a.field === "office")).toHaveLength(1); expect(r.dropped.some((d) => d.field === "office" && d.value === "Mumbai")).toBe(true);
  });
  it("FIELDS restricts the tool to the asked fields", () => {
    expect(Object.keys(firmExtractionTool(["offices"]).input_schema.properties)).toEqual(["offices"]);
  });
});

describe("offices keep the city when the country is not in the quote", () => {
  const firm = { name: "T Capital", website: "https://t.vc" };
  it("an office whose country is not in the quote is kept, marked", () => {
    const s2 = buildLabeledSources([raw("https://t.vc/contact", "T Capital offices: San Francisco · Tel Aviv · London")], "t.vc");
    const r = processFirmExtractionResponse({ offices: [{ city: "London", country: "United Kingdom", source_id: "W1", evidence_quote: "T Capital offices: San Francisco · Tel Aviv · London" }] }, s2, firm);
    const o = r.accepted.find((a) => a.field === "office"); expect(o?.value).toBe("London, United Kingdom"); expect(o?.extra?.country_basis).toBe("given_by_model_not_in_quote");
  });
});

describe("thesis points: the platform's restatement, carried by the firm's quote", () => {
  const src = buildLabeledSources([raw("https://t.vc/about", "T Capital about. We invest early, before it is obvious, when founders are just beginning to build. Fortune favors the brave.")], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  const pt = (point: string, q: string) => processFirmExtractionResponse({ thesis_points: [{ point, source_id: "W1", evidence_quote: q }] }, src, firm);
  const Q = "We invest early, before it is obvious, when founders are just beginning to build.";
  it("a supported restatement is accepted with its quote", () => {
    const r = pt("Invests early, before it is obvious, when founders are just beginning to build.", Q);
    expect(r.accepted.map((a) => a.field)).toEqual(["thesis_point"]); expect(r.accepted[0].quote).toBe(Q);
  });
  it("a point that says more than its quote is rejected", () => {
    const r = pt("Focuses on enterprise software companies in Europe with strong recurring revenue.", Q);
    expect(r.dropped[0].reason).toBe("point_not_supported_by_its_quote");
  });
  it("a point in the first person, or without a quote of the firm, is rejected", () => {
    expect(pt("We invest early when founders begin to build.", Q).dropped[0].reason).toBe("point_not_in_the_third_person");
    expect(pt("Invests early when founders begin to build something new.", "Invented sentence the page never contains at all.").dropped[0].reason).toBe("evidence_mismatch");
  });
});

describe("thesis points: stems and where the quote stands", () => {
  const src = buildLabeledSources([
    raw("https://t.vc/about", "T Capital about. We lead or co-lead many of our investments in early stage companies."),
    raw("https://t.vc/news/fieldai", "FieldAI. T Capital news. FieldAI's most important choice may be that it treats uncertainty as the starting point."),
    raw("https://t.vc/portfolio", "T Capital is a specialist fund investing in data infrastructure, cybersecurity and the space between."),
  ], "t.vc");
  const firm = { name: "T Capital", website: "https://t.vc" };
  const run = (point: string, sid: string, q: string) => processFirmExtractionResponse({ thesis_points: [{ point, source_id: sid, evidence_quote: q }] }, src, firm);
  it("'leads' is supported by 'lead'", () => {
    expect(run("Leads or co-leads many of its early-stage investments.", "W1", "We lead or co-lead many of our investments in early stage companies.").accepted.map((a) => a.field)).toEqual(["thesis_point", "stage_band"]);   // "early stage" is a band, kept as stage_band
  });
  it("a quote about another company on a news page is rejected", () => {
    expect(run("Treats uncertainty as the starting point for robotics investments.", "W2", "FieldAI's most important choice may be that it treats uncertainty as the starting point.").dropped[0].reason).toBe("about_another_company_on_a_portfolio_or_news_page");
  });
  it("a quote that opens with the firm's name on a portfolio page is about the firm", () => {
    expect(run("Specialist fund investing in data infrastructure and cybersecurity.", "W3", "T Capital is a specialist fund investing in data infrastructure, cybersecurity and the space between.").accepted.map((a) => a.field)).toEqual(["thesis_point"]);
  });
});

describe("a country-level office", () => {
  const src = buildLabeledSources([raw("https://t.vc/", "T Capital Offices US India Singapore UAE. T Capital invests across Asia.")], "t.vc");
  it("'India, India' is the country India, with no city", () => {
    const r = processFirmExtractionResponse({ offices: [{ city: "India", country: "India", source_id: "W1", evidence_quote: "T Capital Offices US India Singapore UAE." }] }, src, { name: "T Capital", website: "https://t.vc" });
    const o = r.accepted.find((a) => a.field === "office"); expect(o?.value).toBe("India"); expect(o?.extra).toMatchObject({ city: "", country: "India", level: "country" });
  });
});

import { extractFirmFocused, mergeExtractions, FIELD_GROUPS } from "./firmExtract.ts";
describe("focused extraction: one call per group, merged", () => {
  it("asks each group on its own and merges the answers and the usage", async () => {
    const asked: string[][] = [];
    const client = { messages: { create: async (req: any) => {
      const keys = Object.keys(req.tools[0].input_schema.properties); asked.push(keys);
      const input: any = keys.includes("founded_year") ? { founded_year: { value: 2012, source_id: "W1", evidence_quote: "Founded in 2012, we manage over $500M as of June 2025." } }
        : keys.includes("partners") ? { partners: [{ full_name: "Jane Smith", title: "Managing Partner", source_id: "W2", evidence_quote: "Jane Smith — Managing Partner. Former founder of Payly." }] } : {};
      return { content: [{ type: "tool_use", input }], usage: { input_tokens: 100, output_tokens: 10 }, stop_reason: "end_turn" };
    } } } as never;
    const r = await extractFirmFocused(client, "m", firm, sources);
    expect(asked.map((g) => [...g].sort())).toEqual(FIELD_GROUPS.map((g) => [...g].sort())); expect(r.result.accepted.find((a) => a.field === "founded_year")?.value).toBe("2012"); expect(r.result.partners).toHaveLength(1);
    expect(r.usage.inputTokens).toBe(100 * FIELD_GROUPS.length); expect(r.stopReason).toBe("end_turn");
  });
  it("an empty list of groups asks all of them, never none", async () => {
    let calls = 0; const client = { messages: { create: async () => { calls++; return { content: [{ type: "tool_use", input: {} }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" }; } } } as never;
    await extractFirmFocused(client, "m", firm, sources, []); expect(calls).toBe(FIELD_GROUPS.length);
  });
  it("mergeExtractions unites the lists and the flags once", () => {
    const a = { accepted: [], dropped: [], partners: [], portfolio: [], flags: ["x"] }, b = { accepted: [], dropped: [], partners: [], portfolio: [], flags: ["x", "y"] };
    expect(mergeExtractions([a, b]).flags).toEqual(["x", "y"]);
  });
});

describe("stage ranges, firm facts on portfolio pages, every quote read for stages", () => {
  const firm = { name: "Washington Harbour Partners", website: "https://w.vc" };
  it("'Series A through Pre-IPO' is every stage in the range", () => {
    const s2 = buildLabeledSources([raw("https://w.vc/investments", "Washington Harbour Partners. Our investments range from Series A through Pre-IPO.")], "w.vc");
    const r = processFirmExtractionResponse({ stages: { value: ["Series A"], source_id: "W1", evidence_quote: "Our investments range from Series A through Pre-IPO." } }, s2, firm);
    expect(r.accepted.find((a) => a.field === "stages")?.value).toBe("Series A | Series B | Series C+ | Growth");
  });
  it("a founding year from a portfolio page about another company is not the firm's; one that names the firm is", () => {
    const s2 = buildLabeledSources([raw("https://l.vc/companies", "Lux founded: 2015. Lux Capital was founded in 2005 by two partners.")], "l.vc");
    const lux = { name: "Lux Capital", website: "https://l.vc" };
    expect(processFirmExtractionResponse({ founded_year: { value: 2015, source_id: "W1", evidence_quote: "Lux founded: 2015." } }, s2, lux).accepted.find((a) => a.field === "founded_year")).toBeUndefined();   // a label on a portfolio page, not a statement about the firm
    expect(processFirmExtractionResponse({ founded_year: { value: 2005, source_id: "W1", evidence_quote: "Lux Capital was founded in 2005 by two partners." } }, s2, lux).accepted.find((a) => a.field === "founded_year")?.value).toBe("2005");   // opens with the firm's full name
    const s3 = buildLabeledSources([raw("https://l.vc/companies/acme", "Acme Robotics. Founded in 2015. Based in Austin.")], "l.vc");
    const r = processFirmExtractionResponse({ founded_year: { value: 2015, source_id: "W1", evidence_quote: "Acme Robotics. Founded in 2015." } }, s3, lux);
    expect(r.accepted.find((a) => a.field === "founded_year")).toBeUndefined(); expect(r.dropped[0].reason).toBe("about_a_company_on_a_portfolio_or_news_page");
  });
  it("a stage said in a thesis quote is read for stages too", () => {
    const s2 = buildLabeledSources([raw("https://g.vc/about", "Goodwater Capital invests in consumer and prosumer technology companies at every stage. We combine data with conviction.")], "g.vc");
    const r = processFirmExtractionResponse({ thesis_points: [{ point: "Backs consumer and prosumer technology companies at every stage.", source_id: "W1", evidence_quote: "Goodwater Capital invests in consumer and prosumer technology companies at every stage." }] }, s2, { name: "Goodwater Capital", website: "https://g.vc" });
    expect(r.accepted.find((a) => a.field === "stages")?.value).toBe("Seed | Series A | Series B | Series C+ | Growth");
  });
});

describe("owner decisions 2026-12-02: growth, bands, origin year, the pages scanned for stages", () => {
  const firm = { name: "Bain Capital Ventures", website: "https://b.vc" };
  it("a sentence on the firm's own page that states stages is found even when the model chose another", () => {
    const s2 = buildLabeledSources([raw("https://b.vc/", "Bain Capital Ventures. A solid foundation in the seed stage is critical. We are active partners at seed, Series A, and growth. Acme raised Series A and Series B.")], "b.vc");
    const r = processFirmExtractionResponse({ stages: { value: ["Seed"], source_id: "W1", evidence_quote: "A solid foundation in the seed stage is critical." } }, s2, firm, { scanStages: true });
    expect(r.accepted.filter((a) => a.field === "stages").map((a) => a.value).sort()).toEqual(["Seed", "Seed | Series A | Growth"].sort());
  });
  it("early-stage alone is stage_band = early, never a stage", () => {
    const s2 = buildLabeledSources([raw("https://z.vc/", "Z47. our early-stage and founders focused strategy is simple.")], "z.vc");
    const r = processFirmExtractionResponse({ stages: { value: ["Seed"], source_id: "W1", evidence_quote: "our early-stage and founders focused strategy is simple." } }, s2, { name: "Z47", website: "https://z.vc" });
    expect(r.accepted.map((a) => [a.field, a.value])).toEqual([["stage_band", "early"]]);
  });
  it("origin_year is kept apart from founded_year", () => {
    const s2 = buildLabeledSources([raw("https://bvp.com/about", "Bessemer history: our roots go back to 1911 as a family office. Bessemer Venture Partners began investing as a venture firm.")], "bvp.com");
    const r = processFirmExtractionResponse({ origin_year: { value: 1911, source_id: "W1", evidence_quote: "our roots go back to 1911 as a family office." } }, s2, { name: "Bessemer Venture Partners", website: "https://bvp.com" });
    expect(r.accepted.map((a) => [a.field, a.value])).toEqual([["origin_year", "1911"]]);
  });
  it("growth is a kind of firm", () => {
    const s2 = buildLabeledSources([raw("https://w.vc/", "Washington Harbour Partners is a growth equity investor from Series A through Pre-IPO.")], "w.vc");
    const r = processFirmExtractionResponse({ investor_type: { value: "growth", source_id: "W1", evidence_quote: "Washington Harbour Partners is a growth equity investor from Series A through Pre-IPO." } }, s2, { name: "Washington Harbour Partners", website: "https://w.vc", given_type: "growth" });
    expect(r.accepted.find((a) => a.field === "investor_type")?.value).toBe("growth");
  });
});

describe("a predecessor's year is origin_year", () => {
  it("'We began our journey in 2006 as Sequoia Capital India' is earlier roots; founded stays empty", () => {
    const s2 = buildLabeledSources([raw("https://p.vc/about", "We began our journey in 2006 as Sequoia Capital India, later expanding into Southeast Asia.")], "p.vc");
    const r = processFirmExtractionResponse({ founded_year: { value: 2006, source_id: "W1", evidence_quote: "We began our journey in 2006 as Sequoia Capital India, later expanding into Southeast Asia." } }, s2, { name: "Peak XV Partners", website: "https://p.vc" });
    expect(r.accepted.map((a) => [a.field, a.value])).toEqual([["origin_year", "2006"]]);
  });
  it("'Other global innovation hubs' is not a place", () => {
    const s2 = buildLabeledSources([raw("https://p.vc/about", "Today, as Peak XV, we invest across India, APAC, the United States, and other global innovation hubs.")], "p.vc");
    const r = processFirmExtractionResponse({ geographies: { value: ["India", "APAC", "United States", "Other global innovation hubs"], source_id: "W1", evidence_quote: "Today, as Peak XV, we invest across India, APAC, the United States, and other global innovation hubs." } }, s2, { name: "Peak XV Partners", website: "https://p.vc" });
    expect(r.accepted.find((a) => a.field === "geographies")?.value).toBe("India | APAC | United States");
  });
});

describe("owner review 2 (tier 2): a deal is not a policy, a thesis is the firm's, facts from every thesis quote", () => {
  const sec = (url: string, text: string) => buildLabeledSources([raw(url, text)], new URL(url).hostname);
  it("a stage from a news item about one deal is not the firm's stages (OSS)", () => {
    const s2 = sec("https://oss.capital/news", "OSS Capital has led the $10.5M Series A of Manifold Labs.");
    const r = processFirmExtractionResponse({ stages: { value: ["Series A"], source_id: "W1", evidence_quote: "OSS Capital has led the $10.5M Series A of Manifold Labs." } }, s2, { name: "OSS Capital", website: "https://oss.capital" });
    expect(r.accepted.find((a) => a.field === "stages")).toBeUndefined(); expect(r.dropped[0].reason).toBe("policy_is_not_taken_from_a_news_or_portfolio_page");
  });
  it("a range that starts with a term we do not know is flagged, not cut", () => {
    const s2 = sec("https://x.vc/about", "X Capital invests from idea to Series A in climate.");
    const r = processFirmExtractionResponse({ stages: { value: ["Series A"], source_id: "W1", evidence_quote: "X Capital invests from idea to Series A in climate." } }, s2, { name: "X Capital", website: "https://x.vc" });
    expect(r.accepted.find((a) => a.field === "stages")).toBeUndefined(); expect(r.flags.join(" ")).toContain("idea");
  });
  it("a thesis quote that describes the founders, not the firm, is rejected (M13); a quote in quotation marks is someone's words", () => {
    const s2 = sec("https://m13.co/", "M13 about. They are often early to categories others won't touch, moving before the opportunity is obvious. As one partner said: “we are spending more time evaluating tech products and roadmaps and distribution”.");
    const f = { name: "M13", website: "https://m13.co" }, pt = (p: string, q: string) => processFirmExtractionResponse({ thesis_points: [{ point: p, source_id: "W1", evidence_quote: q }] }, s2, f);
    expect(pt("Invests early in categories others find hard, moving before the opportunity is obvious.", "They are often early to categories others won't touch, moving before the opportunity is obvious.").dropped[0].reason).toBe("quote_is_not_about_the_firm");
    expect(pt("Spends more time evaluating tech products and roadmaps and distribution.", "we are spending more time evaluating tech products and roadmaps and distribution").dropped[0].reason).toBe("quote_is_someones_words");
  });
  it("a check size and the places the founders come from, said in a thesis quote, are read (Oak, Inovia, Red Dot)", () => {
    const s2 = sec("https://i.vc/about", "Inovia partners with founders. We back North American and European companies with global ambition. Checks ranging from $1M to $100M, from seed to growth.");
    const r = processFirmExtractionResponse({ thesis_points: [
      { point: "Backs North American and European companies with global ambition.", source_id: "W1", evidence_quote: "We back North American and European companies with global ambition." },
      { point: "Writes checks ranging from $1M to $100M, from seed to growth.", source_id: "W1", evidence_quote: "We write Checks ranging from $1M to $100M, from seed to growth." }] }, s2, { name: "Inovia Capital", website: "https://i.vc" });
    expect(r.accepted.find((a) => a.field === "geographies")?.value).toBe("North America | Europe");
  });
});
