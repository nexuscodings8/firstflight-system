"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { login, register, requestPasswordReset, resetPassword, staffLogin, type FormState, type ResetState } from "@/app/(auth)/actions";

function Err({ s }: { s: FormState | ResetState }) {
  return s?.error ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{s.error}</p> : null;
}

/** A password field with a Show/Hide button. */
export function PasswordInput({ id, name, label, autoComplete, hint }: { id: string; name: string; label: string; autoComplete: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <input className="input pr-20" id={id} name={name} type={show ? "text" : "password"} autoComplete={autoComplete} required />
        <button type="button" className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-sm font-semibold text-brand hover:bg-mist" aria-controls={id} aria-pressed={show} onClick={() => setShow((v) => !v)}>
          {show ? "Hide" : "Show"}<span className="sr-only"> {label.toLowerCase()}</span>
        </button>
      </div>
      {hint && <p className="mt-1 text-xs muted">{hint}</p>}
    </div>
  );
}

export function LoginForm({ next, portal = "client" }: { next?: string; portal?: "client" | "staff" }) {
  const [state, action, pending] = useActionState(portal === "staff" ? staffLogin : login, undefined);
  return (
    <form action={action} className="grid gap-4">
      <Err s={state} />
      {state?.staffPortal && <Link className="font-semibold text-brand underline" href="/staff/login">Go to the Staff portal sign-in</Link>}
      {state?.clientPortal && <Link className="font-semibold text-brand underline" href="/login">Go to the client portal sign-in</Link>}
      <input type="hidden" name="next" value={next ?? ""} />
      <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.fields?.email} /></div>
      <PasswordInput id="password" name="password" label="Password" autoComplete="current-password" />
      <button className="btn-primary" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      <Link className="text-sm font-semibold text-brand underline" href={portal === "staff" ? "/staff/forgot-password" : "/forgot-password"}>Forgot your password?</Link>
    </form>
  );
}

export function RegisterForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(register, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Err s={state} /></div>
      <input type="hidden" name="next" value={next ?? ""} />
      <div className="sm:col-span-2"><label className="label" htmlFor="name">Full name</label><input className="input" id="name" name="name" autoComplete="name" required defaultValue={state?.fields?.name} /></div>
      <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.fields?.email} /></div>
      <div><label className="label" htmlFor="phone">Phone</label><input className="input" id="phone" name="phone" type="tel" autoComplete="tel" required defaultValue={state?.fields?.phone} /></div>
      <div className="sm:col-span-2"><PasswordInput id="password" name="password" label="Create Password" autoComplete="new-password" hint="At least 10 characters, with letters and numbers." /></div>
      <div className="sm:col-span-2"><PasswordInput id="confirm" name="confirm" label="Confirm Password" autoComplete="new-password" /></div>
      <div className="sm:col-span-2"><button className="btn-gold w-full" disabled={pending}>{pending ? "Creating your account…" : "Create account"}</button></div>
    </form>
  );
}

export function ForgotForm({ portal }: { portal: "client" | "staff" }) {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  if (state?.ok) return <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">{state.ok}</p>;
  return (
    <form action={action} className="grid gap-4">
      <Err s={state} />
      <input type="hidden" name="portal" value={portal} />
      <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" autoComplete="email" required /></div>
      <button className="btn-primary" disabled={pending}>{pending ? "Sending…" : "Email me a reset link"}</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, undefined);
  return (
    <form action={action} className="grid gap-4">
      <Err s={state} />
      <input type="hidden" name="token" value={token} />
      <PasswordInput id="password" name="password" label="New password" autoComplete="new-password" hint="At least 10 characters, with letters and numbers." />
      <PasswordInput id="confirm" name="confirm" label="Confirm new password" autoComplete="new-password" />
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save new password"}</button>
    </form>
  );
}
