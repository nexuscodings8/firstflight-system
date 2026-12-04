import { STAGES, STAGE_LABEL, label } from "./format";

// What an application's status means for work on it. ON_HOLD: a refund request is pending its initial review,
// so processing is suspended (every action checks this on the server, not only the screens).
export const HOLD_TEXT = "Refund Request Pending Review – Application Processing Temporarily Suspended.";
export const OPEN_STATUSES = ["ACTIVE", "ON_HOLD"] as const; // still in progress (one per client; listed with active cases)

export function closedWhy(status: string): string {
  return status === "ON_HOLD" ? `${HOLD_TEXT} Nothing can change on this application until Finance or an administrator decides.` : "This application is closed.";
}

// One authoritative current status and one current stage per application, and which changes are allowed.
// Pure functions: the server actions call them, the database enforces the same pairing (see 0003 migration),
// and the unit tests check them. History is never rewritten: every change is a new activity record.

export const STOPPED = ["NOT_ELIGIBLE", "UNSUCCESSFUL", "WITHDRAWN"] as const;
export type AppStatus = "ACTIVE" | "ON_HOLD" | "COMPLETED" | (typeof STOPPED)[number];
export const isStopped = (s: string) => (STOPPED as readonly string[]).includes(s);

/** The one thing to say about where an application stands. */
export type Outcome = "IN_PROGRESS" | "ON_HOLD" | "COMPLETED" | "STOPPED";
export const outcomeOf = (status: string): Outcome => status === "COMPLETED" ? "COMPLETED" : status === "ON_HOLD" ? "ON_HOLD" : isStopped(status) ? "STOPPED" : "IN_PROGRESS";

/** The pairing the database also enforces: the Completed stage if and only if the Completed status. */
export const consistent = (stage: string, status: string) => (stage === "COMPLETED") === (status === "COMPLETED");

type Cur = { stage: string; status: string; closedReason?: string | null; visaFlow?: boolean };
type Next = { stage: string; status: string };
export type Change = { kind: "MOVE" | "COMPLETE" | "STOP" | "RESUME" | "REOPEN" | "CORRECT_STOP" | "CORRECT_COMPLETED"; stage: string; status: string };

const stageName = (s: string) => STAGE_LABEL[s] ?? s;

/**
 * Checks one requested change against the application's current state. Returns the change to save
 * (with the stage the status requires) or the message to show. Rules:
 *  - Completed is final: only an administrator may reopen or correct it, with a reason.
 *  - Stopped (not eligible, unsuccessful, withdrawn) is resumed, at the stage where it stopped, or (administrator)
 *    corrected to another closing reason; it can't be completed or moved to another stage while stopped.
 *  - An active application moves between stages, is completed (stage Completed), or is stopped at its current stage.
 *  - The Completed stage goes only with the Completed status, never with an active or stopped one.
 */
export function checkChange(cur: Cur, next: Next, who: { role: string }, reason = ""): Change | { error: string } {
  if (!(STAGES as readonly string[]).includes(next.stage) || !["ACTIVE", "COMPLETED", ...STOPPED].includes(next.status)) return { error: "Choose a stage and a status." };
  if (cur.status === "ON_HOLD") return { error: closedWhy("ON_HOLD") };
  if (cur.closedReason === "REFUND_ACCEPTED") return { error: "A refund was accepted on this application, so the rest of its process is permanently closed." };
  const admin = who.role === "ADMIN";
  const stage = next.status === "COMPLETED" ? "COMPLETED" : next.stage;
  if (stage === "COMPLETED" && next.status !== "COMPLETED") return { error: `The Completed stage goes only with the Completed status. To close the application as ${label(next.status).toLowerCase()}, keep it at the stage where it stopped.` };
  if (stage === cur.stage && next.status === cur.status) return { error: "Nothing changed." };
  const needReason = (what: string) => reason.trim().length < 5 ? { error: `Give the reason for ${what} (at least a few words).` } : null;

  if (cur.status === "COMPLETED") {
    if (!admin) return { error: "This application is completed. Only an administrator can reopen or correct it, with a reason." };
    const r = needReason(next.status === "ACTIVE" ? "reopening it" : "the correction"); if (r) return r;
    return next.status === "ACTIVE" ? { kind: "REOPEN", stage, status: "ACTIVE" } : { kind: "CORRECT_COMPLETED", stage, status: next.status };
  }
  if (isStopped(cur.status)) {
    if (next.status === "COMPLETED") return { error: `This application is stopped (${label(cur.status).toLowerCase()}). Resume it first; it can't go straight to Completed.` };
    if (next.status === "ACTIVE") {
      if (stage !== cur.stage) return { error: `Resume the application at ${stageName(cur.stage)}, where it stopped. You can move it on after resuming.` };
      return { kind: "RESUME", stage, status: "ACTIVE" };
    }
    if (stage !== cur.stage) return { error: `A stopped application stays at ${stageName(cur.stage)}, where it stopped.` };
    if (!admin) return { error: `This application is already closed as ${label(cur.status).toLowerCase()}. Only an administrator can change the reason.` };
    const r = needReason("changing the closing reason"); if (r) return r;
    return { kind: "CORRECT_STOP", stage, status: next.status };
  }
  // Active
  if (next.status === "COMPLETED") return { kind: "COMPLETE", stage: "COMPLETED", status: "COMPLETED" };
  if (isStopped(next.status)) {
    if (stage !== cur.stage) return { error: `Close the application at its current stage (${stageName(cur.stage)}). Don't change the stage at the same time.` };
    return { kind: "STOP", stage, status: next.status };
  }
  return { kind: "MOVE", stage, status: "ACTIVE" };
}

export const CHANGE_VERB: Record<Change["kind"], string> = {
  MOVE: "moved to", COMPLETE: "marked completed", STOP: "closed as", RESUME: "resumed at", REOPEN: "reopened at", CORRECT_STOP: "closing reason corrected to", CORRECT_COMPLETED: "completion corrected to",
};
/** "moved to Processing", "closed as withdrawn", "resumed at Processing"… */
export function describe(c: Change) {
  if (c.kind === "COMPLETE") return "marked completed";
  if (c.kind === "STOP" || c.kind === "CORRECT_STOP" || c.kind === "CORRECT_COMPLETED") return `${CHANGE_VERB[c.kind]} ${label(c.status).toLowerCase()}`;
  return `${CHANGE_VERB[c.kind]} ${stageName(c.stage)}`;
}
