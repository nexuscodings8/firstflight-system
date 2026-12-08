import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { IDLE_MS } from "@/lib/session";
import { homeFor } from "@/lib/permissions";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next, reason } = await searchParams;
  if (next?.startsWith("/staff")) redirect(`/staff/login?next=${encodeURIComponent(next)}`);
  const u = await getCurrentUser();
  if (u) redirect(homeFor(u.role));
  return (
    <AuthShell title="Client portal" intro="Sign in to follow your applications and documents.">
      <h2 className="text-2xl">Client sign in</h2>
      {reason === "idle" && <p role="status" data-testid="idle-notice" className="mt-2 rounded-xl bg-gold/15 p-3 text-sm">You were signed out after {Math.round(IDLE_MS / 60_000)} minutes without activity, to keep your account safe. Sign in again to continue where you left off.</p>}
      {next?.startsWith("/apply") && <p className="mt-2 rounded-xl bg-gold/15 p-3 text-sm">Sign in or create an account to finish your application. Your selection is kept.</p>}
      <div className="mt-5"><LoginForm next={next} /></div>
      <p className="mt-5 text-sm">New to FIRST FLIGHT? <Link className="font-semibold text-brand underline" href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Create an account</Link></p>
      <p className="mt-2 text-sm muted">FIRST FLIGHT staff? <Link className="font-semibold text-brand underline" href="/staff/login">Staff &amp; Admin portal</Link></p>
    </AuthShell>
  );
}
