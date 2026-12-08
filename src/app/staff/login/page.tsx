import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { IDLE_MS } from "@/lib/session";
import { homeFor } from "@/lib/permissions";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Staff sign in" };

// The Staff & Admin portal's own entry point, separate from the client login and registration.
export default async function StaffLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next, reason } = await searchParams;
  const u = await getCurrentUser();
  if (u) redirect(homeFor(u.role));
  return (
    <AuthShell staff title="FIRST FLIGHT staff portal" intro="For consultants, Finance, content managers and administrators. Each role opens its own dashboard.">
      <h2 className="text-2xl">Staff sign in</h2>
      {reason === "idle" && <p role="status" data-testid="idle-notice" className="mt-2 rounded-xl bg-gold/15 p-3 text-sm">You were signed out after {Math.round(IDLE_MS / 60_000)} minutes without activity, to keep your account safe. Sign in again to continue where you left off.</p>}
      <div className="mt-5"><LoginForm portal="staff" next={next?.startsWith("/staff") ? next : undefined} /></div>
      <p className="mt-5 text-sm">Are you a client? <Link className="font-semibold text-brand underline" href="/login">Client portal sign-in</Link></p>
      <p className="mt-2 text-xs muted">Staff accounts are created by an administrator. There is no self-registration here.</p>
    </AuthShell>
  );
}
