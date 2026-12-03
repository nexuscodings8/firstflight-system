"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { UserState } from "@/app/staff/(app)/users/actions";

/** Like ActionForm. When an invitation or reset email could not be delivered, shows the single-use link once so the
 * administrator can pass it on in person (no password is ever shown). */
export function UserActionForm({ action, children, submit, className = "grid gap-3", buttonClass = "btn-primary btn-sm justify-self-start", resetOnSuccess = true }: {
  action: (s: UserState, fd: FormData) => Promise<UserState>; children: React.ReactNode; submit: string; className?: string; buttonClass?: string; resetOnSuccess?: boolean;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const [copiedFor, setCopiedFor] = useState<string | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} className={className} onSubmit={(e) => {
      // Submit without React's automatic form reset, so typed values survive a validation error.
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      startTransition(() => run(fd));
    }}>
      {children}
      <button className={buttonClass} disabled={pending}>{pending ? "Working…" : submit}</button>
      {state?.error && <p role="alert" className="w-full text-sm font-medium text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="w-full text-sm font-medium text-emerald-700">{state.ok}</p>}
      {state?.link && (
        <div className="w-full rounded-xl border-2 border-gold bg-gold/10 p-3 text-sm" data-testid="undelivered-link">
          <p className="font-semibold">The email to {state.forEmail} was not delivered</p>
          <p className="mt-1">Use <strong>Resend</strong> once email works, or give them this secure single-use link in person:</p>
          <p className="mt-1 flex flex-wrap items-center gap-2"><code data-testid="invite-link" className="break-all rounded-lg bg-white px-2 py-1 font-mono text-xs">{state.link}</code>
            <button type="button" className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(state.link!); setCopiedFor(state.link!); }}>{copiedFor === state.link ? "Copied" : "Copy"}</button></p>
          <p className="mt-1 text-xs muted">It lets them create their own password and stops working once used. It is shown only now.</p>
        </div>
      )}
    </form>
  );
}
