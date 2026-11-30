import { accounts, TYPE_LABEL } from "@/lib/accounting/reports";
import { ActionForm } from "@/components/action-form";
import { addAccount } from "../actions";

export const metadata = { title: "Chart of accounts" };

export default async function AccountsPage() {
  const accs = await accounts();
  return (
    <>
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Chart of accounts</h1><p className="mt-1 text-sm muted">The accounts the books use. Payments post to cash (1000), bank (1010), mobile money (1020), card (1030) or loan partner (1150) accounts, and to the service&apos;s fee income account.</p></div>
      <section className="card overflow-x-auto p-5">
        <table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Code</th><th className="py-2 pr-3">Account</th><th className="py-2 pr-3">Type</th><th className="py-2">Notes</th></tr></thead>
          <tbody className="divide-y divide-line">{accs.map((a) => <tr key={a.id} data-testid="account-row"><td className="py-2 pr-3 font-mono">{a.code}</td><td className="py-2 pr-3">{a.name}</td><td className="py-2 pr-3">{TYPE_LABEL[a.type]}</td><td className="py-2 muted">{[a.cash && "cash account", a.contra && "contra account (reduces income)"].filter(Boolean).join(", ")}</td></tr>)}</tbody></table>
      </section>
      <section className="card p-5">
        <h2 className="text-xl">Add an account</h2>
        <ActionForm action={addAccount} submit="Add account" className="mt-3 grid gap-3 sm:grid-cols-4">
          <div><label className="label" htmlFor="ac-c">Code (4 digits)</label><input id="ac-c" name="code" className="input" required pattern="\d{4}" /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="ac-n">Name</label><input id="ac-n" name="name" className="input" required maxLength={120} /></div>
          <div><label className="label" htmlFor="ac-t">Type</label><select id="ac-t" name="type" className="input">{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-4"><input type="checkbox" name="cash" className="size-4 accent-brand" /> Cash account (bank, mobile money or cash box), for assets only</label>
        </ActionForm>
      </section>
    </>
  );
}
