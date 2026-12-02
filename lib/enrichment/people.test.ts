import { describe, it, expect } from "vitest";
import { foundersFromText, personMentionedIn, cleanPeople, isLeadershipRole, founderNamesNotExtracted, isHeadlinePhrase, founderTitleFromQuote, attachFounderLinks, personNameProblem, namesRepeatedAcrossCompanies } from "./people";
import { parseLinkedInPersonResult } from "./linkedin";

describe("foundersFromText — 'founded by' sentences about THIS company", () => {
  it("an organisation is never a founder (field review run 2: Insightec)", () => {
    expect(foundersFromText("Insightec was founded in 1999 by GE Healthcare and Elbit Medical Imaging.", "Insightec")).toEqual([]);
  });
  it("reads the founders from a subject sentence (real GoCo / Glints quotes)", () => {
    expect(foundersFromText("GoCo.io, Inc. was founded in 2015 by Jason J. Wang, Michael Gugel, and Nir Leibovich.", "GoCo").map((f) => f.name))
      .toEqual(["Jason J. Wang", "Michael Gugel", "Nir Leibovich"]);
    expect(foundersFromText("Glints was founded in August 2013 by Oswald Yeo, Looi Qin En, and Seah Ying Cong.", "Glints").map((f) => f.name))
      .toEqual(["Oswald Yeo", "Looi Qin En", "Seah Ying Cong"]);
  });
  it("marks co-founders and strips parentheticals", () => {
    expect(foundersFromText("HighLevel was co-founded by Shaun Clark (CEO), Varun Vairavan, and Robin Alex in 2018.", "HighLevel"))
      .toEqual([{ name: "Shaun Clark", title: "Co-founder" }, { name: "Varun Vairavan", title: "Co-founder" }, { name: "Robin Alex", title: "Co-founder" }]);
  });
  it("never takes another company's founders from a sentence that merely names ours", () => {
    expect(foundersFromText("Rival Acme, founded by John Doe, competes with Gladia.", "Gladia")).toEqual([]);
    expect(foundersFromText("Unlike Gladia, Speechmatics was founded by Tony Robinson.", "Gladia")).toEqual([]);
  });
  it("accepts 'It was founded by' only on a page about the company", () => {
    const text = "It was founded in 2022 by Jean-Louis Queguiner and Jonathan Soto.";
    expect(foundersFromText(text, "Gladia", { url: "https://techcrunch.com/2024/10/15/gladia-series-a" })).toHaveLength(2);
    expect(foundersFromText(text, "Gladia", { url: "https://example.com/speech-apis" })).toEqual([]);
  });
  it("ignores non-person names", () => {
    expect(foundersFromText("Acme was founded by former Google engineers.", "Acme")).toEqual([]);
  });
});

describe("LinkedIn founder discovery — the company must be what they founded (GoHighLevel got agency owners)", () => {
  const r = (title: string, content: string) => ({ url: "https://www.linkedin.com/in/x", title, content });
  it("rejects 'Founder at <their agency> | GoHighLevel expert' and 'Founder of Cumulus' who mentions Global Relay", () => {
    expect(parseLinkedInPersonResult(r("Sophie Arambula - Founder at Bloom Agency | GoHighLevel Expert | LinkedIn", ""), "GoHighLevel")?.isFounder).toBe(false);
    expect(parseLinkedInPersonResult(r("Michael Schwert - Founder of Cumulus Inc, The source for ... | LinkedIn", "Experience: Global Relay"), "Global Relay")?.isFounder).toBe(false);
  });
  it("accepts 'Co-founder & CEO at Gladia' and 'Gladia co-founder'", () => {
    expect(parseLinkedInPersonResult(r("Jean-Louis Quéguiner - Gladia | LinkedIn", "Co-founder & CEO at Gladia."), "Gladia")?.isFounder).toBe(true);
    expect(parseLinkedInPersonResult(r("Jonathan Soto – Co-founder & CTO – Gladia | LinkedIn", ""), "Gladia")?.isFounder).toBe(true);
    expect(parseLinkedInPersonResult(r("Ann Lee - Gladia co-founder | LinkedIn", ""), "Gladia")?.isFounder).toBe(true);
  });
});

describe("personMentionedIn / cleanPeople", () => {
  it("finds a name with accents or a middle initial", () => {
    expect(personMentionedIn("Jean-Louis Quéguiner", "CEO Jean-Louis Queguiner said")).toBe(true);
    expect(personMentionedIn("Jason Wang", "founded by Jason J. Wang and")).toBe(true);
    expect(personMentionedIn("Sophie Arambula", "Gladia raised $16M")).toBe(false);
  });
  it("drops single-name entries and duplicates", () => {
    expect(cleanPeople([{ name: "Shannon" }, { name: "Alex Viall" }, { name: "Viall" }, { name: "alex viall" }, { name: "Spencer Gareiss" }]).map((p) => p.name))
      .toEqual(["Alex Viall", "Spencer Gareiss"]);
  });
});

describe("isLeadershipRole — a leader needs a real role (BETA, 2026-10-26)", () => {
  it("drops a placeholder or a non-leadership role", () => {
    expect(isLeadershipRole("Employee (Department/Title not specified)")).toBe(false);
    expect(isLeadershipRole("")).toBe(false);
    expect(isLeadershipRole(null)).toBe(false);
    expect(isLeadershipRole("Software Engineer")).toBe(false);
  });
  it("a tech / team lead is not a leader (Orq, pilot dry run 2026-11-08)", () => {
    for (const r of ["Tech Lead", "Technical Lead", "Team Lead", "Product Lead"]) expect(isLeadershipRole(r)).toBe(false);
    expect(isLeadershipRole("Tech Lead and CTO")).toBe(true);
  });
  it("keeps executives", () => {
    for (const r of ["CEO (Co-Founder)", "Chief Technology Officer", "VP Engineering", "SVP Sales", "EVP Operations", "CISO", "President", "Managing Director", "General Manager, EMEA"]) {
      expect(isLeadershipRole(r)).toBe(true);
    }
    // owner, round 10 (TymeBank): "Founder" is not a management title (founders have their own field), and a past role is no leadership
    for (const r of ["Co-founder", "Founder", "CEO (former TymeBank CEO)", "Former CTO"]) expect(isLeadershipRole(r)).toBe(false);
  });
  it("the list is closed: Head of, Director, Manager, Lead, Chief of Staff are not leaders (owner, 2026-11-09)", () => {
    for (const r of ["Head of Product", "Director of Engineering", "Engineering Manager", "Lead Designer", "Chief of Staff", "Partner", "Advisor", "Board member"]) {
      expect(isLeadershipRole(r)).toBe(false);
    }
  });
});

describe("founders read from 'founded by' snippets (eval run of 2026-10-29)", () => {
  it("a place after the names is not a founder — Apex's 'Los Angeles'", () => {
    expect(foundersFromText("Apex was founded by Ian Cinnamon and Max Benassi, Los Angeles, Calif.", "Apex").map((f) => f.name)).toEqual(["Ian Cinnamon", "Max Benassi"]);
  });
  it("a role at another company in front of the name is dropped — 'OpenAI CTO Mira Murati' is Mira Murati", () => {
    expect(foundersFromText("Thinking Machines Lab was founded by former OpenAI CTO Mira Murati, San Francisco.", "Thinking Machines Lab").map((f) => f.name)).toEqual(["Mira Murati"]);
  });
  it("someone of another organisation named in passing is not a founder — 'Cyberstarts' Gili Raanan'", () => {
    expect(foundersFromText("Cyera was founded by Cyberstarts' Gili Raanan and Tamar Bar-Ilan.", "Cyera").map((f) => f.name)).toEqual(["Tamar Bar-Ilan"]);
  });
});

describe("a founder comes only from the extraction, with evidence (owner, 2026-10-29)", () => {
  it("a 'founded by' sentence alone adds no one — Thinking Machines' extra names are only reported", () => {
    const sources = [{ url: "https://www.builtinsf.com/articles/thinking-machines-lab", title: "Thinking Machines Lab", content: "Thinking Machines Lab was founded by Mira Murati and John Schulman." }];
    expect(founderNamesNotExtracted([{ name: "Mira Murati" }], sources, "Thinking Machines Lab")).toEqual(["John Schulman"]);
    expect(founderNamesNotExtracted([{ name: "Mira Murati" }, { name: "John Schulman" }], sources, "Thinking Machines Lab")).toEqual([]);
  });
});


describe("a founder's name has no title (owner, 2026-11-01: 'Prof. Matt Niessner')", () => {
  it("strips honorifics", async () => {
    const { stripHonorific } = await import("./people");
    expect(stripHonorific("Prof. Matt Niessner")).toBe("Matt Niessner");
    expect(stripHonorific("Dr Elad Walach")).toBe("Elad Walach");
    expect(stripHonorific("Kiwon Lee 님")).toBe("Kiwon Lee"); // Ybrain, model check 2026-11-02
    expect(stripHonorific("Drew Houston")).toBe("Drew Houston");
  });
});

describe("a bio keeps only the sentences its sources support (owner, 2026-11-03 — field review run 1)", () => {
  it("drops 'described as founded by a veteran' when no source says it, keeps what the source says", async () => {
    const { supportedBio } = await import("./people");
    const source = "Raycho Raychev. Founder and CEO, EnduroSat. Raychev founded EnduroSat in 2015 in Sofia.";
    expect(supportedBio("Raycho Raychev is the founder and CEO of EnduroSat. He founded the company in 2015, and it is described as founded by a veteran.", [source], "Raycho Raychev"))
      .toBe("Raycho Raychev is the founder and CEO of EnduroSat.");
    expect(supportedBio("He previously led SpaceX launches.", [source], "Raycho Raychev")).toBeNull();
  });
});

describe("roles beside the name; bio sentences about the person (owner, 2026-11-03 — field review run 2)", () => {
  it("a leader's title is checked against the source", async () => {
    const { roleSupported } = await import("./people");
    const npcx = "Our team. Michael Puscar, Co-Founder & CEO. Michael is a serial entrepreneur, investor, technologist and published data scientist. Jane Roe, CTO. Jane leads engineering at NPCx and previously built game engines for many studios over a long career.";
    expect(roleSupported("Michael Puscar", "Chief Technology Officer", [npcx], ["Jane Roe"])).toBe(false);
    expect(roleSupported("Michael Puscar", "Co-Founder & CEO", [npcx], ["Jane Roe"])).toBe(true);
    expect(roleSupported("Michael Puscar", "CTO", ["Michael Puscar\nCo-Founder & CEO\nJane Roe\nCTO"], ["Jane Roe"])).toBe(false);
    expect(roleSupported("Jane Roe", "CTO", ["Michael Puscar\nCo-Founder & CEO\nJane Roe\nCTO"], ["Michael Puscar"])).toBe(true);
    expect(roleSupported("Sumit Jain", "Co-Founder & CEO, Unacademy Test Prep", ["Sumit Jain, CEO of Unacademy Test Prep, said the unit will grow."])).toBe(false);
    expect(roleSupported("Kristina Cross", "VP Sales, North America", ["Kristina Cross — VP Sales, North America"])).toBe(true);
    expect(roleSupported("Liron Bitan", "Head of R&D", ["Liron Bitan"])).toBe(true);
  });
  it("a bio keeps only sentences about the person, with roles the source gives", async () => {
    const { supportedBio } = await import("./people");
    const calcalist = "IBM is acquiring Israeli data observability startup Databand.ai in July 2022. Founded in 2018 by CEO Josh Benamram, Victor Shafran, and CTO Evgeny Shulman.";
    expect(supportedBio("Databand was acquired by IBM in July 2022.", [calcalist], "Josh Benamram")).toBeNull();
    const cdata = "CData Software. Leadership: Amit Sharma, Chief Executive Officer. CData is a company founded by technologists to serve innovators.";
    expect(supportedBio("Amit Sharma is the founder and CEO of CData Software. CData describes itself as a company founded by technologists.", [cdata], "Amit Sharma")).toBeNull();
  });
});

describe("a person's card on a team page, by the HTML (owner, 2026-11-03)", () => {
  const grid = `<html><body><section class="team">
    <div class="card"><img src="m.jpg"><h3>Michael Puscar</h3><p class="role">Co-Founder &amp; CEO</p></div>
    <div class="card"><img src="j.jpg"><h3>Jane Roe</h3><p class="role">CTO</p></div>
    <div class="card"><img src="k.jpg"><h3>Kim Lee</h3><p class="role">VP Sales</p></div>
  </section></body></html>`;
  it("the card holds the person's own title only — even when the next person was not extracted", async () => {
    const { personCardsInHtml, roleSupported } = await import("./people");
    const cards = personCardsInHtml(grid, "Michael Puscar");
    expect(cards).toEqual(["michael puscar co-founder & ceo"]);
    expect(cards.some((c) => roleSupported("Michael Puscar", "CTO", [c]))).toBe(false);
    expect(cards.some((c) => roleSupported("Michael Puscar", "Co-Founder & CEO", [c]))).toBe(true);
    expect(personCardsInHtml(grid, "Jane Roe").some((c) => roleSupported("Jane Roe", "Chief Technology Officer", [c]))).toBe(true);
  });
  it("name and title in plain sibling divs; the name not on the page", async () => {
    const { personCardsInHtml } = await import("./people");
    const plain = `<body><div><div><div>Liron Bitan</div><div>VP R&amp;D</div></div><div><div>Kristina Cross</div><div>VP Sales</div></div></div></body>`;
    expect(personCardsInHtml(plain, "Liron Bitan")).toEqual(["liron bitan vp r&d"]);
    expect(personCardsInHtml(plain, "Nobody Here")).toEqual([]);
  });
});

import { titleFromCard } from "./people";
describe("a leader's title read from the site's card when the extraction gave none (owner, 2026-11-06 — Quris AI)", () => {
  it("takes the title after the name and its credentials", () => {
    expect(titleFromCard("Shelly Maman, PhD", "shelly maman, phd head of strategic alliances")).toBe("Head of Strategic Alliances");
    expect(titleFromCard("Amir Bein, RD, PhD", "amir bein, rd, phd svp of biology")).toBe("SVP of Biology");
    expect(titleFromCard("Shahar Harel", "shahar harel vp of ai")).toBe("VP of AI");
  });
  it("stops at the first sentence stop", () => {
    expect(titleFromCard("Ayelet Richter", "ayelet richter vp business development & us gm. ayelet joined in 2020 from sap.")).toBe("VP Business Development & US GM");
  });
  it("gives nothing when the card holds no role", () => {
    expect(titleFromCard("Jane Doe", "jane doe joined us from a bank and loves hiking")).toBeNull();
    expect(titleFromCard("Jane Doe", "something else entirely")).toBeNull();
  });
});

import { bioFromCard, personCardsInHtml } from "./people";
describe("the biography a team page's card carries, word for word (owner, 2026-11-10)", () => {
  const html = `<html><body><div class="team"><div class="card"><h3>Dr. Jane Rivera</h3><p>Chief Technology Officer</p>
    <p>Jane has spent fifteen years building distributed systems at scale. Before founding the company she led platform engineering at a large payments provider and holds a PhD in computer science from MIT.</p><a>LinkedIn</a><a>Read more</a></div>
    <div class="card"><h3>Sam Cohen</h3><p>CEO</p><p>Sam writes the strategy.</p></div></div></body></html>`;
  it("keeps the card's sentences as written, without the name, title and buttons", () => {
    const [card] = personCardsInHtml(html, "Jane Rivera", ["Sam Cohen"], { keepCase: true, maxLen: 1500 });
    const bio = bioFromCard(card, "Jane Rivera", "Chief Technology Officer");
    expect(bio).toBe("Jane has spent fifteen years building distributed systems at scale. Before founding the company she led platform engineering at a large payments provider and holds a PhD in computer science from MIT.");
  });
  it("a caption is not a biography; a card with only the title gives none", () => {
    const [card] = personCardsInHtml(html, "Sam Cohen", ["Jane Rivera"], { keepCase: true, maxLen: 1500 });
    expect(bioFromCard(card, "Sam Cohen", "CEO")).toBeNull();
    expect(bioFromCard("Jane Rivera Chief Technology Officer", "Jane Rivera", "Chief Technology Officer")).toBeNull();
  });
  it("the card search is unchanged without the options", () => {
    expect(personCardsInHtml(html, "Jane Rivera", ["Sam Cohen"])[0]).toBe(personCardsInHtml(html, "Jane Rivera", ["Sam Cohen"])[0].toLowerCase());
  });
});

describe("a team-page biography is about the person, whole, and the company wrote it (review 9, 2026-11-10)", () => {
  const card = (name: string, text: string) => `<html><body><div class="team"><div class="card"><h3>${name}</h3><p>${text}</p></div><div class="card"><h3>Other Person</h3><p>Short.</p></div></div></body></html>`;
  const bioOf = (html: string, name: string, title: string | null, others: string[]) => personCardsInHtml(html, name, others, { keepCase: true, maxLen: 1500 }).map((c) => bioFromCard(c, name, title, others)).find((b) => b) ?? null;

  it("the name stays in the text (Chargebee's sentence begins with it)", () => {
    const b = bioOf(card("Krish Subramanian", "× Krish Subramanian, CEO & Co-founder at Chargebee, leverages two decades of technology experience to grow Chargebee into a global leader. A problem-solver at heart, he excels at building teams."), "Krish Subramanian", "CEO & Co-Founder", ["Other Person"]);
    expect(b).toMatch(/^Krish Subramanian, CEO & Co-founder at Chargebee, leverages two decades/);
    expect(b).not.toMatch(/×/);
  });
  it("a shared paragraph that names both founders is no one's biography (ConductorOne)", () => {
    const text = "Our founders come from identity. Alex Bovee and Paul Querna met while building Zero Trust products at Okta, so they understand this space deeply. Having helped build foundational identity solutions for the human era, they started again.";
    expect(bioOf(card("Paul Querna", text), "Paul Querna", null, ["Alex Bovee"])).toBeNull();
  });
  it("a menu of people is not a biography (Tevel)", () => {
    const text = "Our Team Our Team Our Team Executive Team Assi Rubin Chief Financial Officer Nir Hazout Chief Operations Officer Simone Pollano Europe General Manager Dr. Adi Taflia Chief Technology Officer Gregory Khodos VP R&D Yaniv Maor Chief Executive Officer";
    expect(bioOf(card("Yaniv Maor", text), "Yaniv Maor", "Chief Executive Officer", ["Assi Rubin", "Nir Hazout"])).toBeNull();
  });
  it("the company's marketing is not a biography (Dezerv)", () => {
    const text = "Traditional wealth management is broken & you need a better way to manage your money. Using unbiased data driven decisions, we ensure your investment journey is successful so you can focus on what matters.";
    expect(bioOf(card("Sandeep Jethwani", text), "Sandeep Jethwani", null, ["Vaibhav Porwal"])).toBeNull();
  });
  it("an own-voice biography with the person's experience stays whole", () => {
    const b = bioOf(card("Shlomy Kadosh", "The company’s first entrepreneur, Shlomy is an agritech innovator and international agriculture expert. He has over 40 years of hands-on experience in building large-scale projects worldwide, and managing teams."), "Shlomy Kadosh", null, ["Other Person"]);
    expect(b).toMatch(/^The company’s first entrepreneur, Shlomy is an agritech innovator/);
  });
});

import { roleSupported } from "./people";
describe("a title beside the surname alone counts when the source names the person in full (review 9: Crowdfire)", () => {
  it("'Nischal Shetty' once, then 'Shetty, the CEO'", () => {
    const text = "Crowdfire raised $2.5M. Nischal Shetty started the company in 2010. Today Shetty, the CEO of Crowdfire, said the team will grow.";
    expect(roleSupported("Nischal Shetty", "CEO", [text])).toBe(true);
  });
  it("a surname with no full name in the source is not enough; another role beside the surname is not the CEO", () => {
    expect(roleSupported("Nischal Shetty", "CEO", ["Shetty, the CEO of another startup, said"])).toBe(false);
    expect(roleSupported("Nischal Shetty", "CEO", ["Nischal Shetty started it. Shetty, the CTO, said"])).toBe(false);
  });
});

import { mergeLeadersByPerson } from "./people";
describe("one entry per person (owner, round 10)", () => {
  it("merges accents and repeated names, joins titles", () => {
    const r = mergeLeadersByPerson([{ name: "Rafał Chojecki", role: "CEO" }, { name: "Rafal Chojecki", role: "Co-founder" }, { name: "Ann Lee", role: "CFO" }]);
    expect(r).toHaveLength(2);
    expect(r[0].role).toBe("CEO · Co-founder");
  });
});

import { foundersFromCards, foundersFromMentions, groundFounders, hasFounderWord } from "./people";
describe("founders from titles, in any language (owner, round 10)", () => {
  it("a full name beside Founder / Co-founder, in the owner's languages", () => {
    const page = ["## Equipe", "Vitor Asseituno", "Cofundador e CEO", "", "Marcin Pióro, Współzałożyciel i CEO", "", "Przemysław Skokowski", "Założyciel", "", "Mike Frizell", "Co-Founder & CEO", "", "Rafał Chojecki — CEO, co-founder", "", "Jean Dupont — Co-fondateur", "Hans Müller, Gründer", "Marco Rossi — Cofondatore"].join("\n");
    const got = foundersFromCards(page, "Acme").map((f) => f.name);
    expect(got).toEqual(["Vitor Asseituno", "Marcin Pióro", "Przemysław Skokowski", "Mike Frizell", "Rafał Chojecki", "Jean Dupont", "Hans Müller", "Marco Rossi"]);
    expect(foundersFromCards(page, "Acme")[0].quote).toContain("Cofundador");
  });
  it("not: another company's founder, founding engineer/member/team/partner, founder's office, a single name", () => {
    const page = ["Ann Lee — Founder of Globex", "Bob Roy", "Founding engineer", "Cy Dee, Founding member", "Di Ray", "Founding partner", "Ed Fox — Founder's office", "Peter", "Co-founder"].join("\n");
    expect(foundersFromCards(page, "Acme")).toEqual([]);
    expect(hasFounderWord("Founding team")).toBe(false);
    expect(hasFounderWord("Co-Founder & CEO")).toBe(true);
    expect(hasFounderWord("مؤسس مشارك")).toBe(true);
    expect(hasFounderWord("共同創業者")).toBe(true);
    expect(hasFounderWord("מייסד שותף")).toBe(true);
  });
  it("'<Name>, founder of <this company>' in an article; of another company is a background, not a founder", () => {
    expect(foundersFromMentions("Said Ann Lee, founder of Acme, in a statement on Tuesday.", "Acme").map((f) => f.name)).toEqual(["Ann Lee"]);
    expect(foundersFromMentions("Said Ann Lee, founder of Globex, in a statement.", "Acme")).toEqual([]);
  });
  it("groundFounders keeps a model-proposed founder shown with the title on the company's own page, with the quote", () => {
    const own = { url: "https://sami.com.br/equipe", content: "Equipe\nVitor Asseituno\nCofundador e CEO", source_type: "company_site" };
    const r = groundFounders([{ name: "Vitor Asseituno" }, { name: "Ghost Person" }], [own], "Sami", []);
    expect(r.kept.map((k) => k.name)).toEqual(["Vitor Asseituno"]);
    expect(r.kept[0].grounded_quote).toContain("Cofundador");
    expect(r.dropped.map((d) => d.name)).toEqual(["Ghost Person"]);
  });
});

import { isLeadershipRole as isLeader2, canonicalTitle } from "./people";
describe("titles that are a CEO's or a CFO's in another language (owner, round 10)", () => {
  it("are leadership, and named with the English title beside", () => {
    for (const r of ["Geschäftsführer", "Directeur Général", "Diretor-Presidente", "Prezes Zarządu", "Dyrektor Finansowy", "Diretor Financeiro", "Directeur Financier", "Finanzvorstand"]) expect(isLeader2(r)).toBe(true);
    expect(canonicalTitle("Geschäftsführer")).toBe("CEO (Geschäftsführer)");
    expect(canonicalTitle("Dyrektor Finansowy")).toBe("CFO (Dyrektor Finansowy)");
    expect(canonicalTitle("CEO")).toBe("CEO");
    expect(isLeader2("Head of Product")).toBe(false);
  });
});

import { teamPeopleCount } from "./people";
describe("a team page that shows N people (owner, round 10)", () => {
  it("counts full names with a role, at least four", () => {
    const page = ["Anna Kowalski", "CEO", "Robert Bishop", "Head of Product", "Carlos Mendes — Senior Engineer", "Diana Rayner", "VP Sales", "Edward Foxwell", "Designer"].join("\n");
    expect(teamPeopleCount(page)?.count).toBe(5);
    expect(teamPeopleCount("Anna Kowalski\nCEO\nRobert Bishop\nCTO")).toBeNull();
    expect(teamPeopleCount("Our mission\nWe build boats\nContact us")).toBeNull();
  });
});

import { cleanPersonName as cleanName1124 } from "./people.ts";
import { describe as d1124, it as it1124, expect as expect1124 } from "vitest";
d1124("a name with a dash is one name; a sentence after it is not part of it (owner, 2026-11-24: Lendo)", () => {
  it1124("Al — Raee is Al-Raee and the role and the verb are cut", () => {
    expect1124(cleanName1124("Osama Al — Raee, Chief Executive Officer and Co-Founder of Lendo, said:")).toBe("Osama Al-Raee");
    expect1124(cleanName1124("Osama Al-Raee")).toBe("Osama Al-Raee");
    expect1124(cleanName1124("Jane Doe, Jr.")).toBe("Jane Doe, Jr.");
  });
});

import { foundersFromCards as cards1124 } from "./people.ts";
d1124("a hyphen inside a name does not split name from title (owner, 2026-11-24: Lendo's Al-Raee)", () => {
  it1124("Osama Al-Raee, Chief Executive Officer and Co-Founder of Lendo, said:  is no card; a real card with a hyphen name is kept whole", () => {
    expect1124(cards1124("Osama Al-Raee, Chief Executive Officer and Co-Founder of Lendo, said:", "Lendo")).toEqual([]);
    const r = cards1124("Osama Al-Raee - Co-Founder & CEO", "Lendo");
    expect1124(r[0]?.name).toBe("Osama Al-Raee");
  });
});

describe("owner, 2026-11-27: founders of the batch-10 dry run", () => {
  it("a headline is not a person (Altshare's 'TEAMS ARE GETTING LEANER'); a name in capitals and a name with initials are", () => {
    expect(isHeadlinePhrase("TEAMS ARE GETTING LEANER")).toBe(true);
    expect(isHeadlinePhrase("Teams Are Getting Leaner")).toBe(true);
    expect(isHeadlinePhrase("FOUNDERS TEAM PAGE")).toBe(true);
    expect(isHeadlinePhrase("Read More")).toBe(true);
    expect(isHeadlinePhrase("Learn more")).toBe(true);
    expect(isHeadlinePhrase("View All")).toBe(true);
    expect(isHeadlinePhrase("Sign Up")).toBe(true);
    expect(isHeadlinePhrase("Thomas More")).toBe(false);
    expect(isHeadlinePhrase("John Read")).toBe(false);
    expect(isHeadlinePhrase("ALEX KRAUS")).toBe(false);
    expect(isHeadlinePhrase("JJ Wang")).toBe(false);
    expect(isHeadlinePhrase("Anne-Marie Dupont")).toBe(false);
    expect(isHeadlinePhrase("Mohammed Al-Raee")).toBe(false);
    expect(cleanPeople([{ name: "TEAMS ARE GETTING LEANER" }, { name: "Nishant Sood" }]).map((p) => p.name)).toEqual(["Nishant Sood"]);
  });
  it("a founder's title stands on the quote (Candi Solar's 'BOD, Executive Management' on 'Founded in 2018 by …')", () => {
    const q = "Candi Solar was founded in 2018 by Nishant Sood, Fabio Gualandri and Philippe Malbranche.";
    expect(founderTitleFromQuote("BOD, Executive Management", q)).toBe("Co-founder");
    expect(founderTitleFromQuote("Co-founder", q)).toBe("Co-founder");
    expect(founderTitleFromQuote("Founder", q)).toBe("Founder");
    expect(founderTitleFromQuote("Founder & CEO", q)).toBe("Founder");
    expect(founderTitleFromQuote("Founder & CEO", "Nishant Sood, Founder and CEO of Candi Solar, said the round")).toBe("Founder & CEO");
    expect(founderTitleFromQuote("CEO", "Nishant Sood is CEO of Candi Solar")).toBe("CEO");
    expect(founderTitleFromQuote("BOD, Executive Management", undefined)).toBe("BOD, Executive Management");
    expect(founderTitleFromQuote(null, q)).toBeNull();
  });
  it("a link goes only to a founder this run verified (Badi's Pablo, on file, named by no source of the run)", () => {
    const links = [{ name: "Pablo Perez Bonfils Llaurado", kind: "founder", url: "https://linkedin.com/in/pablo" }, { name: "Carlos Pierre", kind: "founder", url: "https://linkedin.com/in/carlos" }, { name: "Dana Lev", kind: "leader", url: "https://linkedin.com/in/dana" }];
    const onFile = [{ name: "Carlos Pierre" }, { name: "Pablo Perez Bonfils Llaurado" }, { name: "Alvaro Cordoba", linkedin_url: "https://linkedin.com/in/alvaro" }];
    const out = attachFounderLinks(onFile, links, ["Carlos Pierre"]);
    expect(out.founders).toEqual([{ name: "Carlos Pierre", linkedin_url: "https://linkedin.com/in/carlos" }, { name: "Pablo Perez Bonfils Llaurado" }, { name: "Alvaro Cordoba", linkedin_url: "https://linkedin.com/in/alvaro" }]);
    expect(out.attached.map((a) => a.founder.name)).toEqual(["Carlos Pierre"]);
    expect(attachFounderLinks(onFile, links, []).attached).toEqual([]);
    expect(attachFounderLinks([{ name: "Carlos Pierre", linkedin_url: "https://x" }], links, ["Carlos Pierre"]).attached).toEqual([]);
  });
});

describe("owner, 2026-12-02: the name check is general", () => {
  it("what is not a name, with the reason", () => {
    expect(personNameProblem("Read More")).toMatch(/button/);
    expect(personNameProblem("Team 2")).toBe("a symbol or a digit");
    expect(personNameProblem("Q&A Session")).toBe("a symbol or a digit");
    expect(personNameProblem("our founders")).toBe("a word in lower case");
    expect(personNameProblem("TEAMS ARE GETTING LEANER")).toMatch(/headline/);
    expect(personNameProblem("Virgin Money")).toMatch(/organisation/);
    expect(personNameProblem("Shannon")).toBe("one word");
  });
  it("names stay names: particles, initials, hyphens, apostrophes, accents, a name in capitals", () => {
    for (const n of ["Ali bin Said", "Marc de la Cruz", "Ludwig van Beethoven", "J. P. Morgan", "Anne-Marie Dupont", "Sinéad O'Connor", "Mohammed Al-Raee", "ALEX KRAUS", "Thomas More", "John Read", "Łukasz Wędzikowski"]) expect(personNameProblem(n)).toBeNull();
  });
  it("cleanPeople uses it", () => {
    expect(cleanPeople([{ name: "Read More" }, { name: "Team 2" }, { name: "Ann Lee" }]).map((p) => p.name)).toEqual(["Ann Lee"]);
  });
  it("a name given for different companies of one batch is listed", () => {
    expect(namesRepeatedAcrossCompanies([{ company: "A", name: "Read More" }, { company: "B", name: "read more" }, { company: "A", name: "Ann Lee" }, { company: "A", name: "Ann Lee" }])).toEqual([{ name: "read more", companies: ["A", "B"] }]);
  });
});
