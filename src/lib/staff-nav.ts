import "server-only";
// The staff menu for each role, grouped by purpose, with counts of work waiting. Used by the staff layout
// (sidebar) and the dashboard ("Needs your attention"), so both always show the same numbers.
import { and, count, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { CurrentUser } from "@/lib/auth";
import { unreadTotal } from "@/lib/messaging";
import { nowMs } from "@/lib/finance";
import { STALE_AFTER_DAYS } from "@/lib/visa-match";
import { availableCount } from "@/lib/create-application";
import { unreadCount } from "@/lib/notices";
import { REFUND_STAFF_TODO } from "@/lib/refunds";
import { pendingCount } from "@/lib/commissions";
import type { NavItem } from "@/components/shell/side-nav";

const n = (q: Promise<{ n: number }[]>) => q.then((r) => r[0]?.n ?? 0);

/** Sidebar sections for each role, with counts of work waiting. */
export async function staffNav(user: CurrentUser): Promise<NavItem[]> {
  const profile: NavItem = { group: "Account", href: "/staff/profile", label: "Profile and password", icon: "user" };
  const unread = await unreadCount(user);
  const notes: NavItem = { group: "Communication", href: "/staff/notifications", label: "Notifications", icon: "bell", count: unread };
  const msgs: NavItem = { group: "Communication", href: "/staff/messages", label: "Messages", icon: "msg", count: await unreadTotal(user) };
  const pendingPay = () => n(db.select({ n: count() }).from(s.paymentSubmissions).where(and(eq(s.paymentSubmissions.status, "PENDING"), eq(s.paymentSubmissions.source, "CLIENT"))));
  const pendingApprovals = () => n(db.select({ n: count() }).from(s.paymentSubmissions).where(and(eq(s.paymentSubmissions.status, "PENDING"), eq(s.paymentSubmissions.source, "CONSULTANT"))));
  const myCorrections = (id: string) => n(db.select({ n: count() }).from(s.paymentSubmissions).where(and(eq(s.paymentSubmissions.status, "CORRECTION"), eq(s.paymentSubmissions.submittedById, id))));
  const remoteFinal = (consultantId?: string) => n(db.select({ n: count() }).from(s.applications).where(and(eq(s.applications.stage, "FINAL_COLLECTION"), eq(s.applications.status, "ACTIVE"), eq(s.applications.finalCollectionMode, "REMOTE"), ...(consultantId ? [eq(s.applications.consultantId, consultantId)] : []))));
  // Clients who chose to sign at the office and whose signed copy isn't uploaded yet.
  const officeWaiting = (consultantId?: string) => n(db.select({ n: count() }).from(s.applications).where(and(eq(s.applications.status, "ACTIVE"), eq(s.applications.contractSignMode, "OFFICE"), ...(consultantId ? [eq(s.applications.consultantId, consultantId)] : []),
    sql`not exists (select 1 from contracts c where c.application_id = ${s.applications.id} and c.kind = 'CONTRACT' and c.superseded_at is null)`)));
  const pendingAdjustments = () => n(db.select({ n: count() }).from(s.accountingAdjustments).where(eq(s.accountingAdjustments.status, "PENDING")));
  const pendingLoans = () => n(db.select({ n: count() }).from(s.loanRequests).where(eq(s.loanRequests.status, "PENDING_REVIEW")));
  if (user.role === "CONSULTANT") {
    const mine = and(eq(s.applications.consultantId, user.id), inArray(s.applications.status, ["ACTIVE", "ON_HOLD"]));
    const services = user.services ?? [];
    const [elig, check, enq, changes, avail, refundsToReview] = await Promise.all([
      n(db.select({ n: count() }).from(s.applications).where(and(mine, eq(s.applications.stage, "ELIGIBILITY_REVIEW")))),
      n(db.select({ n: count() }).from(s.checklistItems).innerJoin(s.applications, eq(s.applications.id, s.checklistItems.applicationId)).where(and(mine, eq(s.checklistItems.state, "UPLOADED")))),
      n(db.select({ n: count() }).from(s.enquiries).where(eq(s.enquiries.status, "NEW"))),
      n(db.select({ n: count() }).from(s.amendmentRequests).innerJoin(s.applications, eq(s.applications.id, s.amendmentRequests.applicationId)).where(and(eq(s.applications.consultantId, user.id), eq(s.amendmentRequests.source, "CLIENT"), eq(s.amendmentRequests.status, "REQUESTED")))),
      availableCount(services),
      n(db.select({ n: count() }).from(s.refundRequests).innerJoin(s.applications, eq(s.applications.id, s.refundRequests.applicationId)).where(and(eq(s.applications.consultantId, user.id), inArray(s.refundRequests.state, ["SUBMITTED", "PENDING_INITIAL_REVIEW"])))),
    ]);
    return [
      { href: "/staff", label: "Overview", icon: "grid" },
      { group: "Clients and applications", href: "/staff/applications", label: "My applications", icon: "file", count: changes },
      { group: "Clients and applications", href: "/staff/applications?stage=ELIGIBILITY_REVIEW", label: "Eligibility queue", icon: "checkcircle", count: elig },
      { group: "Clients and applications", href: "/staff/applications?check=1", label: "Documents to check", icon: "doc", count: check },
      { group: "Clients and applications", href: "/staff/available", label: "Available clients", icon: "users", count: avail },
      { group: "Clients and applications", href: "/staff/clients/new", label: "Register a client", icon: "plus" },
      { group: "Payments and commissions", href: "/staff/record-payment", label: "Record client payment", icon: "wallet", count: await myCorrections(user.id) },
      { group: "Clients and applications", href: "/staff/clients", label: "Client portal access", icon: "key" },
      { group: "Contracts and final collection", href: "/staff/final-collection", label: "Final collection uploads", icon: "upload", count: await remoteFinal(user.id) },
      { group: "Payments and commissions", href: "/staff/commissions", label: "My commissions", icon: "wallet" },
      { group: "Contracts and final collection", href: "/staff/contracts", label: "Manual contracts", icon: "doc", count: await officeWaiting(user.id) },
      { group: "Payments and commissions", href: "/staff/refunds", label: "Refund reviews", icon: "refund", count: refundsToReview },
      { group: "Communication", href: "/staff/enquiries", label: "Enquiries", icon: "msg", count: enq },
      msgs,
      notes,
      profile,
    ];
  }
  if (user.role === "FINANCE") {
    const [unpaid, refunds, verify, amendFin] = await Promise.all([
      n(db.select({ n: count() }).from(s.invoices).where(and(inArray(s.invoices.status, ["ISSUED", "PARTIALLY_PAID"]), lt(s.invoices.dueDate, new Date(nowMs()))))),
      n(db.select({ n: count() }).from(s.refundRequests).where(inArray(s.refundRequests.state, [...REFUND_STAFF_TODO, "FINANCE_REVIEW"]))),
      pendingPay(),
      n(db.select({ n: count() }).from(s.amendmentRequests).where(eq(s.amendmentRequests.state, "PENDING_FINANCE"))),
    ]);
    return [
      { href: "/staff", label: "Overview", icon: "grid" },
      { group: "Clients", href: "/staff/applications", label: "Applications", icon: "file" },
      { group: "Payments", href: "/staff/finance/verify", label: "Payments to verify", icon: "checkcircle", count: verify },
      { group: "Payments", href: "/staff/payment-approvals", label: "Pending payment approvals", icon: "checkcircle", count: await pendingApprovals() },
      { group: "Payments", href: "/staff/finance/loans", label: "Loan requests", icon: "key", count: await pendingLoans() },
      { group: "Invoices and balances", href: "/staff/finance", label: "Balances due", icon: "wallet", count: unpaid },
      { group: "Invoices and balances", href: "/staff/finance?show=all", label: "All invoices", icon: "receipt" },
      { group: "Fees and rules", href: "/staff/finance/fees", label: "Service fees", icon: "tag" },
    { group: "Refunds and amendments", href: "/staff/refunds", label: "Refunds", icon: "refund", count: refunds },
      { group: "Refunds and amendments", href: "/staff/amendments", label: "Amendments", icon: "amend", count: amendFin },
      { group: "Commissions and accounting", href: "/staff/finance/report", label: "Monthly reports", icon: "chart" },
      { group: "Clients", href: "/staff/finance/emails", label: "Client emails", icon: "mail" },
      { group: "Commissions and accounting", href: "/staff/commissions", label: "Commissions", icon: "wallet", count: await pendingCount() },
      { group: "Commissions and accounting", href: "/staff/accounting", label: "Accounting", icon: "chart", count: await pendingAdjustments() },
      { group: "Fees and rules", href: "/staff/settings?tab=refunds", label: "Refund rules", icon: "key" },
      msgs,
      notes,
      profile,
    ];
  }
  if (user.role === "CONTENT_MANAGER") {
    const stale = new Date(nowMs() - STALE_AFTER_DAYS * 86_400_000);
    const review = await n(db.select({ n: count() }).from(s.visaGuidance).where(and(eq(s.visaGuidance.status, "PUBLISHED"), or(eq(s.visaGuidance.reviewState, "NEEDS_REVIEW"), lt(s.visaGuidance.lastCheckedAt, stale)))));
    return [
      { href: "/staff/content", label: "Overview", icon: "grid" },
      { group: "Destinations and services", href: "/staff/content/countries", label: "Countries", icon: "globe" },
      { group: "Destinations and services", href: "/staff/content/jobs", label: "Job offers", icon: "briefcase" },
      { group: "Destinations and services", href: "/staff/content/universities", label: "Universities", icon: "cap" },
      { group: "Destinations and services", href: "/staff/content/programs", label: "Programs", icon: "doc" },
      { group: "Destinations and services", href: "/staff/content/visa-guidance", label: "Visa guidance", icon: "passport" },
      { group: "Destinations and services", href: "/staff/content/visa-review", label: "Review queue", icon: "checkcircle", count: review },
      { group: "Website", href: "/staff/ads", label: "Promotional ads", icon: "star" },
      { group: "Website", href: "/staff/content/news", label: "News", icon: "news" },
      { group: "Website", href: "/staff/content/testimonials", label: "Testimonials", icon: "quote" },
      { group: "Website", href: "/staff/content/whatsapp", label: "WhatsApp contacts", icon: "msg" },
      msgs,
      notes,
      profile,
    ];
  }
  // ADMIN
  const [unassigned, refunds, enq, requests, verify, amendAdmin] = await Promise.all([
    n(db.select({ n: count() }).from(s.applications).where(and(isNull(s.applications.consultantId), eq(s.applications.status, "ACTIVE")))),
    n(db.select({ n: count() }).from(s.refundRequests).where(inArray(s.refundRequests.state, [...REFUND_STAFF_TODO, "ADMIN_APPROVAL"]))),
    n(db.select({ n: count() }).from(s.enquiries).where(eq(s.enquiries.status, "NEW"))),
    n(db.select({ n: count() }).from(s.assignmentRequests).where(eq(s.assignmentRequests.status, "PENDING"))),
    pendingPay(),
    n(db.select({ n: count() }).from(s.amendmentRequests).where(eq(s.amendmentRequests.state, "PENDING_APPROVAL"))),
  ]);
  return [
    { href: "/staff", label: "Overview", icon: "grid" },
    { group: "Clients and applications", href: "/staff/applications", label: "Applications", icon: "file" },
    { group: "Clients and applications", href: "/staff/assignments", label: "Assignments", icon: "users", count: requests + unassigned },
    { group: "Clients and applications", href: "/staff/clients/new", label: "Register a client", icon: "plus" },
    { group: "Clients and applications", href: "/staff/clients/new?existing=1", label: "Register existing client", icon: "upload" },
    { group: "Clients and applications", href: "/staff/enquiries", label: "Enquiries", icon: "msg", count: enq },
    { group: "Payments and invoices", href: "/staff/finance/verify", label: "Payments to verify", icon: "checkcircle", count: verify },
    { group: "Payments and invoices", href: "/staff/payment-approvals", label: "Pending payment approvals", icon: "checkcircle", count: await pendingApprovals() },
    { group: "Payments and invoices", href: "/staff/record-payment", label: "Record client payment", icon: "wallet" },
    { group: "Payments and invoices", href: "/staff/finance/loans", label: "Loan requests", icon: "key", count: await pendingLoans() },
    { group: "Payments and invoices", href: "/staff/finance", label: "Invoices", icon: "receipt" },
    { group: "Payments and invoices", href: "/staff/finance/fees", label: "Service fees", icon: "tag" },
    { group: "Processing", href: "/staff/final-collection", label: "Final collection uploads", icon: "upload", count: await remoteFinal() },
    { group: "Processing", href: "/staff/contracts", label: "Manual contracts", icon: "doc", count: await officeWaiting() },
    { group: "Payments and invoices", href: "/staff/refunds", label: "Refunds", icon: "refund", count: refunds },
    { group: "Processing", href: "/staff/amendments", label: "Amendments", icon: "amend", count: amendAdmin },
    { group: "Finance and accounting", href: "/staff/finance/report", label: "Monthly reports", icon: "chart" },
    { group: "Email", href: "/staff/finance/emails", label: "Finance client emails", icon: "mail" },
    { group: "Email", href: "/staff/admin-email", label: "Official email", icon: "mail" },
    { group: "Finance and accounting", href: "/staff/commissions", label: "Commissions", icon: "wallet", count: await pendingCount() },
    { group: "Finance and accounting", href: "/staff/accounting", label: "Accounting", icon: "chart", count: await pendingAdjustments() },
    { group: "Staff", href: "/staff/cards", label: "Employee ID cards", icon: "user" },
    { group: "Clients and applications", href: "/staff/visa-services", label: "Visa services", icon: "passport" },
    { group: "Clients and applications", href: "/staff/clients", label: "Client portal access", icon: "key" },
    { group: "Website", href: "/staff/content", label: "Website content", icon: "layout" },
    { group: "Website", href: "/staff/ads", label: "Promotional ads", icon: "star" },
    { group: "Staff", href: "/staff/users", label: "Staff and roles", icon: "users" },
    { group: "Staff", href: "/staff/permissions", label: "Service permissions", icon: "key" },
    { group: "System", href: "/staff/settings", label: "Settings", icon: "layout" },
    { group: "System", href: "/staff/activity", label: "Audit log", icon: "shield" },
    { group: "System", href: "/staff/launch", label: "Launch checks", icon: "rocket" },
    msgs,
    notes,
    profile,
  ];
}

