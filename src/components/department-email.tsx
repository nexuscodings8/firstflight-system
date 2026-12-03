import { ActionForm } from "@/components/action-form";
import { retryEmail, sendDepartmentTest } from "@/app/staff/(app)/email-actions";
import type { departmentHistory } from "@/lib/department-email";
import { DEPARTMENT_LABEL, departmentSender, type Department } from "@/lib/mailer";

const fmt = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kigali" }).format(d);
export const EMAIL_STATUS_LABEL = { SENT: "Accepted by mail server", FAILED: "Failed", SKIPPED: "Not sent (account not set up)", SENDING: "Sending…" } as const;
const TONE = { SENT: "bg-emerald-50 text-emerald-800", FAILED: "bg-red-50 text-red-700", SKIPPED: "bg-red-50 text-red-700", SENDING: "bg-slate-100 text-slate-700" } as const;

/** Which mailbox a department sends from and where replies go; or what is missing on the server (names, never values). */
export function SenderPanel({ department, isAdmin }: { department: Exclude<Department, "GENERAL">; isAdmin: boolean }) {
  const d = departmentSender(department);
  if (!d.ready) return (
    <section className="card border-2 border-gold p-4 text-sm" data-testid="sender-missing">
      <p className="font-semibold">The {DEPARTMENT_LABEL[department]} mailbox is not connected yet, so these emails can&apos;t be sent.</p>
      {isAdmin ? <p className="mt-1">On the server, add to <code>.env</code>: {d.missing.map((k) => <code key={k} className="mr-1 rounded bg-mist px-1">{k}</code>)} and restart the app. See the deployment notes.</p>
        : <p className="mt-1">Please ask an administrator to connect it.</p>}
    </section>
  );
  return (
    <section className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm" data-testid="sender-ready">
      <p>Sends from <strong data-testid="sender-address">{d.address}</strong> · replies go to <strong>{d.replyTo}</strong>
        {d.mismatch && <span className="mt-1 block text-red-700">Warning: the sending address differs from the mailbox the server logs in with; the mail server may refuse or flag these emails.</span>}</p>
      <ActionForm action={sendDepartmentTest} submit="Send a test to my own address" pendingLabel="Sending…" resetOnSuccess={false} buttonClass="btn-ghost btn-sm" className="grid gap-2">
        <input type="hidden" name="department" value={department} />
      </ActionForm>
    </section>
  );
}

type Row = Awaited<ReturnType<typeof departmentHistory>>[number];
export function EmailHistory({ rows, showClient, empty }: { rows: Row[]; showClient: boolean; empty: string }) {
  if (!rows.length) return <p className="mt-3 text-sm muted">{empty}</p>;
  return (
    <ul className="mt-3 divide-y divide-line" data-testid="email-history">
      {rows.map((r) => (
        <li key={r.id} className="py-3" data-testid="email-row" data-status={r.status}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{r.subject}</p>
              <p className="text-sm muted">To {r.to}{showClient && r.clientName ? ` (${r.clientName})` : ""} · from {r.from ?? DEPARTMENT_LABEL[r.department ?? "GENERAL"]} · by {r.sentBy ?? "system"} · {fmt(r.createdAt)}{r.sentAt ? ` · accepted ${fmt(r.sentAt)}` : ""}</p>
              {!!r.attachments?.length && <p className="text-sm muted">Attached: {r.attachments.map((a) => a.kind === "UPLOAD" ? a.name : `${a.kind === "INVOICE" ? "invoice" : "receipt"} PDF`).join(", ")}</p>}
              {r.error && <p className="text-sm text-red-700">{r.error}</p>}
            </div>
            <span className={`badge ${TONE[r.status]}`} data-testid="email-status">{EMAIL_STATUS_LABEL[r.status]}</span>
          </div>
          <details className="mt-1 text-sm"><summary className="cursor-pointer text-brand">Message</summary><p className="mt-1 whitespace-pre-wrap rounded-lg bg-mist p-3">{r.body}</p></details>
          {(r.status === "FAILED" || r.status === "SKIPPED") && (
            <ActionForm action={retryEmail} submit="Try again" pendingLabel="Sending…" resetOnSuccess={false} buttonClass="btn-ghost btn-sm" className="mt-2 grid gap-2"><input type="hidden" name="id" value={r.id} /></ActionForm>
          )}
        </li>
      ))}
    </ul>
  );
}
