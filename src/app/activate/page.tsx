import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { findActivation } from "@/lib/tokens";
import { ActivateForm, NewLinkForm } from "@/components/activate-form";

export const metadata = { title: "Activate your account", robots: { index: false } };

export default async function Activate({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? "";
  const t = await findActivation(token);
  const u = t ? await db.query.users.findFirst({ where: eq(s.users.id, t.userId), columns: { name: true, email: true, role: true } }) : null;
  return (
    <div className="bg-mist py-10">
      <div className="wrap max-w-md">
        <div className="card p-6">
          <h1 className="font-display text-2xl font-bold">Activate your account</h1>
          {u ? <><p className="mt-1 mb-5 text-sm muted">{u.role === "CLIENT" ? <>Welcome, {u.name}. Create your password to open your client portal: your applications, documents and payments are already there.</> : <>Welcome to the FIRST FLIGHT team, {u.name}. Create your password to open the Staff portal.</>}</p><ActivateForm token={token} email={u.email} /></>
            : <><p className="mt-2" data-testid="link-invalid">This activation link has expired or was already used. If you&apos;ve already created your password, sign in (<a className="font-semibold text-brand underline" href="/login">client portal</a> or <a className="font-semibold text-brand underline" href="/staff/login">staff portal</a>). Otherwise, ask for a new link:</p><NewLinkForm /></>}
        </div>
      </div>
    </div>
  );
}
