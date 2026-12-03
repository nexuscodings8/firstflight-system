import "server-only";
// Email and support settings managed by administrators (Settings → Email & support): the logo in emails, the links
// emails point to, the staff and client welcome email wording, and the official support contacts shown to clients.
// Nothing here is a secret: the email server's password stays in the server environment (.env), never in the database.
import { asc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { COMPANY } from "./company";
import { getOfficeSafe } from "./settings";

export type EmailSettings = {
  logoUrl: string; // empty = the site's own logo
  clientContinueUrl: string; clientLoginUrl: string; staffLoginUrl: string;
  staffInviteDays: number;
  staffWelcomeSubject: string; staffWelcomeBody: string;
  clientWelcomeSubject: string; clientWelcomeBody: string;
};
export type SupportSettings = { email: string; phone: string; whatsapp: string; hours: string };

export const STAFF_PLACEHOLDERS = ["name", "email", "employee_number", "role", "activation_link", "expiry_days", "staff_login_url"] as const;
export const CLIENT_PLACEHOLDERS = ["name", "email", "continue_url", "client_login_url"] as const;

export const DEFAULT_EMAIL: EmailSettings = {
  logoUrl: "",
  clientContinueUrl: "/portal/new",
  clientLoginUrl: "/login",
  staffLoginUrl: "/staff/login",
  staffInviteDays: 3,
  staffWelcomeSubject: "Welcome to FIRST FLIGHT LTD: your staff account",
  staffWelcomeBody: `Dear {{name}},

Welcome to the FIRST FLIGHT LTD team. Your staff account has been created.

Name: {{name}}
Employee number: {{employee_number}}
Role: {{role}}
Sign-in email: {{email}}

To start, open this secure link and create your own password (it works once and expires in {{expiry_days}} days):
{{activation_link}}

After that, sign in on the Staff portal with your email and your new password:
{{staff_login_url}}

For your security we never send passwords by email. If the link has expired, ask your administrator to send a new invitation, or use "Forgot your password?" on the Staff portal.

FIRST FLIGHT LTD`,
  clientWelcomeSubject: "Welcome to FIRST FLIGHT LTD – Continue Your Application",
  clientWelcomeBody: `Dear {{name}},

Welcome to FIRST FLIGHT LTD!

Thank you for creating your account and choosing our services. We are pleased to have you with us.

Your account has been successfully created. You can now continue your application and follow its progress through your personal Client Portal.

Continue your application: {{continue_url}}

Access your Client Portal: {{client_login_url}}

If you need assistance, have questions, or experience any difficulties, please contact our support team using the official contact information provided below.

Please note that this is an automatically generated email. For direct assistance, kindly contact our team through the official support channels.

Thank you for choosing FIRST FLIGHT LTD.

Best regards,

FIRST FLIGHT LTD Team.`,
};
const DEFAULT_SUPPORT: SupportSettings = { email: COMPANY.email, phone: "", whatsapp: "", hours: "" };

async function read<T extends object>(key: string, fallback: T): Promise<T> {
  try {
    const row = await db.query.settings.findFirst({ where: eq(s.settings.key, key) });
    return row ? { ...fallback, ...(row.value as object) } as T : fallback;
  } catch { return fallback; } // an email or a page must not fail because settings can't be read
}
export const getEmailSettings = () => read<EmailSettings>("email", DEFAULT_EMAIL);
export const getSupportSettings = () => read<SupportSettings>("support", DEFAULT_SUPPORT);

/** Fills {{placeholders}}; unknown ones are left visible so a typo in a template is noticed. */
export const render = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** A setting URL as a full address: paths are on this site; full https:// addresses are kept. */
export const absolute = (site: string, u: string) => (/^https?:\/\//i.test(u) ? u : `${site}${u.startsWith("/") ? "" : "/"}${u}`);

export type SupportInfo = {
  phones: string[]; email: string; whatsapp: { label: string; number: string }[];
  address: string; mapsUrl: string; hours: string; addressConfirmed: boolean;
};
/** The official support contacts: Settings → Email & support, then the office details and the WhatsApp contacts. */
export async function getSupport(): Promise<SupportInfo> {
  const [sup, office, wa] = await Promise.all([
    getSupportSettings(), getOfficeSafe(),
    db.select({ name: s.whatsappContacts.name, department: s.whatsappContacts.department, number: s.whatsappContacts.number })
      .from(s.whatsappContacts).where(eq(s.whatsappContacts.active, true)).orderBy(asc(s.whatsappContacts.sortOrder)).catch(() => []),
  ]);
  const phones = [...new Set([sup.phone, office.phone, ...COMPANY.phones].map((p) => p.trim()).filter(Boolean))];
  const whatsapp = sup.whatsapp.trim()
    ? [{ label: "Support", number: sup.whatsapp.replace(/\D/g, "") }]
    : wa.map((w) => ({ label: `${w.name}${w.department ? ` (${w.department})` : ""}`, number: w.number.replace(/\D/g, "") }));
  // The office address and hours are placeholders until an administrator confirms them in Settings → Office: not shown till then.
  return { phones, email: sup.email.trim() || COMPANY.email, whatsapp, address: office.confirmed ? office.address : "", mapsUrl: office.confirmed ? office.mapsUrl : "", hours: sup.hours.trim() || (office.confirmed ? office.hours : ""), addressConfirmed: office.confirmed };
}

/** Plain-text contact lines for the bottom of emails. */
export function supportLines(x: SupportInfo) {
  return [
    `Phone: ${x.phones.join(" / ")}`,
    `Email: ${x.email}`,
    x.whatsapp.length ? `WhatsApp: ${x.whatsapp.map((w) => `+${w.number}`).join(" / ")}` : "",
    x.address ? `Office: ${x.address}` : "",
    x.hours ? `Hours: ${x.hours}` : "",
  ].filter(Boolean);
}
