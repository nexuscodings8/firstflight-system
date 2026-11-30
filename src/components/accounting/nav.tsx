"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [["/staff/accounting", "Dashboard"], ["/staff/accounting/journal", "Journal"], ["/staff/accounting/ledger", "Ledgers"], ["/staff/accounting/expenses", "Expenses"], ["/staff/accounting/adjustments", "Controls and adjustments"], ["/staff/accounting/reports", "Financial statements and reports"], ["/staff/accounting/accounts", "Chart of accounts"], ["/staff/accounting/rates", "Exchange rates"]] as const;

export function AccountingNav() {
  const p = usePathname();
  return (
    <nav aria-label="Accounting" className="no-print flex flex-wrap gap-1 rounded-2xl bg-white p-1.5 shadow-sm">
      {TABS.map(([href, label]) => {
        const on = href === "/staff/accounting" ? p === href : p.startsWith(href);
        return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`rounded-xl px-3 py-2 text-sm font-semibold ${on ? "bg-brand text-white" : "text-brand hover:bg-mist"}`}>{label}</Link>;
      })}
    </nav>
  );
}
