import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ForgotForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPage() {
  return (
    <AuthShell title="Reset your password" intro="We email a one-hour link to your address so you can choose a new password.">
      <h2 className="text-2xl">Forgot your password?</h2>
      <div className="mt-5"><ForgotForm portal="client" /></div>
      <p className="mt-5 text-sm"><Link className="font-semibold text-brand underline" href="/login">Back to sign-in</Link></p>
    </AuthShell>
  );
}
