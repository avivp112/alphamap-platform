import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { User } from "@supabase/supabase-js";
import { Layout } from "../components/Layout";
import { IntegrationsCard } from "../components/profile/IntegrationsCard";
import { useProfileT } from "../components/profile/useProfileT";
import {
  supabase, fetchAlertsFilter, setAlertsFiltered, fetchPreferenceSignalCount, fetchUserMandate, type UserMandate,
} from "../../lib/supabase";
import { useUserPlan, PLAN_LABEL } from "../../lib/plan";
import { buildExport, checkPassword, cleanField, exportFileName, initialsOf, MIN_PASSWORD, profileLine } from "../../lib/profile";
import { downloadText, fetchExportData, fetchProfileCounts, type ProfileCounts } from "../../lib/profileData";
import { thesisParts } from "../../lib/alpha";

interface Me {
  name: string | null; email: string | null; createdAt: string | null; provider: string | null;
  title: string | null; firm: string | null; country: string | null;
  marketingOptIn: boolean; termsAcceptedAt: string | null;
}

const PROVIDER_LABEL: Record<string, string> = { email: "Email & password", google: "Google", linkedin_oidc: "LinkedIn" };

function toMe(u: User): Me {
  const m = u.user_metadata ?? {};
  const s = (k: string) => ((m[k] as string | undefined)?.trim() || null);
  return {
    name: s("full_name"), email: u.email ?? null, createdAt: u.created_at ?? null, provider: (u.app_metadata?.provider as string | undefined) ?? null,
    title: s("job_title"), firm: s("firm"), country: s("country"),
    marketingOptIn: Boolean(m.marketing_opt_in), termsAcceptedAt: (m.terms_accepted_at as string | undefined) ?? null,
  };
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e));

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-10 flex-none rounded-full transition-colors disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-am-accent/40 ${on ? "bg-am-ink" : "bg-am-line"}`}>
      <span className={`absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

function Card({ title, action, children, className = "" }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-[14px] border border-am-line bg-am-surface p-6 shadow-am-1 ${className}`}>
      {(title || action) && <div className="mb-4 flex items-center gap-3"><h2 className="flex-1 text-[15px] font-semibold text-am-ink">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

const ctl = "h-9 px-3.5 rounded-am-ctl border border-am-line bg-am-surface text-am-body font-medium text-am-ink hover:bg-am-canvas disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-am-accent/40";
const ctlPrimary = "h-9 px-4 rounded-am-ctl border border-am-ink bg-am-ink text-am-body font-semibold text-white hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-am-accent/40";
const input = "h-10 w-full rounded-am-ctl border border-am-line bg-am-surface px-3 text-am-body text-am-ink focus:outline-none focus:ring-2 focus:ring-am-accent/30";

/** The signed-in user's profile (?ui=2): identity, what they look for, Your Alpha at a glance, alerts, account. */
export function ProfileRedesign() {
  const tt = useProfileT();
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const { plan } = useUserPlan();
  const [me, setMe] = useState<Me | null>(null);
  const [mandate, setMandate] = useState<UserMandate | null>(null);
  const [signals, setSignals] = useState<number | null>(null);
  const [counts, setCounts] = useState<ProfileCounts | null>(null);
  const [alertsFilter, setAlertsFilter] = useState<{ hasMandate: boolean; filtered: boolean } | null>(null);

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", title: "", firm: "", country: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ next: "", confirm: "" });

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => { if (!cancelled && data.user) setMe(toMe(data.user)); });
    fetchUserMandate().then((m) => { if (!cancelled) setMandate(m); }).catch(() => undefined);
    fetchPreferenceSignalCount().then((n) => { if (!cancelled) setSignals(n); }).catch(() => undefined);
    fetchProfileCounts().then((c) => { if (!cancelled) setCounts(c); });
    fetchAlertsFilter().then((a) => { if (!cancelled) setAlertsFilter(a); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const flash = (tone: "ok" | "err", text: string) => { setNote({ tone, text }); if (tone === "ok") setTimeout(() => setNote((n) => (n?.text === text ? null : n)), 3500); };

  function startEdit() {
    if (!me) return;
    setForm({ name: me.name ?? "", title: me.title ?? "", firm: me.firm ?? "", country: me.country ?? "" });
    setEditing(true); setNote(null);
  }

  async function saveProfile() {
    setBusy("profile"); setNote(null);
    try {
      const { data, error } = await supabase.auth.updateUser({ data: {
        full_name: cleanField(form.name, 120), job_title: cleanField(form.title, 120), firm: cleanField(form.firm, 120), country: cleanField(form.country, 80),
      } });
      if (error) throw error;
      if (data.user) setMe(toMe(data.user));
      setEditing(false); flash("ok", tt("saved", "Saved"));
    } catch (e) { flash("err", errText(e)); } finally { setBusy(null); }
  }

  async function setMarketing(on: boolean) {
    if (!me) return;
    const before = me;
    setMe({ ...me, marketingOptIn: on }); setBusy("marketing");
    try {
      const { error } = await supabase.auth.updateUser({ data: { marketing_opt_in: on } });
      if (error) throw error;
    } catch (e) { setMe(before); flash("err", errText(e)); } finally { setBusy(null); }
  }

  async function setFilter(on: boolean) {
    if (!alertsFilter) return;
    const before = alertsFilter;
    setAlertsFilter({ ...alertsFilter, filtered: on }); setBusy("alerts");
    try { await setAlertsFiltered(on); } catch (e) { setAlertsFilter(before); flash("err", errText(e)); } finally { setBusy(null); }
  }

  const pwProblem = pw.next || pw.confirm ? checkPassword(pw.next, pw.confirm) : null;
  async function savePassword() {
    if (checkPassword(pw.next, pw.confirm)) return;
    setBusy("password"); setNote(null);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw.next });
      if (error) throw error;
      setPw({ next: "", confirm: "" }); setPwOpen(false); flash("ok", tt("pwChanged", "Password changed"));
    } catch (e) { flash("err", errText(e)); } finally { setBusy(null); }
  }

  async function exportData() {
    setBusy("export"); setNote(null);
    try {
      const { sections, skipped } = await fetchExportData();
      const now = new Date();
      downloadText(exportFileName(now), buildExport(sections, skipped, now));
      flash("ok", skipped.length ? tt("exportedPartial", "Exported. Not included: {{list}}", { list: skipped.join(", ") }) : tt("exported", "Your data was downloaded"));
    } catch (e) { flash("err", errText(e)); } finally { setBusy(null); }
  }

  async function signOut() {
    setBusy("signout");
    try { await supabase.auth.signOut(); } finally { navigate("/login"); }
  }

  const lang = i18n.language;
  const since = me?.createdAt ? new Date(me.createdAt).toLocaleDateString(lang, { month: "long", year: "numeric" }) : null;
  const line = profileLine([me?.title, me?.firm, me?.country]);
  const parts = thesisParts(mandate);
  const canPassword = !me?.provider || me.provider === "email";

  return (
    <Layout>
      <div className="mx-auto w-full max-w-[1100px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {note && <p role={note.tone === "err" ? "alert" : "status"} className={`rounded-am-ctl border border-am-line bg-am-surface px-4 py-3 text-am-body break-words ${note.tone === "err" ? "text-am-neg" : "text-am-pos"}`}>{note.text}</p>}

        {/* Identity */}
        <Card>
          <div className="flex flex-wrap items-center gap-6">
            <span className="grid h-[84px] w-[84px] flex-none place-items-center rounded-[22px] bg-am-ink text-[28px] font-bold text-white" aria-hidden="true">{me ? initialsOf(me.name, me.email) : ""}</span>
            <div className="min-w-0 flex-[1_1_300px]">
              <h1 className="truncate text-[30px] font-bold leading-tight tracking-tight text-am-ink">{me ? me.name ?? tt("yourAccount", "Your account") : "…"}</h1>
              <p className={`mt-1.5 text-[14px] ${line ? "text-am-ink-2" : "text-am-ink-3"}`}>{line || tt("addDetails", "Add your role, firm and country")}</p>
              <p className="mt-1.5 text-am-caption text-am-ink-3">{[me?.email, since && tt("memberSince", "Member since {{date}}", { date: since }), PLAN_LABEL[plan] && tt("planName", "{{plan}} plan", { plan: PLAN_LABEL[plan] })].filter(Boolean).join(" · ")}</p>
            </div>
            {!editing && <button type="button" className={ctl} onClick={startEdit} disabled={!me}>{tt("edit", "Edit profile")}</button>}
          </div>
          {editing && (
            <form onSubmit={(e) => { e.preventDefault(); void saveProfile(); }} className="mt-6 border-t border-am-line-soft pt-5">
              <div className="grid gap-4 sm:grid-cols-2">
                {([["name", "Full name"], ["title", "Role"], ["firm", "Firm"], ["country", "Country"]] as const).map(([k, label]) => (
                  <div key={k}><label htmlFor={`pf-${k}`} className="mb-1 block text-am-caption text-am-ink-3">{tt(`f_${k}`, label)}</label>
                    <input id={`pf-${k}`} className={input} value={form[k]} maxLength={120} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
                ))}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" className={ctl} onClick={() => setEditing(false)}>{tt("cancel", "Cancel")}</button>
                <button type="submit" className={ctlPrimary} disabled={busy === "profile"}>{tt("save", "Save changes")}</button>
              </div>
            </form>
          )}
        </Card>

        {/* What I look for */}
        <Card title={tt("thesis", "What I look for")} action={<Link to="/onboarding?next=%2Fprofile" className={`${ctl} inline-flex items-center`}>{parts ? tt("editThesis", "Edit thesis") : tt("setThesis", "Set thesis")}</Link>}>
          {parts ? (
            <>
              <div className="grid gap-6 sm:grid-cols-3">
                {([["stage", "Stage", parts.stages], ["sector", "Sector", parts.sectors], ["region", "Region", parts.geographies]] as const).map(([k, label, xs]) => (
                  <div key={k}><p className="text-am-caption text-am-ink-3">{tt(k, label)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">{xs.length ? xs.map((x) => <span key={x} className="inline-flex h-[30px] items-center rounded-lg bg-am-accent-soft px-3 text-[13px] font-semibold text-am-accent">{x}</span>) : <span className="text-am-body text-am-ink-3">—</span>}</div></div>
                ))}
              </div>
              {signals != null && <p className="mt-5 text-am-caption text-am-ink-3">{tt("signals", "{{count}} signals so far · matches sharpen with every follow and pass", { count: signals })}</p>}
            </>
          ) : <p className="text-am-body text-am-ink-3">{tt("thesisEmpty", "Tell AlphaMap what you look for and matches start to appear.")}</p>}
        </Card>

        <div className="flex flex-wrap items-stretch gap-5">
          <Card title={tt("glance", "Your Alpha at a glance")} className="min-w-[300px] flex-[1_1_440px]" action={<Link to="/my-area" className="text-am-body font-medium text-am-accent hover:underline">{tt("open", "Open")}</Link>}>
            <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              {([["following", "following", counts?.following, "/my-area?tab=watchlist"], ["bench", "on the bench", counts?.bench, "/my-area"], ["notes", "notes", counts?.notes, "/my-area?tab=journal"], ["crm", "in CRM", counts?.crm, "/my-area?tab=crm"]] as const)
                .filter(([, , n]) => n != null)
                .map(([k, label, n, to]) => (
                  <Link key={k} to={to} className="block rounded-lg hover:bg-am-canvas">
                    <dd className="text-[28px] font-bold tabular-nums text-am-ink">{n}{k === "bench" && <span className="text-[14px] font-medium text-am-ink-3"> / 7</span>}</dd>
                    <dt className="text-am-caption text-am-ink-3">{tt(`c_${k}`, label)}</dt>
                  </Link>
                ))}
            </dl>
            {counts && Object.values(counts).every((n) => n == null) && <p className="text-am-body text-am-ink-3">{tt("glanceNone", "Nothing to show yet.")}</p>}
          </Card>

          <Card title={tt("alerts", "Alerts and email")} className="min-w-[300px] flex-[1_1_440px]">
            <div className="space-y-4 text-am-body">
              <div className="flex items-center gap-3"><span className="flex-1"><span className="font-medium text-am-ink">{tt("onlyMine", "New companies only if they match my thesis")}</span>
                {alertsFilter && !alertsFilter.hasMandate && <span className="block text-am-caption text-am-ink-3">{tt("needsThesis", "Set your thesis first")}</span>}</span>
                <Switch on={!!alertsFilter?.filtered} onChange={setFilter} disabled={!alertsFilter?.hasMandate || busy === "alerts"} label={tt("onlyMine", "New companies only if they match my thesis")} /></div>
              <div className="flex items-center gap-3"><span className="flex-1 font-medium text-am-ink">{tt("marketing", "Product news and tips by email")}</span>
                <Switch on={!!me?.marketingOptIn} onChange={setMarketing} disabled={!me || busy === "marketing"} label={tt("marketing", "Product news and tips by email")} /></div>
            </div>
          </Card>
        </div>

        <div className="flex flex-wrap items-start gap-5">
          <Card title={tt("plan", "Plan")} className="min-w-[260px] flex-[1_1_260px]">
            <p className="text-[24px] font-bold text-am-ink">{PLAN_LABEL[plan]}</p>
            <Link to="/pricing" className="mt-3 inline-block text-am-body font-medium text-am-accent hover:underline">{tt("viewPlans", "View plans")}</Link>
          </Card>

          <Card title={tt("account", "Account")} className="min-w-[320px] flex-[2_1_520px]">
            <ul className="divide-y divide-am-line-soft text-am-body">
              <li className="flex items-center gap-3 pb-3"><span className="flex-1 font-medium text-am-ink">{tt("signIn", "Sign-in method")}</span><span className="text-am-ink-2">{me?.provider ? PROVIDER_LABEL[me.provider] ?? me.provider : "—"}</span></li>
              {canPassword && (
                <li className="py-3">
                  <div className="flex items-center gap-3"><span className="flex-1 font-medium text-am-ink">{tt("password", "Password")}</span>
                    {!pwOpen && <button type="button" className={ctl} onClick={() => setPwOpen(true)}>{tt("change", "Change")}</button>}</div>
                  {pwOpen && (
                    <form onSubmit={(e) => { e.preventDefault(); void savePassword(); }} className="mt-3 space-y-3">
                      <div><label htmlFor="pw1" className="mb-1 block text-am-caption text-am-ink-3">{tt("newPassword", "New password")}</label><input id="pw1" type="password" autoComplete="new-password" className={input} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></div>
                      <div><label htmlFor="pw2" className="mb-1 block text-am-caption text-am-ink-3">{tt("confirmPassword", "Repeat it")}</label><input id="pw2" type="password" autoComplete="new-password" className={input} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></div>
                      {pwProblem && <p role="alert" className="text-am-caption text-am-neg">{pwProblem === "short" ? tt("pwShort", "At least {{n}} characters.", { n: MIN_PASSWORD }) : tt("pwMismatch", "The two passwords differ.")}</p>}
                      <div className="flex justify-end gap-2"><button type="button" className={ctl} onClick={() => { setPwOpen(false); setPw({ next: "", confirm: "" }); }}>{tt("cancel", "Cancel")}</button>
                        <button type="submit" className={ctlPrimary} disabled={!!checkPassword(pw.next, pw.confirm) || busy === "password"}>{tt("savePassword", "Change password")}</button></div>
                    </form>
                  )}
                </li>
              )}
              <li className="flex items-center gap-3 py-3"><span className="flex-1"><span className="font-medium text-am-ink">{tt("export", "Export my data")}</span><span className="block text-am-caption text-am-ink-3">{tt("exportHint", "Your notes, CRM, watchlist and bench as one file")}</span></span>
                <button type="button" className={ctl} onClick={exportData} disabled={busy === "export"}>{tt("exportBtn", "Export")}</button></li>
              <li className="flex items-center gap-3 py-3"><span className="flex-1 font-medium text-am-ink">{tt("terms", "Terms of use")}</span><span className="text-am-ink-2">{me?.termsAcceptedAt ? tt("accepted", "Accepted {{date}}", { date: new Date(me.termsAcceptedAt).toLocaleDateString(lang, { month: "short", day: "numeric", year: "numeric" }) }) : tt("onFile", "Accepted at registration")}</span></li>
              <li className="flex items-center gap-3 pt-3"><span className="flex-1" /><button type="button" className={ctl} onClick={signOut} disabled={busy === "signout"}>{tt("signOut", "Sign out")}</button></li>
            </ul>
          </Card>
        </div>

        <IntegrationsCard />
      </div>
    </Layout>
  );
}
