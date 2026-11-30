import { requireUser } from "@/lib/auth";
import { AccountingNav } from "@/components/accounting/nav";

// The accounting module: Finance and administrators only (checked here and again in every action and export).
export default async function AccountingLayout({ children }: { children: React.ReactNode }) {
  await requireUser(["FINANCE", "ADMIN"], "/staff/accounting");
  return <div className="grid gap-5"><AccountingNav />{children}</div>;
}
