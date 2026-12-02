import { describe, it, expect } from "vitest";
import { dateFromUrl } from "./newsRelevance";

describe("owner, 2026-12-02: a date that closes the address after a hyphen (nasdaq press releases)", () => {
  it("reads it", () => {
    expect(dateFromUrl("https://www.nasdaq.com/press-release/realpager-to-acquire-buildiumr-2019-11-06", "2026-12-02")).toBe("2019-11-06");
    expect(dateFromUrl("https://www.nasdaq.com/press-release/realpage-closes-acquisition-of-buildium-2019-12-18", "2026-12-02")).toBe("2019-12-18");
    expect(dateFromUrl("https://www.nasdaq.com/press-release/some-title-2024-03-05/?utm=1", "2026-12-02")).toBe("2024-03-05");
  });
  it("not a date in the middle of a slug, not an impossible date, not a date in the future, the older forms stay", () => {
    expect(dateFromUrl("https://example.com/webinar-2020-05-01-recap-of-the-year", "2026-12-02")).toBeNull();
    expect(dateFromUrl("https://example.com/news/title-2019-13-45", "2026-12-02")).toBeNull();
    expect(dateFromUrl("https://example.com/news/title-2031-01-01", "2026-12-02")).toBeNull();
    expect(dateFromUrl("https://techcrunch.com/2021/09/29/gamitee-becomes-joyned/", "2026-12-02")).toBe("2021-09-29");
    expect(dateFromUrl("https://www.insightpartners.com/ideas/israeli-data-security-startup-laminar/", "2026-12-02")).toBeNull();
  });
});
