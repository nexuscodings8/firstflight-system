import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ResetForm } from "@/components/auth-forms";
import { findReset } from "@/lib/tokens";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const t = await findReset(token);
  return (
    <AuthShell title="Choose a new password" intro="Your new password replaces the old one and signs out your other devices.">
      <h2 className="text-2xl">New password</h2>
      {t ? <div className="mt-5"><ResetForm token={token} /></div>
        : <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">This reset link has expired or was already used. <Link className="underline" href="/forgot-password">Ask for a new one</Link>.</p>}
    </AuthShell>
  );
}
