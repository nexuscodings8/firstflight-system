"use client";
import { startTransition, useActionState } from "react";
import { activateAccount, requestActivationLink } from "@/app/activate/actions";
import { PasswordInput } from "./auth-forms";

/** Create and confirm a password from an activation link. */
export function ActivateForm({ token, email }: { token: string; email: string }) {
  const [state, run, pending] = useActionState(activateAccount, undefined);
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => run(fd)); }}>
      <input type="hidden" name="token" value={token} />
      <div><label className="label" htmlFor="act-email">Email</label><input className="input bg-mist" id="act-email" value={email} readOnly aria-readonly="true" /></div>
      <PasswordInput id="password" name="password" label="Create Password" autoComplete="new-password" hint="At least 10 characters, with letters and numbers; not your email." />
      <PasswordInput id="confirm" name="confirm" label="Confirm Password" autoComplete="new-password" />
      {state?.error && <p role="alert" className="text-sm font-medium text-red-700">{state.error}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Activate and sign in"}</button>
    </form>
  );
}

/** An expired or used link: the client asks for a new one by email. */
export function NewLinkForm() {
  const [state, run, pending] = useActionState(requestActivationLink, undefined);
  if (state?.ok) return <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{state.ok}</p>;
  return (
    <form className="mt-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => run(fd)); }}>
      <div><label className="label" htmlFor="nl-email">Your email address</label><input className="input" id="nl-email" name="email" type="email" autoComplete="email" required /></div>
      {state?.error && <p role="alert" className="text-sm font-medium text-red-700">{state.error}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Sending…" : "Email me a new activation link"}</button>
    </form>
  );
}
