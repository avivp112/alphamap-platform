import React from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowRight, History, Loader2, X } from "lucide-react";
import { BrandMark } from "../BrandMark";
import { alertKind, relativeTime } from "../../../lib/alpha";
import { greetingKey } from "../../../lib/kera";
import type { KeraContext } from "./useKeraContext";

const DEFAULT_PROMPTS = [
  "Which VCs have an open fund offering?",
  "AI infrastructure companies scaling fast",
  "Seed investors writing $1-3M checks",
  "Climate hardware startups founded after 2020",
];

/** The empty state of Home (?ui=2): Kera greets the user, says what changed, and takes the question. */
export function HomeStart({ input, onInput, inputRef, onAsk, sending, recent, onClearRecent, kera }: {
  input: string;
  onInput: (v: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAsk: (q: string) => void;
  sending: boolean;
  recent: string[];
  onClearRecent: () => void;
  kera: KeraContext;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const tt = (k: string, d: string, v?: Record<string, string | number>) => t(`home.v2.${k}`, { defaultValue: d, ...v }) as string;

  const greet = kera.name
    ? tt(greetingKey(new Date().getHours()), { greetMorning: "Good morning, {{name}}.", greetAfternoon: "Good afternoon, {{name}}.", greetEvening: "Good evening, {{name}}." }[greetingKey(new Date().getHours())], { name: kera.name })
    : tt("welcomeBack", "Welcome back.");

  const thesis = kera.prompts.map((p) => p.key === "thesisCompanies"
    ? tt("thesisCompanies", "{{sector}} companies at {{stage}} in {{region}}", p.vars)
    : tt("thesisFunds", "Funds investing at {{stage}} in {{region}}", p.vars));
  const suggestions = [...thesis, ...DEFAULT_PROMPTS.map((p, i) => tt(`p_${i}`, p))].slice(0, 4);

  return (
    <section className="mx-auto w-full max-w-[880px] px-1 pt-8 pb-12 sm:pt-14">
      <div className="flex items-center gap-2.5">
        <BrandMark size={34} />
        <span className="text-[17px] font-bold tracking-tight text-am-ink">Kera</span>
      </div>
      <h1 className="mt-4 text-[30px] font-bold leading-[1.12] tracking-tight text-am-ink sm:text-[40px]">
        {greet}<br /><span className="text-am-ink-2">{tt("sub", "Here is what changed since you last looked.")}</span>
      </h1>

      {kera.ready && (
        <div className="mt-7 overflow-hidden rounded-[14px] border border-am-line bg-am-surface shadow-am-1">
          <div className="flex items-center gap-3 px-5 py-3.5">
            <h2 className="flex-1 text-[15px] font-semibold text-am-ink">{tt("noticed", "Kera noticed")}</h2>
            <span className="hidden text-am-caption text-am-ink-3 sm:inline">{tt("noticedHint", "From companies you follow and what you look for")}</span>
          </div>
          {kera.noticed.length === 0 ? (
            <p className="border-t border-am-line-soft px-5 py-4 text-am-body text-am-ink-3">{tt("nothingNew", "Nothing new yet. Follow companies in Your Alpha and Kera tells you when they change.")}</p>
          ) : kera.noticed.map((n) => {
            const kind = alertKind(n.type);
            return (
              <div key={n.id} className="flex items-start gap-3 border-t border-am-line-soft px-5 py-3.5">
                <span aria-hidden="true" className={`mt-1.5 h-2 w-2 flex-none rounded-full ${kind === "match" ? "bg-am-pos" : kind === "filing" ? "bg-am-accent" : "bg-am-warn"}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-am-ink">{n.title}</p>
                  <p className="mt-0.5 text-am-caption text-am-ink-3">{[n.body, relativeTime(n.created_at, i18n.language)].filter(Boolean).join(" · ")}</p>
                </div>
                {n.link && <button type="button" onClick={() => navigate(n.link as string)} className="h-8 flex-none rounded-am-ctl border border-am-line bg-am-surface px-3 text-am-body font-semibold text-am-ink hover:bg-am-canvas">{tt("open", "Open")}</button>}
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); onAsk(input); }} className="mt-5">
        <div className="flex items-center gap-3 rounded-2xl border border-am-line bg-am-surface py-2.5 pl-5 pr-2.5 shadow-[0_8px_30px_rgba(15,23,42,0.06)] transition-shadow focus-within:border-am-ink-3 focus-within:shadow-[0_12px_40px_rgba(15,23,42,0.10)]">
          <label htmlFor="home-ask" className="sr-only">{tt("askLabel", "Ask Kera")}</label>
          <input id="home-ask" ref={inputRef} type="text" value={input} onChange={(e) => onInput(e.target.value)} autoComplete="off" spellCheck={false}
            placeholder={tt("placeholder", "Or ask Kera anything…")}
            className="h-11 min-w-0 flex-1 bg-transparent text-[16px] text-am-ink placeholder:text-am-ink-3 focus:outline-none sm:text-[17px]" />
          {input && (
            <button type="button" onClick={() => { onInput(""); inputRef.current?.focus(); }} aria-label={t("aiSearch.clearSearch") as string}
              className="flex-none rounded-full p-1.5 text-am-ink-3 hover:bg-am-canvas hover:text-am-ink"><X className="h-4 w-4" aria-hidden="true" /></button>
          )}
          <button type="submit" disabled={!input.trim() || sending} aria-label={tt("ask", "Ask")}
            className="grid h-11 w-11 flex-none place-items-center rounded-[10px] bg-am-ink text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />}
          </button>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <button key={s} type="button" onClick={() => onAsk(s)}
            className="inline-flex h-[34px] items-center rounded-[10px] border border-am-line bg-am-surface px-3.5 text-[13px] text-am-ink-2 transition-colors hover:border-am-ink-3 hover:text-am-ink">{s}</button>
        ))}
      </div>
      <p className="mt-4 text-am-caption text-am-ink-3">{tt("grounded", "Kera answers only from AlphaMap records and shows its sources.")}</p>

      {recent.length > 0 && (
        <div className="mt-9 overflow-hidden rounded-[14px] border border-am-line bg-am-surface">
          <div className="flex items-center px-5 py-3.5">
            <h2 className="flex-1 text-[14px] font-semibold text-am-ink">{tt("recent", "Pick up where you left off")}</h2>
            <button type="button" onClick={onClearRecent} className="text-am-caption text-am-ink-3 hover:text-am-ink">{tt("clearRecent", "Clear")}</button>
          </div>
          <ul>
            {recent.map((q) => (
              <li key={q} className="border-t border-am-line-soft">
                <button type="button" onClick={() => onAsk(q)} className="flex w-full items-center gap-3 px-5 py-3 text-left text-[14px] text-am-ink hover:bg-am-canvas">
                  <History className="h-4 w-4 flex-none text-am-ink-3" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{q}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t border-am-line-soft px-5 py-2 text-am-caption text-am-ink-3">{tt("onDevice", "Kept on this device")}</p>
        </div>
      )}
    </section>
  );
}
