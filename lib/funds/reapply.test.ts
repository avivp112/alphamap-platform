import { describe, it, expect } from "vitest";
import { reapplyRules, type Row } from "./reapply.ts";

const row = (o: Partial<Row>): Row => ({ id: "f1.1.1", firm: "T Capital", field: "", status: "accepted", value: "", reason: "", source_url: "", source_type: "", quote: "", quote_original: "", quote_translated: "", role_class: "", extra: "", ...o });
describe("reapplyRules", () => {
  it("a stat is no longer a description; a contact link is dropped; an address HQ becomes an office; a stated HQ stays", () => {
    const { rows, changes } = reapplyRules([
      row({ id: "a", field: "description", quote: "We lead or co-lead more than 83% of our investments." }),
      row({ id: "b", field: "description", quote: "T is an early-stage venture capital firm." }),
      row({ id: "c", field: "contact_page", value: "https://t.vc/contact", quote: "Contact" }),
      row({ id: "d", field: "headquarters", value: "Stamford, United States", quote: "700 Fairfield Avenue, Stamford, CT" }),
      row({ id: "e", field: "headquarters", value: "London, United Kingdom", quote: "T is headquartered in London, United Kingdom." }),
    ]);
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by("a").status).toBe("rejected"); expect(by("b").status).toBe("accepted"); expect(by("c").status).toBe("rejected");
    expect(by("d").field).toBe("office"); expect(by("e").field).toBe("headquarters"); expect(changes).toHaveLength(3);
  });
  it("the senior count is a number up to 30% unknown, 'unknown' above it or with nobody found", () => {
    const p = (id: string, title: string, sen: string) => row({ id, field: "partner", value: `Jane ${id} — ${title}`, extra: `seniority=${sen}` });
    const cnt = (rows: Row[]) => reapplyRules(rows).rows.find((r) => r.field === "senior_investors")?.value;
    expect(cnt([p("1", "Partner", "senior_investor"), p("2", "Partner", "senior_investor"), p("3", "Associate", "other"), p("4", "", "unknown")])).toBe("2");   // 25% unknown
    expect(cnt([p("1", "Partner", "senior_investor"), p("2", "", "unknown"), p("3", "", "unknown"), p("4", "Associate", "other")])).toBe("unknown");              // 50% unknown
    expect(cnt([row({ id: "x", field: "description", quote: "T is a venture capital firm." })])).toBe("unknown");                                                    // nobody found
  });
});
