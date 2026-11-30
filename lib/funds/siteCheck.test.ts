import { describe, it, expect } from "vitest";
import { judge, nameTokens, registrable, looksParked } from "./siteCheck.ts";

const page = (title: string, body: string) => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const long = "word ".repeat(80);
describe("siteCheck.judge", () => {
  it("a normal site is OK", () => expect(judge("Bessemer Venture Partners", "https://www.bvp.com", 200, "https://www.bvp.com/", page("Bessemer Venture Partners", "We back founders " + long)).flags).toEqual([]));
  it("www → bare domain is the same site", () => expect(judge("Lux Capital", "https://www.luxcapital.com", 200, "https://luxcapital.com/", page("Lux Capital", long)).other_domain).toBe(false));
  it("a redirect to another domain is flagged", () => expect(judge("Foo Ventures", "https://foo.com", 200, "https://bar.io/", page("Foo", long)).flags.join()).toMatch(/redirects to/));
  it("co.uk style domains compare on 3 labels", () => expect(registrable("www.example.co.uk")).toBe("example.co.uk"));
  it("a page that never names the firm is flagged", () => expect(judge("Mantis VC", "https://mantisvc.com", 200, "https://mantisvc.com/", page("Welcome", "A shop for shoes " + long)).flags).toContain("name not on the page"));
  it("a parked domain is flagged", () => expect(looksParked("this domain is for sale. buy this domain")).toBe(true));
  it("403 and errors are flags, not verdicts", () => { expect(judge("X Capital", "https://x.com", 403, "https://x.com", "").flags[0]).toMatch(/status 403/); expect(judge("X Capital", "https://x.com", "ERR", "", "", "ENOTFOUND").flags[0]).toMatch(/ENOTFOUND/); });
  it("name tokens drop generic words", () => expect(nameTokens("Washington Harbour Partners")).toEqual(["washington", "harbour"]));
});
