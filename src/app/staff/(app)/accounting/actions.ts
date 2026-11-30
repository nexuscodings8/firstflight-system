"use server";
// Accounting operations (Finance and administrators only): expenses, adjustments with a second person's
// approval, reversals, reconciliations, accounts, and posting any verified event the books are missing.
// Posted entries are never edited or deleted (the database refuses it); corrections are new entries.
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { nextRef } from "@/lib/refs";
import { money } from "@/lib/format";
import { isErr, storeUpload } from "@/lib/upload";
import { cents, fromC } from "@/lib/commission-calc";
import { postAdjustment, postExpense, syncAll } from "@/lib/accounting/post";
import { totals, kigaliToday } from "@/lib/accounting/reports";
import { rateAt, rateMoment } from "@/lib/fx";
import { amountText, rateText, toRwf } from "@/lib/fx-calc";

export type AState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? "").trim().slice(0, max);
const amountC = (raw: string) => { const v = raw.replace(/[,\s]/g, ""); return /^\d+(\.\d{1,2})?$/.test(v) ? cents(v) : null; };
const dateOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= kigaliToday();
const refresh = () => revalidatePath("/staff/accounting", "layout");
const other = (role: string) => (role === "ADMIN" ? "FINANCE" : "ADMIN");

/** A business expense: recorded and posted to the books in one transaction. */
export async function recordExpense(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const spentOn = str(fd, "spentOn", 10), description = str(fd, "description", 300), currency = str(fd, "currency", 3);
  const c = amountC(str(fd, "amount", 30));
  if (!dateOk(spentOn)) return { error: "Enter the expense date (not in the future)." };
  if (description.length < 3) return { error: "Describe the expense." };
  if (c === null || c <= 0) return { error: "Enter the amount." };
  const spent = new Date(`${spentOn}T12:00:00+02:00`);
  const fx = /^[A-Z]{3}$/.test(currency) ? await rateAt(db, currency, rateMoment(spent)) : null;
  if (!fx) return { error: `There's no ${currency || "such"} exchange rate in effect for ${spentOn}. Choose RWF or set the rate under Accounting → Exchange rates.` };
  const rwf = toRwf(c, fx.rate);
  const [acc] = await db.select().from(s.ledgerAccounts).where(and(eq(s.ledgerAccounts.id, str(fd, "accountId", 64)), eq(s.ledgerAccounts.type, "EXPENSE"), eq(s.ledgerAccounts.active, true)));
  const [from] = await db.select().from(s.ledgerAccounts).where(and(eq(s.ledgerAccounts.id, str(fd, "paidFromId", 64)), eq(s.ledgerAccounts.cash, true)));
  if (!acc) return { error: "Choose the expense category." };
  if (!from) return { error: "Choose where it was paid from." };
  const receipt = await storeUpload(fd.get("receipt"), { required: false, label: "the receipt", imagesAndPdfOnly: true });
  if (isErr(receipt)) return { error: receipt.error };
  const res = await db.transaction(async (tx) => {
    const reference = await nextRef(tx, "EX");
    const [e] = await tx.insert(s.expenses).values({ reference, spentOn: spent, exchangeRate: fx.rate, rwfAmount: fromC(rwf), accountId: acc.id, paidFromId: from.id, description, supplier: str(fd, "supplier", 120) || null, amount: fromC(c), currency, paymentReference: str(fd, "paymentReference", 80) || null, receiptKey: receipt?.key ?? null, receiptName: receipt?.name ?? null, receiptMime: receipt?.mime ?? null, recordedById: user.id }).returning({ id: s.expenses.id });
    const je = await postExpense(tx, e.id);
    await logActivity(tx, { actorId: user.id, action: "accounting.expense", entityType: "expense", entityId: e.id, summary: `${user.name} recorded expense ${reference}: ${description}, ${money(fromC(c), currency)}${currency !== "RWF" ? ` = ${amountText(rwf, "RWF")} at ${rateText(currency, fx.rate)}` : ""} (${acc.code} ${acc.name}, paid from ${from.name}); journal ${je?.number}` });
    return { ok: `Expense ${reference} recorded and posted (${je?.number}).` };
  });
  refresh();
  return res;
}

type AdjLine = { accountId: string; debit: string; credit: string; memo?: string };
function readLines(fd: FormData): { error: string } | { lines: AdjLine[]; total: number } {
  const lines: AdjLine[] = [];
  let dr = 0, cr = 0;
  for (let i = 0; i < 6; i++) {
    const accountId = str(fd, `acc${i}`, 64), d = str(fd, `dr${i}`, 30), c = str(fd, `cr${i}`, 30);
    if (!accountId && !d && !c) continue;
    if (!accountId) return { error: `Line ${i + 1}: choose the account.` };
    const dc = d ? amountC(d) : 0, cc = c ? amountC(c) : 0;
    if (dc === null || cc === null) return { error: `Line ${i + 1}: enter amounts like 1500 or 1500.50.` };
    if ((dc > 0) === (cc > 0)) return { error: `Line ${i + 1}: enter either a debit or a credit.` };
    lines.push({ accountId, debit: fromC(dc), credit: fromC(cc), memo: str(fd, `memo${i}`, 120) || undefined });
    dr += dc; cr += cc;
  }
  if (lines.length < 2) return { error: "An adjustment needs at least two lines." };
  if (dr !== cr) return { error: `Debits (${fromC(dr)}) and credits (${fromC(cr)}) must be equal.` };
  return { lines, total: dr };
}

async function createAdjustment(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], user: { id: string; name: string; role: string }, a: { kind: string; entryDate: string; description: string; reason: string; currency: string; lines: AdjLine[]; relatedEntryId?: string | null }) {
  const reference = await nextRef(tx, "ADJ");
  const [row] = await tx.insert(s.accountingAdjustments).values({ reference, kind: a.kind, entryDate: new Date(`${a.entryDate}T12:00:00+02:00`), description: a.description, reason: a.reason, currency: a.currency, lines: a.lines, relatedEntryId: a.relatedEntryId ?? null, status: "PENDING", initiatedById: user.id }).returning({ id: s.accountingAdjustments.id });
  const total = a.lines.reduce((n, l) => n + cents(l.debit), 0);
  await logActivity(tx, { actorId: user.id, action: "accounting.adjustment_proposed", entityType: "adjustment", entityId: row.id, summary: `${user.name} proposed ${a.kind.toLowerCase()} ${reference} (${money(fromC(total), a.currency)}): ${a.description}. Reason: ${a.reason}` });
  await notify(tx, { role: other(user.role) as "ADMIN", title: "Accounting adjustment to approve", body: `${reference}: ${a.description} (${money(fromC(total), a.currency)}), proposed by ${user.name}.`, link: "/staff/accounting/adjustments" });
  return reference;
}

/** Proposes a balanced adjustment (correction, reconciliation difference…). Nothing is posted until approved. */
export async function proposeAdjustment(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const kind = str(fd, "kind", 20), entryDate = str(fd, "entryDate", 10), description = str(fd, "description", 300), reason = str(fd, "reason", 500), currency = str(fd, "currency", 3);
  if (!["CORRECTION", "RECONCILIATION", "OTHER"].includes(kind)) return { error: "Choose the type of adjustment." };
  if (!dateOk(entryDate)) return { error: "Enter the date of the adjustment (not in the future)." };
  if (description.length < 3 || reason.length < 5) return { error: "Describe the adjustment and give the reason." };
  if (currency !== "RWF") return { error: "The books are kept in RWF: enter the amounts in RWF." };
  const l = readLines(fd);
  if ("error" in l) return l;
  const accs = await db.select({ id: s.ledgerAccounts.id }).from(s.ledgerAccounts).where(inArray(s.ledgerAccounts.id, l.lines.map((x) => x.accountId)));
  if (accs.length !== new Set(l.lines.map((x) => x.accountId)).size) return { error: "Choose accounts from the list." };
  const relatedNumber = str(fd, "related", 30);
  const [rel] = relatedNumber ? await db.select({ id: s.journalEntries.id }).from(s.journalEntries).where(eq(s.journalEntries.number, relatedNumber)) : [null];
  if (relatedNumber && !rel) return { error: `There is no journal entry ${relatedNumber}.` };
  const ref = await db.transaction((tx) => createAdjustment(tx, user, { kind, entryDate, description, reason, currency, lines: l.lines, relatedEntryId: rel?.id }));
  refresh();
  return { ok: `Adjustment ${ref} proposed. ${user.role === "ADMIN" ? "Finance" : "An administrator"} must approve it before it's posted.` };
}

/** Proposes the exact reversal of a posted entry (all its lines, sides swapped). Posted only once approved. */
export async function proposeReversal(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Give the reason for reversing this entry." };
  const res = await db.transaction(async (tx): Promise<AState> => {
    const e = await tx.query.journalEntries.findFirst({ where: eq(s.journalEntries.id, str(fd, "entryId", 64)), with: { lines: true } });
    if (!e) return { error: "Entry not found." };
    if (e.reversedById) return { error: `${e.number} is already reversed.` };
    if (e.reversesId) return { error: `${e.number} is itself a reversal. Propose a correction instead.` };
    const [pending] = await tx.select({ reference: s.accountingAdjustments.reference }).from(s.accountingAdjustments).where(and(eq(s.accountingAdjustments.relatedEntryId, e.id), eq(s.accountingAdjustments.kind, "REVERSAL"), eq(s.accountingAdjustments.status, "PENDING")));
    if (pending) return { error: `Reversal ${pending.reference} is already waiting for approval.` };
    const ref = await createAdjustment(tx, user, { kind: "REVERSAL", entryDate: kigaliToday(), description: `Reversal of ${e.number}: ${e.description}`.slice(0, 300), reason, currency: e.currency, relatedEntryId: e.id,
      lines: e.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: `Reverses ${e.number}` })) });
    return { ok: `Reversal ${ref} proposed for ${e.number}. It's posted once approved by someone else.` };
  });
  refresh();
  return res;
}

/** Approve (posts the entry) or reject an adjustment. The person who proposed it can't decide it. */
export async function decideAdjustment(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const approve = str(fd, "decision", 10) === "approve", note = str(fd, "note", 500);
  if (!approve && note.length < 5) return { error: "Give the reason for rejecting." };
  const res = await db.transaction(async (tx): Promise<AState> => {
    const [a] = await tx.select().from(s.accountingAdjustments).where(eq(s.accountingAdjustments.id, str(fd, "id", 64))).for("update");
    if (!a || a.status !== "PENDING") return { error: "This adjustment was already decided. Refresh the page." };
    if (a.initiatedById === user.id) return { error: "You proposed this adjustment, so someone else must approve or reject it." };
    if (approve && a.kind === "REVERSAL" && a.relatedEntryId) {
      const [orig] = await tx.select({ reversedById: s.journalEntries.reversedById, number: s.journalEntries.number }).from(s.journalEntries).where(eq(s.journalEntries.id, a.relatedEntryId));
      if (orig?.reversedById) return { error: `${orig.number} was already reversed.` };
    }
    await tx.update(s.accountingAdjustments).set({ status: approve ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date(), decisionNote: note || null }).where(eq(s.accountingAdjustments.id, a.id));
    const je = approve ? await postAdjustment(tx, a.id) : null;
    await logActivity(tx, { actorId: user.id, action: approve ? "accounting.adjustment_approved" : "accounting.adjustment_rejected", entityType: "adjustment", entityId: a.id, summary: `${user.name} ${approve ? `approved ${a.reference}; posted as ${je?.number}` : `rejected ${a.reference}: ${note}`}`, changes: { status: ["PENDING", approve ? "APPROVED" : "REJECTED"] } });
    await notify(tx, { userId: a.initiatedById, title: approve ? "Adjustment approved and posted" : "Adjustment rejected", body: `${a.reference}${approve ? `: journal ${je?.number}` : `: ${note}`}`, link: "/staff/accounting/adjustments" });
    return { ok: approve ? `${a.reference} approved and posted as ${je?.number}.` : `${a.reference} rejected.` };
  });
  refresh();
  return res;
}

/** Records a bank, mobile money or cash count against the books; a difference can become a proposed adjustment. */
export async function recordReconciliation(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const asOf = str(fd, "asOf", 10), currency = str(fd, "currency", 3), note = str(fd, "note", 500);
  const raw = str(fd, "statementBalance", 30).replace(/[,\s]/g, "");
  if (!dateOk(asOf)) return { error: "Enter the statement date (not in the future)." };
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) return { error: "Enter the balance on the statement." };
  if (currency !== "RWF") return { error: "The books are kept in RWF: enter the amounts in RWF." };
  const [acc] = await db.select().from(s.ledgerAccounts).where(and(eq(s.ledgerAccounts.id, str(fd, "accountId", 64)), eq(s.ledgerAccounts.cash, true)));
  if (!acc) return { error: "Choose the cash, bank or mobile money account." };
  const t = (await totals({ currency, to: asOf })).get(acc.id) ?? { debit: 0, credit: 0 };
  const system = t.debit - t.credit, statement = cents(raw), diff = statement - system;
  const counter = str(fd, "counterAccountId", 64);
  const res = await db.transaction(async (tx) => {
    let adjRef: string | null = null, adjId: string | null = null;
    if (diff !== 0 && fd.get("propose") === "on") {
      const [ca] = await tx.select().from(s.ledgerAccounts).where(eq(s.ledgerAccounts.id, counter));
      if (!ca) return { error: "Choose the account the difference goes to." };
      const amt = fromC(Math.abs(diff));
      adjRef = await createAdjustment(tx, user, { kind: "RECONCILIATION", entryDate: asOf, currency, description: `Reconciliation difference on ${acc.code} ${acc.name} at ${asOf}`, reason: note || "Difference between the statement and the books",
        lines: diff > 0 ? [{ accountId: acc.id, debit: amt, credit: "0.00" }, { accountId: ca.id, debit: "0.00", credit: amt }] : [{ accountId: ca.id, debit: amt, credit: "0.00" }, { accountId: acc.id, debit: "0.00", credit: amt }] });
      [{ id: adjId }] = await tx.select({ id: s.accountingAdjustments.id }).from(s.accountingAdjustments).where(eq(s.accountingAdjustments.reference, adjRef));
    }
    const [r] = await tx.insert(s.reconciliations).values({ accountId: acc.id, currency, asOf: new Date(`${asOf}T12:00:00+02:00`), statementBalance: fromC(statement), systemBalance: fromC(system), difference: fromC(diff), note: note || null, adjustmentId: adjId, createdById: user.id }).returning({ id: s.reconciliations.id });
    await logActivity(tx, { actorId: user.id, action: "accounting.reconciliation", entityType: "reconciliation", entityId: r.id, summary: `${user.name} reconciled ${acc.code} ${acc.name} at ${asOf}: statement ${money(fromC(statement), currency)}, books ${money(fromC(system), currency)}, difference ${money(fromC(diff), currency)}${adjRef ? `; adjustment ${adjRef} proposed` : ""}` });
    return { ok: diff === 0 ? "Reconciled: the statement agrees with the books." : `Difference of ${money(fromC(diff), currency)} recorded${adjRef ? `; adjustment ${adjRef} proposed for approval` : ""}.` };
  });
  refresh();
  return res;
}

/** Posts any verified payment, payout or expense that has no journal entry yet (normally none). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function postMissingEntries(_?: AState, __?: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const n = await db.transaction(async (tx) => {
    const k = await syncAll(tx);
    if (k) await logActivity(tx, { actorId: user.id, action: "accounting.sync", entityType: "journal", entityId: "sync", summary: `${user.name} posted ${k} missing journal entr${k === 1 ? "y" : "ies"} for verified transactions` });
    return k;
  });
  refresh();
  return { ok: n ? `${n} entr${n === 1 ? "y" : "ies"} posted.` : "Nothing to post: the books are up to date." };
}

/** Adds an account to the chart of accounts. */
export async function addAccount(_: AState, fd: FormData): Promise<AState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const code = str(fd, "code", 6), name = str(fd, "name", 120), type = str(fd, "type", 10);
  if (!/^\d{4}$/.test(code)) return { error: "Use a 4-digit account code." };
  if (name.length < 3) return { error: "Enter the account name." };
  if (!["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].includes(type)) return { error: "Choose the account type." };
  const [dupe] = await db.select({ id: s.ledgerAccounts.id }).from(s.ledgerAccounts).where(eq(s.ledgerAccounts.code, code));
  if (dupe) return { error: `Account code ${code} is already used.` };
  await db.transaction(async (tx) => {
    const [a] = await tx.insert(s.ledgerAccounts).values({ code, name, type: type as "ASSET", cash: fd.get("cash") === "on" && type === "ASSET" }).returning({ id: s.ledgerAccounts.id });
    await logActivity(tx, { actorId: user.id, action: "accounting.account_added", entityType: "account", entityId: a.id, summary: `${user.name} added account ${code} ${name} (${type.toLowerCase()})` });
  });
  refresh();
  return { ok: `Account ${code} ${name} added.` };
}
