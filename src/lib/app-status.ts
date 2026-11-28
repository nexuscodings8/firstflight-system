// What an application's status means for work on it. ON_HOLD: a refund request is pending its initial review,
// so processing is suspended (every action checks this on the server, not only the screens).
export const HOLD_TEXT = "Refund Request Pending Review – Application Processing Temporarily Suspended.";
export const OPEN_STATUSES = ["ACTIVE", "ON_HOLD"] as const; // still in progress (one per client; listed with active cases)

export function closedWhy(status: string): string {
  return status === "ON_HOLD" ? `${HOLD_TEXT} Nothing can change on this application until Finance or an administrator decides.` : "This application is closed.";
}
