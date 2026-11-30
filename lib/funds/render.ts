/**
 * lib/funds/render.ts — a page that a site builds with JavaScript (the plain reader gets a shell of a few hundred characters). Jina Reader can run a real browser for such a page
 * (header X-Engine: browser). It is used only for funds' sites, only when the plain read was thin, so v2's page reader is untouched. Free of the search cache: the caller caches.
 */
export const RENDER_MIN_CHARS = 250;

export function renderHeaders(apiKey = process.env.JINA_API_KEY): Record<string, string> {
  const h: Record<string, string> = { Accept: "text/plain", "X-Engine": "browser", "X-Timeout": "35", "X-Return-Format": "markdown" };
  if (apiKey) h.Authorization = `Bearer ${apiKey}`;
  return h;
}

export async function readRendered(url: string, fetchFn: typeof fetch = fetch, timeoutMs = 45_000): Promise<string | null> {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`https://r.jina.ai/${url}`, { headers: renderHeaders(), signal: controller.signal });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    return text.length >= RENDER_MIN_CHARS ? text : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
