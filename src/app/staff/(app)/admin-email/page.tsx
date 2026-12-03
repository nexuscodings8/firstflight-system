import { randomUUID } from "node:crypto";
import { asc, ne } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { departmentHistory } from "@/lib/department-email";
import { label } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { EmailHistory, SenderPanel } from "@/components/department-email";
import { sendAdminEmail } from "../email-actions";

export const metadata = { title: "Official email" };
const DEFAULT_BODY = "Dear {{name}},\n\n\n\nKind regards,\nAdministration\nFIRST FLIGHT LTD";

export default async function AdminEmail() {
  await requireUser(["ADMIN"], "/staff/admin-email");
  const [staff, history] = await Promise.all([
    db.select({ name: s.users.name, email: s.users.email, role: s.users.role }).from(s.users).where(ne(s.users.role, "CLIENT")).orderBy(asc(s.users.name)),
    departmentHistory(["ADMIN"], undefined, 50),
  ]);
  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-[clamp(26px,3vw,36px)]">Official email</h1>
        <p className="mt-1 text-sm muted">Official administrative correspondence from the Administration mailbox: to staff, clients or anyone else. Automated messages (welcome, invitations, password resets, application updates) still come from the company address.</p>
      </div>
      <SenderPanel department="ADMIN" isAdmin />
      <section className="card p-5" aria-labelledby="aw-h">
        <h2 id="aw-h" className="text-xl">Write an email</h2>
        <ActionForm action={sendAdminEmail} submit="Send email" pendingLabel="Sending…" className="mt-3 grid gap-3">
          <input type="hidden" name="key" value={randomUUID()} />
          <div><label className="label" htmlFor="ae-to">To (email address)</label><input id="ae-to" name="to" type="email" list="ae-staff" className="input" required placeholder="Type an address or pick a staff member" />
            <datalist id="ae-staff">{staff.map((p) => <option key={p.email} value={p.email}>{`${p.name} (${label(p.role)})`}</option>)}</datalist></div>
          <div><label className="label" htmlFor="ae-s">Subject</label><input id="ae-s" name="subject" className="input" required maxLength={200} /></div>
          <div><label className="label" htmlFor="ae-b">Message</label><textarea id="ae-b" name="body" rows={10} className="input" required defaultValue={DEFAULT_BODY} /><p className="mt-1 text-xs muted">{"{{name}}"} is replaced by the person&apos;s name when the address belongs to someone in the system (otherwise “Sir or Madam”).</p></div>
          <div><label className="label" htmlFor="ae-f">Attachments (optional: up to 3, PDF, JPG, PNG or Word, 10 MB in total)</label><input id="ae-f" name="files" type="file" multiple accept="application/pdf,image/jpeg,image/png,.doc,.docx" className="input" /></div>
        </ActionForm>
      </section>
      <section className="card p-5" aria-labelledby="ah-h">
        <h2 id="ah-h" className="text-xl">Sent from the Administration mailbox</h2>
        <EmailHistory rows={history} showClient empty="No administrative emails yet." />
      </section>
    </div>
  );
}
