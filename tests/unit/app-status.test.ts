import { describe, expect, it } from "vitest";
import { checkChange, consistent, describe as say, outcomeOf } from "@/lib/app-status";

const K = { role: "CONSULTANT" }, A = { role: "ADMIN" };
const active = (stage = "PROCESSING") => ({ stage, status: "ACTIVE" });
const err = (r: ReturnType<typeof checkChange>) => ("error" in r ? r.error : null);
const kind = (r: ReturnType<typeof checkChange>) => ("kind" in r ? r.kind : null);

describe("one current stage and status", () => {
  it("the Completed stage goes only with the Completed status", () => {
    expect(consistent("COMPLETED", "COMPLETED")).toBe(true);
    expect(consistent("PROCESSING", "WITHDRAWN")).toBe(true);
    for (const s of ["ACTIVE", "ON_HOLD", "WITHDRAWN", "NOT_ELIGIBLE", "UNSUCCESSFUL"]) expect(consistent("COMPLETED", s)).toBe(false);
    expect(consistent("FINAL_COLLECTION", "COMPLETED")).toBe(false);
  });
  it("can't be completed and stopped, or in progress and completed, at once", () => {
    expect(err(checkChange(active(), { stage: "COMPLETED", status: "WITHDRAWN" }, K))).toMatch(/Completed stage goes only with the Completed status/);
    expect(err(checkChange(active(), { stage: "COMPLETED", status: "ACTIVE" }, K))).toMatch(/Completed stage goes only with the Completed status/);
    const c = checkChange(active("FINAL_COLLECTION"), { stage: "FINAL_COLLECTION", status: "COMPLETED" }, K);
    expect(c).toMatchObject({ kind: "COMPLETE", stage: "COMPLETED", status: "COMPLETED" }); // completing moves the stage too
  });
  it("an active application moves, completes, or stops at its current stage", () => {
    expect(kind(checkChange(active(), { stage: "GETTING_OFFER", status: "ACTIVE" }, K))).toBe("MOVE");
    expect(checkChange(active(), { stage: "PROCESSING", status: "WITHDRAWN" }, K)).toMatchObject({ kind: "STOP", stage: "PROCESSING", status: "WITHDRAWN" });
    expect(err(checkChange(active(), { stage: "GETTING_OFFER", status: "WITHDRAWN" }, K))).toMatch(/current stage \(Processing\)/);
    expect(err(checkChange(active(), active(), K))).toBe("Nothing changed.");
  });
  it("a stopped application is resumed where it stopped, never completed directly", () => {
    const stopped = { stage: "PROCESSING", status: "WITHDRAWN" };
    expect(checkChange(stopped, { stage: "PROCESSING", status: "ACTIVE" }, K)).toMatchObject({ kind: "RESUME", stage: "PROCESSING", status: "ACTIVE" });
    expect(err(checkChange(stopped, { stage: "GETTING_OFFER", status: "ACTIVE" }, K))).toMatch(/Resume the application at Processing/);
    expect(err(checkChange(stopped, { stage: "PROCESSING", status: "COMPLETED" }, A))).toMatch(/Resume it first/);
    expect(err(checkChange(stopped, { stage: "PROCESSING", status: "NOT_ELIGIBLE" }, K))).toMatch(/Only an administrator/);
    expect(err(checkChange(stopped, { stage: "PROCESSING", status: "NOT_ELIGIBLE" }, A))).toMatch(/Give the reason/);
    expect(kind(checkChange(stopped, { stage: "PROCESSING", status: "NOT_ELIGIBLE" }, A, "Wrong reason chosen"))).toBe("CORRECT_STOP");
  });
  it("a completed application stays completed unless an administrator reopens or corrects it with a reason", () => {
    const done = { stage: "COMPLETED", status: "COMPLETED" };
    expect(err(checkChange(done, { stage: "FINAL_COLLECTION", status: "ACTIVE" }, K))).toMatch(/Only an administrator can reopen/);
    expect(err(checkChange(done, { stage: "FINAL_COLLECTION", status: "ACTIVE" }, A))).toMatch(/reason for reopening/);
    expect(checkChange(done, { stage: "FINAL_COLLECTION", status: "ACTIVE" }, A, "Visa was revoked, continuing")).toMatchObject({ kind: "REOPEN", stage: "FINAL_COLLECTION", status: "ACTIVE" });
    expect(kind(checkChange(done, { stage: "VISA_PROCESSING", status: "UNSUCCESSFUL" }, A, "Marked completed by mistake"))).toBe("CORRECT_COMPLETED");
    expect(err(checkChange(done, { stage: "COMPLETED", status: "WITHDRAWN" }, A, "anything here"))).toMatch(/Completed stage goes only/);
  });
  it("nothing changes while a refund is reviewed or after a refund was accepted", () => {
    expect(err(checkChange({ stage: "PROCESSING", status: "ON_HOLD" }, active("GETTING_OFFER"), A))).toMatch(/Temporarily Suspended/);
    expect(err(checkChange({ stage: "PROCESSING", status: "WITHDRAWN", closedReason: "REFUND_ACCEPTED" }, active(), A))).toMatch(/permanently closed/);
  });
  it("names the outcome and the change", () => {
    expect(["ACTIVE", "ON_HOLD", "COMPLETED", "WITHDRAWN"].map(outcomeOf)).toEqual(["IN_PROGRESS", "ON_HOLD", "COMPLETED", "STOPPED"]);
    expect(say({ kind: "RESUME", stage: "PROCESSING", status: "ACTIVE" })).toBe("resumed at Processing");
    expect(say({ kind: "STOP", stage: "PROCESSING", status: "NOT_ELIGIBLE" })).toBe("closed as not eligible");
  });
});
