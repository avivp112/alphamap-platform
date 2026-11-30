import { describe, it, expect } from "vitest";
import { readRendered, renderHeaders } from "./render.ts";

describe("readRendered", () => {
  it("asks Jina for the browser engine and keeps the key private to the header", async () => {
    let seen: any; const f = (async (u: string, init: any) => { seen = { u, h: init.headers }; return new Response("x".repeat(400)); }) as never;
    const t = await readRendered("https://js-site.vc", f);
    expect(t?.length).toBe(400); expect(seen.u).toBe("https://r.jina.ai/https://js-site.vc"); expect(seen.h["X-Engine"]).toBe("browser");
  });
  it("a thin answer or an error is null", async () => {
    expect(await readRendered("https://a.vc", (async () => new Response("tiny")) as never)).toBeNull();
    expect(await readRendered("https://a.vc", (async () => new Response("no", { status: 500 })) as never)).toBeNull();
    expect(await readRendered("https://a.vc", (async () => { throw new Error("offline"); }) as never)).toBeNull();
  });
  it("sends the Authorization header only when a key is given", () => { expect(renderHeaders("k").Authorization).toBe("Bearer k"); expect(renderHeaders("").Authorization).toBeUndefined(); });
});
