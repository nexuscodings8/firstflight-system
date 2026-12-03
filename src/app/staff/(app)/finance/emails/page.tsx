import Link from "next/link";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, like, or } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { clientDocuments, departmentHistory } from "@/lib/department-email";
import { date, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { EmailHistory, SenderPanel } from "@/components/department-email";
import { sendFinanceEmail } from "../../email-actions";

export const metadata = { title: "Client emails" };
const DEFAULT_BODY = "Dear {{client_name}},\n\n\n\nKind regards,\nFinance Department\nFIRST FLIGHT LTD";

export default async function FinanceEmails({ searchParams }: { searchParams: Promise<{ q?: string; client?: string }> }) {
  const me = await requireUser(["FINANCE", "ADMIN"], "/staff/finance/emails");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const [client] = sp.client ? await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, phone: s.users.phone }).from(s.users).where(and(eq(s.users.id, sp.client), eq(s.users.role, "CLIENT"))) : [];
  let matches: { id: string; name: string; email: string; phone: string | null }[] = [];
  if (q) {
    const pat = `%${q}%`;
    const byRef = await db.select({ clientId: s.applications.clientId }).from(s.applications).where(like(s.applications.reference, pat)).limit(20);
    matches = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, phone: s.users.phone }).from(s.users)
      .where(and(eq(s.users.role, "CLIENT"), or(like(s.users.name, pat), like(s.users.email, pat), like(s.users.phone, pat), byRef.length ? inArray(s.users.id, byRef.map((r) => r.clientId)) : undefined)))
      .orderBy(asc(s.users.name)).limit(20);
  }
  const [docs, history] = await Promise.all([client ? clientDocuments(client.id) : null, departmentHistory(["FINANCE"], client?.id, client ? 100 : 30)]);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-[clamp(26px,3vw,36px)]">Client emails</h1>
        <p className="mt-1 text-sm muted">Send a client a financial update from the Finance mailbox: payment confirmations, reminders, balances, invoices, receipts, refunds. Automated messages (welcome, invitations, application updates) still come from the company address.</p>
      </div>
      <SenderPanel department="FINANCE" isAdmin={me.role === "ADMIN"} />

      <section className="card p-5" aria-labelledby="pick-h">
        <h2 id="pick-h" className="text-xl">{client ? "Client" : "Choose a client"}</h2>
        {client ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2" data-testid="chosen-client">
            <p><strong>{client.name}</strong> · <span data-testid="client-email">{client.email}</span>{client.phone ? ` · ${client.phone}` : ""}</p>
            <Link href="/staff/finance/emails" className="link text-sm">Choose another client</Link>
          </div>
        ) : (
          <>
            <form className="mt-3 flex flex-wrap gap-2" action="/staff/finance/emails">
              <label className="sr-only" htmlFor="cq">Search clients</label>
              <input id="cq" name="q" defaultValue={q} className="input max-w-sm" placeholder="Name, email, phone or application reference" />
              <button className="btn-primary btn-sm">Search</button>
            </form>
            {q && (matches.length ? (
              <ul className="mt-3 divide-y divide-line" data-testid="client-matches">
                {matches.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><strong>{m.name}</strong> <span className="text-sm muted">{m.email}{m.phone ? ` · ${m.phone}` : ""}</span></span><Link href={`/staff/finance/emails?client=${m.id}`} className="btn-ghost btn-sm">Write to {m.name}</Link></li>)}
              </ul>
            ) : <p className="mt-3 text-sm muted">No client matches “{q}”.</p>)}
          </>
        )}
      </section>

      {client && docs && (
        <section className="card p-5" aria-labelledby="write-h">
          <h2 id="write-h" className="text-xl">Write to {client.name}</h2>
          <ActionForm action={sendFinanceEmail} submit="Send email" pendingLabel="Sending…" className="mt-3 grid gap-3">
            <input type="hidden" name="clientId" value={client.id} />
            <input type="hidden" name="key" value={randomUUID()} />
            <div><label className="label" htmlFor="fe-to">To</label><input id="fe-to" value={client.email} readOnly aria-readonly="true" className="input bg-mist" /></div>
            <div><label className="label" htmlFor="fe-s">Subject</label><input id="fe-s" name="subject" className="input" required maxLength={200} placeholder="e.g. Payment received – thank you" /></div>
            <div><label className="label" htmlFor="fe-b">Message</label><textarea id="fe-b" name="body" rows={10} className="input" required defaultValue={DEFAULT_BODY} /><p className="mt-1 text-xs muted">{"{{client_name}}"} is replaced by the client&apos;s name.</p></div>
            {(docs.invoices.length > 0 || docs.receipts.length > 0) && (
              <fieldset className="grid gap-1 text-sm"><legend className="label">Attach this client&apos;s documents (PDF)</legend>
                {docs.invoices.map((i) => <label key={i.id} className="flex items-center gap-2"><input type="checkbox" name="invoice" value={i.id} className="size-4 accent-brand" /> Invoice {i.number} · {i.reference} · {money(i.amount, i.currency)} · {i.status.replace("_", " ").toLowerCase()}</label>)}
                {docs.receipts.map((r) => <label key={r.id} className="flex items-center gap-2"><input type="checkbox" name="receipt" value={r.id} className="size-4 accent-brand" /> Receipt {r.receiptNumber} · {money(r.amount, r.currency)} · {date(r.paidAt)}</label>)}
              </fieldset>
            )}
            <div><label className="label" htmlFor="fe-f">Other files (optional: up to 3, PDF, JPG, PNG or Word, 10 MB in total)</label><input id="fe-f" name="files" type="file" multiple accept="application/pdf,image/jpeg,image/png,.doc,.docx" className="input" /></div>
          </ActionForm>
        </section>
      )}

      <section className="card p-5" aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-xl">{client ? `Finance emails to ${client.name}` : "Latest Finance emails"}</h2>
        <EmailHistory rows={history} showClient={!client} empty={client ? "No Finance emails sent to this client yet." : "No Finance emails yet."} />
      </section>
    </div>
  );
}
