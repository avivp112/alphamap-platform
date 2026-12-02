import { describe, it, expect } from "vitest";
import { acquirerIn, mergerIn } from "./acquisition";

const buyer = (t: string, n: string) => acquirerIn(t, n)?.acquirer ?? null;

describe("owner, 2026-12-02: the phrasings of a purchase", () => {
  it("agreed, signed, announced intent: a purchase", () => {
    for (const t of ["Snyk agrees to acquire Enso Security", "Snyk has agreed to acquire Enso Security", "Snyk signs agreement to acquire Enso Security", "Snyk signed a definitive agreement to acquire Enso Security", "Snyk announces intent to acquire Enso Security", "Snyk announces plans to acquire Enso Security"])
      expect(buyer(t, "Enso Security"), t).toBe("Snyk");
  });
  it("closes, finalizes, is acquiring: a purchase", () => {
    for (const t of ["RealPage Closes Acquisition of Buildium", "Uvision finalizes the acquisition of SpearUAV", "Snyk finalized its acquisition of Enso Security", "Snyk is acquiring Enso Security", "Cyber unicorn Snyk is acquiring Israeli startup Enso Security for over $50 million"]) {
      const name = /Buildium/.test(t) ? "Buildium" : /SpearUAV/.test(t) ? "SpearUAV" : "Enso Security";
      expect(buyer(t, name), t).toMatch(/RealPage|Uvision|Snyk/);
    }
  });
  it("what was a purchase stays one", () => {
    expect(buyer("Snyk to acquire Enso Security", "Enso Security")).toBe("Snyk");
    expect(buyer("eToro completes acquisition of Spaceship", "Spaceship")).toBe("eToro");
    expect(buyer("Enso Security acquired by Snyk", "Enso Security")).toBe("Snyk");
  });
  it("a company that joins an organisation, or a person that joins a company, is not a purchase; 'joins' with the word acquisition is", () => {
    expect(acquirerIn("GoCardless joins Good Business Pays to help Britain's small businesses", "GoCardless")).toBeNull();
    expect(acquirerIn("GoCardless Joins Tech Unicorns as It Secures USD312 Million", "GoCardless")).toBeNull();
    expect(buyer("Enso Security joins Snyk after the acquisition", "Enso Security")).toBe("Snyk");
  });
  it("a merger is not a purchase, and is said to be one", () => {
    expect(acquirerIn("Mollie and GoCardless to combine", "GoCardless")).toBeNull();
    expect(acquirerIn("Equativ and Sharethrough merge", "Sharethrough")).toBeNull();
    expect(mergerIn("Mollie and GoCardless to combine to create a European payments group", "GoCardless")).toBe("Mollie");
    expect(mergerIn("GoCardless to merge with Mollie", "GoCardless")).toBe("Mollie");
    expect(mergerIn("Mollie acquires GoCardless", "GoCardless")).toBeNull();
  });
  it("a stake counts only when it is said to be the whole company", () => {
    expect(buyer("Uvision increases its stake in SpearUAV to 100%", "SpearUAV")).toBe("Uvision");
    expect(acquirerIn("Uvision increases its stake in SpearUAV to 100%", "SpearUAV")?.majority).toBe(false);
    expect(buyer("Uvision takes full ownership of SpearUAV", "SpearUAV")).toBe("Uvision");
    expect(buyer("Uvision acquires the remaining shares of SpearUAV", "SpearUAV")).toBe("Uvision");
    expect(acquirerIn("Uvision increases its stake in SpearUAV to 60%", "SpearUAV")).toBeNull();
    expect(acquirerIn("Uvision invests in SpearUAV and takes a stake", "SpearUAV")).toBeNull();
  });
  it("a legal suffix is not the buyer (CheckMarket)", () => {
    expect(buyer("Medallia, Inc. acquired Checkmarket Bv.", "Checkmarket Bv")).toBe("Medallia");
    expect(buyer("Medallia, Inc. acquired Checkmarket Bv. - MarketScreener", "CheckMarket")).toBe("Medallia");
    expect(buyer("Acme Ltd acquires Beta", "Beta")).toBe("Acme");
    expect(buyer("Medallia Acquires CheckMarket", "CheckMarket")).toBe("Medallia");
  });
});

describe("owner, 2026-12-02: a brand that begins with a digit (Apono's buyer, 1Password)", () => {
  it("the digit stays", () => {
    expect(buyer("1Password Acquires Apono", "Apono")).toBe("1Password");
    expect(buyer("3M acquires Acme", "Acme")).toBe("3M");
    expect(buyer("23andMe acquires Acme", "Acme")).toBe("23andMe");
    expect(buyer("Acme acquired by 1Password", "Acme")).toBe("1Password");
  });
  it("a bare number, an amount and an ordinal are not part of the name", () => {
    expect(buyer("In 2024 Etsy acquires Reverb", "Reverb")).toBe("Etsy");
    expect(buyer("Raises $50M, Etsy acquires Reverb", "Reverb")).toBe("Etsy");
    expect(buyer("Raises 50M Etsy acquires Reverb", "Reverb")).toBe("Etsy");
    expect(buyer("The 3rd Etsy acquires Reverb", "Reverb")).toBe("Etsy");
    expect(buyer("Since the 1990s Etsy acquires Reverb", "Reverb")).toBe("Etsy");
  });
});
