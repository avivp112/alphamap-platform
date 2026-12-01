import { describe, it, expect } from "vitest";
import { looksEnglish, translateItems, markTranslatedQuote, quotePair, parseNumberedTranslation, TRANSLATION_MARK, withoutLanguageFolder, hasEnglishCounterpart, buildTranslateRequest, TRANSLATE_MAX_DEFAULT } from "./translate";

const pt = "A saúde é complexa, mas o seu cuidado não precisa ser. Conheça os planos de saúde da Sami com médico pessoal, atendimento rápido e aplicativo para toda a família e para as empresas. ".repeat(3);
const en = "We build software for hospitals and our platform helps the teams that work with patients. You can use it on your phone, and it is made for all of them. ".repeat(3);
const ar = "نحن بنك رقمي يقدم خدمات مصرفية للأفراد والشركات من خلال تطبيق الجوال ويتيح تحويل الأموال بسهولة وأمان. ".repeat(4);

describe("translation before verification (owner, round 10)", () => {
  it("tells English from Portuguese, Arabic and Polish", () => {
    expect(looksEnglish(en)).toBe(true);
    expect(looksEnglish(pt)).toBe(false);
    expect(looksEnglish(ar)).toBe(false);
    expect(looksEnglish("Zbudowaliśmy platformę dla szpitali i klinik. Nasz zespół pracuje z pacjentami w całej Polsce i oferuje opiekę dla każdego. ".repeat(3))).toBe(false);
    expect(looksEnglish("short")).toBe(true);
  });
  it("appends the translation, line by line, to non-English items only, once; a quote goes back to its original line", async () => {
    const client = { messages: { create: async (req: { messages: Array<{ content: string }> }) => ({ content: [{ type: "text", text: req.messages[0].content.split("\n").map((l) => { const [n] = l.split("\t"); return `${n}\t${n === "1" ? "Sami sells health plans with a personal doctor." : "It was founded by Vitor Asseituno in 2020."}`; }).join("\n") }] }) } } as never;
    const items = [{ url: "https://sami.com.br", content: pt.trim().replace(/\. /g, ".\n") }, { url: "https://x.com", content: en }];
    expect(await translateItems(items, client, "m")).toBe(1);
    expect(items[0].content).toContain(TRANSLATION_MARK);
    expect(items[1].content).toBe(en);
    expect(await translateItems(items, client, "m")).toBe(0);
    expect(markTranslatedQuote("It was founded by Vitor Asseituno in 2020.", items[0] as never)).toMatch(/^\[machine translation\]/);
    expect(markTranslatedQuote("A saúde é complexa", items[0] as never)).toBe("A saúde é complexa");
    const pair = quotePair("It was founded by Vitor Asseituno in 2020.", items[0] as never);
    expect(pair.translated).toBe("It was founded by Vitor Asseituno in 2020.");
    expect(pair.original).toContain("saúde");
    expect(quotePair("A saúde é complexa, mas o seu cuidado não precisa ser.", items[0] as never)).toEqual({ original: "A saúde é complexa, mas o seu cuidado não precisa ser.", translated: null });
  });
  it("reads a numbered answer back against the lines it was given", () => {
    expect(parseNumberedTranslation("1\tHello world\n3\tThird", ["a", "b", "c"])).toEqual([{ original: "a", english: "Hello world" }, { original: "c", english: "Third" }]);
  });
});

describe("owner, 2026-11-27: what a translation costs", () => {
  const fr = "Notre plateforme aide les équipes de sécurité à protéger leurs sites contre les robots et les attaques, avec une solution simple pour toute l'entreprise. ".repeat(4);
  const fake = () => { const seen: string[] = []; return { seen, client: { messages: { create: async (req: { messages: Array<{ content: string }> }) => { seen.push(req.messages[0].content); return { content: [{ type: "text", text: req.messages[0].content.split("\n").map((l) => `${l.split("\t")[0]}\tOur platform helps security teams protect their sites from bots and attacks.`).join("\n") }] }; } } } as never }; };
  it("a language folder is taken off the address", () => {
    expect(withoutLanguageFolder("https://www.datadome.co/fr/blog")).toBe("https://datadome.co/blog");
    expect(withoutLanguageFolder("https://insightec.com/jp/about-us/")).toBe("https://insightec.com/about-us");
    expect(withoutLanguageFolder("https://x.com/pt-br/")).toBe("https://x.com/");
    expect(withoutLanguageFolder("https://x.com/en/about")).toBeNull();
    expect(withoutLanguageFolder("https://x.com/about")).toBeNull();
    expect(withoutLanguageFolder("https://x.com/blog/post")).toBeNull();
  });
  it("a page whose English version was read is not translated; one without it is", async () => {
    const { seen, client } = fake();
    const items = [{ url: "https://datadome.co/fr/blog", content: fr }, { url: "https://datadome.co/blog", content: en }, { url: "https://datadome.co/fr/contact", content: fr }];
    expect(hasEnglishCounterpart(items[0], items)).toBe(true);
    expect(hasEnglishCounterpart(items[2], items)).toBe(false);
    expect(await translateItems(items, client, "m")).toBe(1);
    expect(items[0].content).toBe(fr);
    expect(items[2].content).toContain(TRANSLATION_MARK);
    expect(seen).toHaveLength(1);
  });
  it("at most four pages by default, and the request writes no thinking", async () => {
    expect(TRANSLATE_MAX_DEFAULT).toBe(4);
    const { client } = fake();
    const items = Array.from({ length: 7 }, (_, i) => ({ url: `https://s${i}.com/page`, content: pt }));
    expect(await translateItems(items, client, "m")).toBe(4);
    expect(buildTranslateRequest(["a"]).thinking).toEqual({ type: "disabled" });
  });
});
