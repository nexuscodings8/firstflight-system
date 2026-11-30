"use client";
// Amount + currency, with the exchange rate and the RWF equivalent shown before anything is confirmed.
// The amount entered is never changed: the RWF value is shown next to it.
import { useState } from "react";
import { amountText, convert, rateText, toRwf } from "@/lib/fx-calc";

export type RateOpt = { currency: string; rate: string; name: string; since: string | null };
const parse = (v: string) => { const t = v.replace(/[,\s]/g, ""); return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null; };

export function FxAmount({ id, rates, invoiceCurrency, defaultAmount, label = "Amount paid" }: { id: string; rates: RateOpt[]; invoiceCurrency?: string; defaultAmount?: string; label?: string }) {
  const usable = rates.length ? rates : [{ currency: "RWF", rate: "1", name: "Rwandan franc", since: null }];
  const [currency, setCurrency] = useState(usable.some((r) => r.currency === invoiceCurrency) ? invoiceCurrency! : usable[0].currency);
  const [amount, setAmount] = useState(defaultAmount ?? "");
  const r = usable.find((x) => x.currency === currency);
  const inv = invoiceCurrency ? usable.find((x) => x.currency === invoiceCurrency) : undefined;
  const cents = parse(amount);
  return (
    <>
      <div><label className="label" htmlFor={`${id}-amt`}>{label}</label><input id={`${id}-amt`} name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="input" required /></div>
      <div><label className="label" htmlFor={`${id}-cur`}>Currency</label>
        <select id={`${id}-cur`} name="currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>{usable.map((x) => <option key={x.currency} value={x.currency}>{x.currency}{x.name ? ` (${x.name})` : ""}</option>)}</select></div>
      <input type="hidden" name="shownRate" value={r?.rate ?? ""} />
      <div className="rounded-xl border border-brand/20 bg-white p-3 text-sm sm:col-span-2" data-testid="fx-preview" aria-live="polite">
        {cents === null ? <p className="muted">Enter the amount to see its RWF equivalent.</p> : (
          <dl className="grid gap-1 sm:grid-cols-2">
            <div><dt className="inline muted">Amount entered: </dt><dd className="inline font-semibold" data-testid="fx-entered">{amountText(cents, currency)}</dd></div>
            <div><dt className="inline muted">Exchange rate: </dt><dd className="inline font-semibold" data-testid="fx-rate">{currency === "RWF" ? "not needed (RWF)" : r ? rateText(currency, r.rate) : "not set"}</dd></div>
            <div><dt className="inline muted">RWF equivalent: </dt><dd className="inline font-semibold" data-testid="fx-rwf">{r ? amountText(toRwf(cents, r.rate), "RWF") : "-"}</dd></div>
            {invoiceCurrency && invoiceCurrency !== currency && <div><dt className="inline muted">Counts toward the invoice: </dt><dd className="inline font-semibold" data-testid="fx-invoice">{r && inv ? `${amountText(convert(cents, r.rate, inv.rate), invoiceCurrency)} (${rateText(invoiceCurrency, inv.rate)})` : `no ${invoiceCurrency} rate set`}</dd></div>}
            {r?.since && currency !== "RWF" && <p className="text-xs muted sm:col-span-2">Rate in effect since {r.since}. It is locked for this payment when you confirm.</p>}
          </dl>
        )}
      </div>
    </>
  );
}
