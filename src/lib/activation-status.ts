// Client portal activation status for clients registered by staff (pure, unit-tested).

export type TokenInfo = { createdAt: Date; expiresAt: Date; usedAt: Date | null; supersededAt: Date | null; emailStatus: string | null; emailError: string | null; emailedAt: Date | null } | null;
export type PortalStatus = "ACTIVATED" | "REGISTERED" | "EMAIL_FAILED" | "AWAITING" | "EXPIRED";

export const PORTAL_STATUS_LABEL: Record<PortalStatus, string> = {
  ACTIVATED: "Account activated",
  REGISTERED: "Existing client registered (no activation email yet)",
  EMAIL_FAILED: "Activation email failed",
  AWAITING: "Activation email sent · awaiting password creation",
  EXPIRED: "Activation link expired",
};
export const PORTAL_STATUS_TONE: Record<PortalStatus, string> = {
  ACTIVATED: "bg-emerald-50 text-emerald-800", REGISTERED: "bg-slate-100 text-slate-700", EMAIL_FAILED: "bg-red-50 text-red-700", AWAITING: "bg-blue-50 text-brand", EXPIRED: "bg-amber-50 text-amber-800",
};

/** Where a client's portal access stands, from their account and their latest activation link. */
export function portalStatus(activatedAt: Date | null, latest: TokenInfo, now = new Date()): PortalStatus {
  if (activatedAt) return "ACTIVATED";
  if (!latest) return "REGISTERED";
  if (latest.emailStatus === "FAILED" || latest.emailStatus === "SKIPPED") return "EMAIL_FAILED";
  if (!latest.usedAt && +latest.expiresAt <= +now) return "EXPIRED";
  if (latest.supersededAt || latest.usedAt) return "EXPIRED"; // the link was replaced without a newer one: needs a new link
  return "AWAITING";
}

/** Can staff send (or resend) an activation email now? Never to an account that's already active. */
export const canResend = (s: PortalStatus) => s !== "ACTIVATED";
