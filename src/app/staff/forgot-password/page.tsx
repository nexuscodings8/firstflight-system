import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ForgotForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Staff password reset" };

export default function StaffForgotPage() {
  return (
    <AuthShell staff title="Reset your staff password" intro="We email a one-hour link to your work address. Nobody else sees it.">
      <h2 className="text-2xl">Forgot your password?</h2>
      <div className="mt-5"><ForgotForm portal="staff" /></div>
      <p className="mt-5 text-sm"><Link className="font-semibold text-brand underline" href="/staff/login">Back to staff sign-in</Link></p>
    </AuthShell>
  );
}
