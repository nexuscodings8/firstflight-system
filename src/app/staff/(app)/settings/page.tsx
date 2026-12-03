import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { SERVICES, currentTemplate, getOffice, getRefundPolicies } from "@/lib/settings";
import { SERVICE_LABEL, date } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { CUTOFF_LABEL } from "@/lib/refund-calc";
import { restoreEmailTemplates, saveContractTemplate, saveEmailSettings, saveOffice, saveRefundPolicy, saveSupportSettings, sendTestWelcomes } from "./actions";
import { CLIENT_PLACEHOLDERS, STAFF_PLACEHOLDERS, getEmailSettings, getSupportSettings } from "@/lib/email-settings";

export const metadata = { title: "Settings" };
const PLACEHOLDERS = ["client_name", "client_email", "client_phone", "reference", "listing", "service", "fee", "installments", "date"];

export default async function Settings({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireUser(["ADMIN", "FINANCE"], "/staff/settings");
  const tab = me.role === "FINANCE" ? "refunds" : ((await searchParams).tab ?? "office");
  const tabs = me.role === "ADMIN" ? [["office", "Office"], ["email", "Email & support"], ["refunds", "Refund policies"], ["contracts", "Contracts"]] : [["refunds", "Refund policies"]];
  let body: React.ReactNode;
  if (tab === "refunds") {
    const pol = await getRefundPolicies();
    body = SERVICES.map((sv) => (
      <section key={sv} className="card p-5" aria-labelledby={`rp-${sv}`}>
        <h2 id={`rp-${sv}`} className="text-xl">{SERVICE_LABEL[sv]}</h2>
        <ActionForm action={saveRefundPolicy} submit="Save policy" resetOnSuccess={false} className="mt-3 grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="service" value={sv} />
          <div><label className="label" htmlFor={`a-${sv}`}>Refund requests open after (days from first approved payment)</label><input id={`a-${sv}`} name="eligibleAfterDays" type="number" min={0} max={730} defaultValue={pol[sv].eligibleAfterDays} className="input" /></div>
          <div><label className="label" htmlFor={`w-${sv}`}>…and stay open for (days; 0 = no end)</label><input id={`w-${sv}`} name="windowDays" type="number" min={0} max={1825} defaultValue={pol[sv].windowDays} className="input" /></div>
          <div><label className="label" htmlFor={`rc-${sv}`}>After completion: refund waiting period (days)</label><input id={`rc-${sv}`} name="refundAfterCompletionDays" type="number" min={0} max={730} defaultValue={pol[sv].refundAfterCompletionDays} className="input" /></div>
          <div><label className="label" htmlFor={`co-${sv}`}>Refund cutoff (visa milestone)</label><select id={`co-${sv}`} name="refundCutoff" defaultValue={pol[sv].refundCutoff ?? "NONE"} className="input">{Object.entries(CUTOFF_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="label" htmlFor={`pc-${sv}`}>After completion: reapplication waiting period (days)</label><input id={`pc-${sv}`} name="reapplyAfterCompletionDays" type="number" min={0} max={730} defaultValue={pol[sv].reapplyAfterCompletionDays} className="input" /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowReapplication" defaultChecked={pol[sv].allowReapplication} className="size-4 accent-brand" /> Clients may ask to reapply instead of a refund</label>
          <div className="sm:col-span-2"><label className="label" htmlFor={`t-${sv}`}>Policy text shown to clients</label><textarea id={`t-${sv}`} name="terms" rows={3} defaultValue={pol[sv].terms} className="input" maxLength={1500} /></div>
        </ActionForm>
      </section>
    ));
  } else if (tab === "email") {
    const [e, s, o] = await Promise.all([getEmailSettings(), getSupportSettings(), getOffice()]);
    const ph = (l: readonly string[]) => l.map((p) => `{{${p}}}`).join(" ");
    body = (
      <>
        <section className="card p-5" aria-labelledby="sup-h">
          <h2 id="sup-h" className="text-xl">Client support contacts</h2>
          <p className="mt-1 text-sm muted">Shown on the client portal&apos;s Contact support page and at the bottom of every email. The office address and opening hours come from the <Link href="/staff/settings?tab=office" className="link">Office</Link> tab{o.confirmed ? ` (${o.address})` : " — still placeholders there"}. WhatsApp numbers listed under WhatsApp contacts are shown too.</p>
          <ActionForm action={saveSupportSettings} submit="Save support contacts" resetOnSuccess={false} className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="s-e">Support email</label><input id="s-e" name="email" type="email" defaultValue={s.email} className="input" required /></div>
            <div><label className="label" htmlFor="s-p">Support phone</label><input id="s-p" name="phone" defaultValue={s.phone} className="input" placeholder="+250 792 881 863" /></div>
            <div><label className="label" htmlFor="s-w">WhatsApp number (country code, digits only)</label><input id="s-w" name="whatsapp" inputMode="numeric" defaultValue={s.whatsapp} className="input" placeholder="250792881863" /></div>
            <div><label className="label" htmlFor="s-h">Support hours</label><input id="s-h" name="hours" defaultValue={s.hours} className="input" placeholder="Mon–Fri 8:00–17:00" /></div>
          </ActionForm>
        </section>
        <section className="card p-5" aria-labelledby="em-h">
          <h2 id="em-h" className="text-xl">Welcome emails</h2>
          <p className="mt-1 text-sm muted">Placeholders in double braces are filled in for each person. Passwords are never put in emails: staff get a single-use link to create their own.</p>
          <ActionForm action={saveEmailSettings} submit="Save email settings" resetOnSuccess={false} className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label" htmlFor="e-logo">Logo shown in emails (path on this site or https:// address)</label><input id="e-logo" name="logoUrl" defaultValue={e.logoUrl} className="input" placeholder="/logo-full.png" /></div>
            <div><label className="label" htmlFor="e-cc">Client application continuation link</label><input id="e-cc" name="clientContinueUrl" defaultValue={e.clientContinueUrl} className="input" required /></div>
            <div><label className="label" htmlFor="e-cl">Client login link</label><input id="e-cl" name="clientLoginUrl" defaultValue={e.clientLoginUrl} className="input" required /></div>
            <div><label className="label" htmlFor="e-sl">Staff login link</label><input id="e-sl" name="staffLoginUrl" defaultValue={e.staffLoginUrl} className="input" required /></div>
            <div><label className="label" htmlFor="e-d">Staff invitation link valid for (days)</label><input id="e-d" name="staffInviteDays" type="number" min={1} max={30} defaultValue={e.staffInviteDays} className="input" required /></div>
            <h3 className="mt-2 font-semibold sm:col-span-2">Staff welcome email</h3>
            <div className="sm:col-span-2"><label className="label" htmlFor="e-ss">Subject</label><input id="e-ss" name="staffWelcomeSubject" defaultValue={e.staffWelcomeSubject} className="input" required maxLength={200} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="e-sb">Message</label><textarea id="e-sb" name="staffWelcomeBody" rows={12} defaultValue={e.staffWelcomeBody} className="input font-mono text-sm" required /></div>
            <p className="text-xs muted sm:col-span-2">Available: {ph(STAFF_PLACEHOLDERS)}</p>
            <h3 className="mt-2 font-semibold sm:col-span-2">Client welcome email</h3>
            <div className="sm:col-span-2"><label className="label" htmlFor="e-cs">Subject</label><input id="e-cs" name="clientWelcomeSubject" defaultValue={e.clientWelcomeSubject} className="input" required maxLength={200} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="e-cb">Message</label><textarea id="e-cb" name="clientWelcomeBody" rows={12} defaultValue={e.clientWelcomeBody} className="input font-mono text-sm" required /></div>
            <p className="text-xs muted sm:col-span-2">Available: {ph(CLIENT_PLACEHOLDERS)}</p>
          </ActionForm>
          <div className="mt-4 flex flex-wrap gap-3 border-t border-line pt-4">
            <ActionForm action={sendTestWelcomes} submit={`Send both test emails to ${me.email}`} pendingLabel="Sending…" buttonClass="btn-ghost btn-sm justify-self-start">{null}</ActionForm>
            <ActionForm action={restoreEmailTemplates} submit="Restore default staff email" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="which" value="staff" /></ActionForm>
            <ActionForm action={restoreEmailTemplates} submit="Restore default client email" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="which" value="client" /></ActionForm>
          </div>
        </section>
      </>
    );
  } else if (tab === "contracts") {
    const t = await Promise.all(SERVICES.map((sv) => currentTemplate(sv)));
    body = SERVICES.map((sv, i) => (
      <section key={sv} className="card p-5" aria-labelledby={`ct-${sv}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id={`ct-${sv}`} className="text-xl">{SERVICE_LABEL[sv]} contract</h2><p className="text-sm muted">Version {t[i].version} · {date(t[i].createdAt)}</p></div>
        {t[i].body.includes("[SAMPLE TEXT") && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This is sample wording. Replace it with FIRST FLIGHT&apos;s lawyer-approved contract before real clients sign.</p>}
        <ActionForm action={saveContractTemplate} submit="Save as new version" resetOnSuccess={false} className="mt-3 grid gap-3">
          <input type="hidden" name="service" value={sv} />
          <div><label className="label" htmlFor={`ttl-${sv}`}>Title</label><input id={`ttl-${sv}`} name="title" defaultValue={t[i].title} className="input" required maxLength={150} /></div>
          <div><label className="label" htmlFor={`bd-${sv}`}>Contract text</label><textarea id={`bd-${sv}`} name="body" rows={14} defaultValue={t[i].body} className="input font-mono text-sm" required /></div>
          <p className="text-xs muted">Filled in for each client: {PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}</p>
        </ActionForm>
      </section>
    ));
  } else {
    const o = await getOffice();
    body = (
      <section className="card p-5">
        <h2 className="text-xl">Office details</h2>
        <p className="mt-1 text-sm muted">Used in appointment invitations, contracts and the Location in the website and dashboard footers.{!o.confirmed && " These are placeholders: enter FIRST FLIGHT's real address and Google Maps link."}</p>
        <ActionForm action={saveOffice} submit="Save office details" resetOnSuccess={false} className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor="o-a">Address</label><input id="o-a" name="address" defaultValue={o.address} className="input" required /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o-m">Google Maps link</label><input id="o-m" name="mapsUrl" type="url" defaultValue={o.mapsUrl} className="input" required /></div>
          <div><label className="label" htmlFor="o-p">Office phone</label><input id="o-p" name="phone" defaultValue={o.phone} className="input" /></div>
          <div><label className="label" htmlFor="o-h">Opening hours</label><input id="o-h" name="hours" defaultValue={o.hours} className="input" /></div>
        </ActionForm>
      </section>
    );
  }
  return (
    <div className="grid gap-4">
      <h1 className="text-[clamp(26px,3vw,36px)]">Settings</h1>
      <nav aria-label="Settings sections" className="flex flex-wrap gap-1 text-sm">{tabs.map(([k, t]) => <Link key={k} href={`/staff/settings?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`rounded-lg px-3 py-1.5 font-medium ${tab === k ? "bg-brand text-white" : "bg-white hover:bg-mist"}`}>{t}</Link>)}</nav>
      {body}
    </div>
  );
}
