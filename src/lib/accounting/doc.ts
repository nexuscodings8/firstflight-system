import "server-only";
// Every accounting report as one printable/exportable document model: the same rows feed the on-screen preview,
// the PDF and the Excel file, so they can never disagree. Amounts stay as cents until displayed.
import { COMPANY } from "@/lib/company";
import { date } from "@/lib/format";
import { amountText, rateText } from "@/lib/fx-calc";
import { fxTransactions, rateHistory } from "@/lib/fx-report";
import { auditTrail, balanceSheet, cashFlow, financialSummary, incomeStatement, journal, ledger, SOURCE_LABEL, trialBalance } from "./reports";

export type Cell = string | number | null; // number = amount in cents
export type DocRow = { cells: Cell[]; kind?: "section" | "total" | "grand" };
export type ReportDoc = { title: string; subtitle: string; columns: { label: string; amount?: boolean; width: number }[]; rows: DocRow[]; notes: string[] };
export const REPORTS: Record<string, string> = {
  income: "Income statement (profit and loss)", balance: "Balance sheet", cashflow: "Cash flow statement", trial: "Trial balance",
  summary: "Financial summary", audit: "Compliance and audit report", journal: "Journal", ledger: "Ledger",
  rates: "Exchange rate history", fx: "Multi-currency transactions",
};
const stamp = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" });
export const fmtAmount = (c: number, currency: string) => `${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

export async function buildReport(type: string, o: { currency: string; from: string; to: string; accountId?: string | null; sourceType?: string | null }): Promise<ReportDoc | null> {
  const period = `${o.from} to ${o.to}`, cur = o.currency;
  const sub = (s: string) => `${COMPANY.legalName} · ${s} · amounts in ${cur}`;
  const money2 = (label: string, w = 0.72) => [{ label, width: w }, { label: `Amount (${cur})`, amount: true, width: 1 - w }];
  if (type === "trial") {
    const t = await trialBalance(cur, o.to);
    return { title: REPORTS.trial, subtitle: sub(`as of ${o.to}`), columns: [{ label: "Code", width: 0.12 }, { label: "Account", width: 0.48 }, { label: "Debit", amount: true, width: 0.2 }, { label: "Credit", amount: true, width: 0.2 }],
      rows: [...t.rows.map((r) => ({ cells: [r.code, r.name, r.debit || null, r.credit || null] })), { cells: ["", "Total", t.debit, t.credit], kind: "grand" as const }],
      notes: [t.balanced ? "Balanced: total debits equal total credits." : "NOT BALANCED: total debits and credits differ. Investigate before relying on the statements."] };
  }
  if (type === "income") {
    const r = await incomeStatement(cur, o.from, o.to);
    return { title: REPORTS.income, subtitle: sub(period), columns: money2("Account"), rows: [
      { cells: ["Income", null], kind: "section" }, ...r.income.map((x) => ({ cells: [`${x.code} ${x.name}`, x.amount] })), { cells: ["Total income (after refunds)", r.totalIncome], kind: "total" },
      { cells: ["Expenses", null], kind: "section" }, ...r.expenses.map((x) => ({ cells: [`${x.code} ${x.name}`, x.amount] })), { cells: ["Total expenses", r.totalExpenses], kind: "total" },
      { cells: [r.net >= 0 ? "Net profit" : "Net loss", r.net], kind: "grand" }], notes: ["Refunds to clients are shown as negative income."] };
  }
  if (type === "balance") {
    const b = await balanceSheet(cur, o.to);
    return { title: REPORTS.balance, subtitle: sub(`as of ${o.to}`), columns: money2("Account"), rows: [
      { cells: ["Assets", null], kind: "section" }, ...b.assets.map((x) => ({ cells: [`${x.code} ${x.name}`, x.amount] })), { cells: ["Total assets", b.totalAssets], kind: "grand" },
      { cells: ["Liabilities", null], kind: "section" }, ...b.liabilities.map((x) => ({ cells: [`${x.code} ${x.name}`, x.amount] })), { cells: ["Total liabilities", b.totalLiabilities], kind: "total" },
      { cells: ["Equity", null], kind: "section" }, ...b.equity.map((x) => ({ cells: [`${x.code} ${x.name}`, x.amount] })), { cells: ["Earnings to date (income minus expenses)", b.earnings] }, { cells: ["Total equity", b.totalEquity], kind: "total" },
      { cells: ["Total liabilities and equity", b.totalLiabilities + b.totalEquity], kind: "grand" }],
      notes: [b.balanced ? "Balanced: assets equal liabilities plus equity." : "NOT BALANCED: assets differ from liabilities plus equity."] };
  }
  if (type === "cashflow") {
    const f = await cashFlow(cur, o.from, o.to);
    return { title: REPORTS.cashflow, subtitle: sub(period), columns: [{ label: "Activity", width: 0.16 }, { label: "Counterpart account", width: 0.44 }, { label: "Inflows", amount: true, width: 0.2 }, { label: "Outflows", amount: true, width: 0.2 }],
      rows: [{ cells: ["", "Opening cash (cash, bank, mobile money, card)", f.opening, null], kind: "total" }, ...f.rows.map((r) => ({ cells: [r.activity, r.label, r.inflow || null, r.outflow || null] })),
        { cells: ["", "Total", f.inflow, f.outflow], kind: "total" }, { cells: ["", "Net change in cash", f.net, null], kind: "total" }, { cells: ["", "Closing cash", f.closing, null], kind: "grand" }],
      notes: ["Direct method: each movement on the cash accounts, grouped by the other side of its journal entry."] };
  }
  if (type === "summary") {
    const m = await financialSummary(cur, o.from, o.to);
    const mv = (k: string) => m.moves[k] ?? { count: 0, amount: 0 };
    return { title: REPORTS.summary, subtitle: sub(period), columns: [{ label: "Item", width: 0.6 }, { label: "Count", width: 0.12 }, { label: `Amount (${cur})`, amount: true, width: 0.28 }],
      rows: [{ cells: ["From the books", null, null], kind: "section" }, { cells: ["Income (after refunds)", null, m.totalIncome] }, { cells: ["Expenses", null, m.totalExpenses] }, { cells: [m.net >= 0 ? "Net profit" : "Net loss", null, m.net], kind: "total" },
        { cells: ["Client payments received", mv("CLIENT_PAYMENT").count, mv("CLIENT_PAYMENT").amount] }, { cells: ["Refunds paid to clients", mv("REFUND_PAYOUT").count, mv("REFUND_PAYOUT").amount] },
        { cells: ["Commission entries (earned, reversed)", mv("COMMISSION_ACCRUAL").count, mv("COMMISSION_ACCRUAL").amount] }, { cells: ["Commissions paid", mv("COMMISSION_PAYMENT").count, mv("COMMISSION_PAYMENT").amount] }, { cells: ["Business expenses recorded", mv("EXPENSE").count, mv("EXPENSE").amount] }, { cells: ["Approved adjustments", mv("ADJUSTMENT").count, mv("ADJUSTMENT").amount] },
        { cells: ["Open balances today (from operations)", null, null], kind: "section" }, { cells: ["Still to be paid by clients on issued invoices", null, m.receivable] }, { cells: ["Refunds approved, not yet paid", null, m.refundsDue] },
        ...(cur === "RWF" ? [{ cells: ["Commissions earned or approved, not yet paid", null, m.commissionsDue] as Cell[] }] : [])],
      notes: ["Open balances are not yet in the books: income and expenses are recorded when money is actually received or paid (cash basis)."] };
  }
  if (type === "journal") {
    const es = await journal({ currency: cur, from: o.from, to: o.to, sourceType: o.sourceType });
    const rows: DocRow[] = [];
    for (const e of es) {
      rows.push({ cells: [date(e.entryDate), `${e.number}${e.reversedById ? " (reversed)" : ""}`, `${e.description}${e.sourceRef ? ` · ${e.sourceRef}` : ""} · ${e.process}${e.recordedBy ? ` · ${e.recordedBy.name}` : ""}${e.originalCurrency && e.exchangeRate ? ` · original ${amountText(Math.round(Number(e.originalAmount) * 100), e.originalCurrency)} at ${rateText(e.originalCurrency, e.exchangeRate)}` : ""}`, null, null], kind: "section" });
      for (const l of e.lines) rows.push({ cells: ["", l.account.code, `${l.account.name}${l.memo ? ` (${l.memo})` : ""}`, Number(l.debit) ? Math.round(Number(l.debit) * 100) : null, Number(l.credit) ? Math.round(Number(l.credit) * 100) : null] });
    }
    const dr = es.reduce((n, e) => n + e.lines.reduce((m, l) => m + Math.round(Number(l.debit) * 100), 0), 0);
    const cr = es.reduce((n, e) => n + e.lines.reduce((m, l) => m + Math.round(Number(l.credit) * 100), 0), 0);
    rows.push({ cells: ["", "", `Total (${es.length} entries)`, dr, cr], kind: "grand" });
    return { title: REPORTS.journal, subtitle: sub(period), columns: [{ label: "Date", width: 0.12 }, { label: "Entry / account", width: 0.14 }, { label: "Description", width: 0.42 }, { label: "Debit", amount: true, width: 0.16 }, { label: "Credit", amount: true, width: 0.16 }], rows, notes: [dr === cr ? "Total debits equal total credits." : "Debits and credits differ: investigate."] };
  }
  if (type === "ledger" && o.accountId) {
    const l = await ledger({ accountId: o.accountId, currency: cur, from: o.from, to: o.to, sourceType: o.sourceType });
    if (!l) return null;
    return { title: `${REPORTS.ledger}: ${l.account.code} ${l.account.name}`, subtitle: sub(period), columns: [{ label: "Date", width: 0.11 }, { label: "Entry", width: 0.13 }, { label: "Description", width: 0.34 }, { label: "Debit", amount: true, width: 0.14 }, { label: "Credit", amount: true, width: 0.14 }, { label: "Balance", amount: true, width: 0.14 }],
      rows: [{ cells: ["", "", "Opening balance", null, null, l.opening], kind: "total" }, ...l.rows.map((r) => ({ cells: [date(r.date), r.number, `${r.description}${r.ref ? ` · ${r.ref}` : ""}`, r.debit || null, r.credit || null, r.balance] })),
        { cells: ["", "", "Period totals and closing balance", l.debit, l.credit, l.closing], kind: "grand" }], notes: o.sourceType ? [`Showing ${SOURCE_LABEL[o.sourceType] ?? o.sourceType} lines only; balances include every line.`] : [] };
  }
  if (type === "rates") {
    const h = await rateHistory();
    return { title: REPORTS.rates, subtitle: `${COMPANY.legalName} · every rate ever set (rates are never edited) · RWF for 1 unit`, columns: [{ label: "Currency", width: 0.1 }, { label: "Rate", width: 0.2 }, { label: "Effective from", width: 0.2 }, { label: "Set by", width: 0.2 }, { label: "Recorded / note", width: 0.3 }],
      rows: h.map((r) => ({ cells: [r.currency, rateText(r.currency, r.rate), stamp(r.effectiveFrom), `${r.createdBy.name}${r.createdBy.employeeNumber ? ` ${r.createdBy.employeeNumber}` : ""}`, `${stamp(r.createdAt)}${r.note ? ` · ${r.note}` : ""}`] })),
      notes: ["A payment keeps the rate fixed when it was confirmed; a later rate never changes it."] };
  }
  if (type === "fx") {
    const list = await fxTransactions(o.from, o.to);
    const total = list.reduce((n, r) => n + (r.rwf ?? 0), 0);
    return { title: REPORTS.fx, subtitle: `${COMPANY.legalName} · ${period} · original amounts with their RWF value`, columns: [{ label: "Date", width: 0.1 }, { label: "Record", width: 0.3 }, { label: "Original", width: 0.17 }, { label: "Rate", width: 0.2 }, { label: "RWF", amount: true, width: 0.13 }, { label: "Entry", width: 0.1 }],
      rows: [...list.map((r) => ({ cells: [date(r.date), `${r.kind} ${r.ref}${r.who ? ` · ${r.who}` : ""}`, amountText(r.original, r.currency), r.rate ? rateText(r.currency, r.rate) : "rate not set", r.rwf, r.entry ?? "-"] as Cell[] })), { cells: ["", `Total (${list.length})`, "", "", total, ""], kind: "grand" }],
      notes: ["RWF values are the ones fixed for each record (never recalculated at today's rate)."] };
  }
  if (type === "audit") {
    const a = await auditTrail(o.from, o.to);
    const rows: DocRow[] = [{ cells: ["Journal entries", "", "", "", ""], kind: "section" },
      ...a.entries.map((e) => ({ cells: [date(e.entryDate), e.number, `${SOURCE_LABEL[e.sourceType] ?? e.sourceType}${e.sourceRef ? ` ${e.sourceRef}` : ""}: ${e.description}${e.reversesId ? " [reversal]" : ""}${e.reversedById ? " [reversed]" : ""}`, `${e.process}${e.recordedBy ? `: ${e.recordedBy.name} ${e.recordedBy.employeeNumber ?? ""}` : ""}`, `${e.currency} ${e.lines.reduce((n, l) => n + Number(l.debit), 0).toFixed(2)}`] })),
      { cells: ["Adjustments and reversals", "", "", "", ""], kind: "section" },
      ...a.adjustments.map((x) => ({ cells: [date(x.createdAt), x.reference, `${x.kind}: ${x.description}. Reason: ${x.reason}${x.relatedEntry ? ` (relates to ${x.relatedEntry.number})` : ""}`, `Proposed by ${x.initiatedBy.name}; ${x.status === "PENDING" ? "waiting for approval" : `${x.status.toLowerCase()} by ${x.decidedBy?.name} on ${date(x.decidedAt)}${x.decisionNote ? ` (${x.decisionNote})` : ""}`}`, x.journalEntry?.number ?? "-"] })),
      { cells: ["Reconciliations", "", "", "", ""], kind: "section" },
      ...a.recs.map((r) => ({ cells: [date(r.asOf), `${r.account.code}`, `${r.account.name}: statement ${r.statementBalance}, books ${r.systemBalance}, difference ${r.difference} ${r.currency}${r.note ? ` (${r.note})` : ""}`, `By ${r.createdBy.name}`, ""] })),
      { cells: ["Activity log (accounting and employee cards)", "", "", "", ""], kind: "section" },
      ...a.activity.map((x) => ({ cells: [date(x.createdAt), x.action.replace(/^\w+\./, ""), x.summary, x.actor?.name ?? "system", ""] }))];
    return { title: REPORTS.audit, subtitle: `${COMPANY.legalName} · ${period} · all currencies`, columns: [{ label: "Date", width: 0.1 }, { label: "Reference", width: 0.13 }, { label: "Record", width: 0.45 }, { label: "Responsible / approval", width: 0.2 }, { label: "Amount / entry", width: 0.12 }], rows, notes: ["Posted entries can't be edited or deleted; corrections appear as approved adjustments or reversals."] };
  }
  return null;
}
