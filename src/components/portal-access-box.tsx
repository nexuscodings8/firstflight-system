// Whether the client has activated their portal account, and resending the activation email (staff).
import { resendActivation } from "@/app/staff/(app)/clients/actions";
import { accessOf } from "@/lib/activation";
import { PORTAL_STATUS_LABEL, PORTAL_STATUS_TONE, canResend } from "@/lib/activation-status";
import { dateTime } from "@/lib/format";
import { ActionForm } from "./action-form";

export async function PortalAccessBox({ clientId, canAct }: { clientId: string; canAct: boolean }) {
  const a = (await accessOf([clientId])).get(clientId);
  if (!a) return null;
  const valid = !!a.latest && !a.latest.usedAt && a.status === "AWAITING";
  return (
    <div className="rounded-xl border border-line p-3 text-sm" data-testid="portal-access">
      <p><span className="muted">Client portal:</span> <span className={`badge ${PORTAL_STATUS_TONE[a.status]}`} data-testid="portal-status">{PORTAL_STATUS_LABEL[a.status]}</span></p>
      {a.latest && a.status !== "ACTIVATED" && <p className="mt-1 text-xs muted">Last activation email: {a.latest.emailedAt ? dateTime(a.latest.emailedAt) : dateTime(a.latest.createdAt)}, {a.latest.emailStatus ? a.latest.emailStatus.toLowerCase() : "not sent"}{a.latest.emailError ? ` (${a.latest.emailError})` : ""} · link {valid ? `valid until ${dateTime(a.latest.expiresAt)}` : "no longer valid"}</p>}
      {canAct && canResend(a.status) && <ActionForm action={resendActivation} submit={a.latest ? "Resend activation email" : "Send activation email"} className="mt-2" buttonClass="btn-ghost btn-sm"><input type="hidden" name="userId" value={clientId} /></ActionForm>}
    </div>
  );
}
