import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { STAGE_LABEL, dateTime, label } from "@/lib/format";
import { VISA_STAGE_LABEL } from "@/lib/visa-flow";

type Changes = { stage?: [string | null, string | null]; status?: [string | null, string | null]; visaStage?: [string | null, string | null] };
const st = (v: string | null | undefined) => (v ? label(v) : "—");
const sg = (v: string | null | undefined) => (v ? STAGE_LABEL[v] ?? v : "—");
const vs = (v: string | null | undefined) => (v ? VISA_STAGE_LABEL[v as keyof typeof VISA_STAGE_LABEL] ?? v : "—");

/**
 * Every stage and status the application has had, oldest first, from the activity history (never rewritten).
 * The last line is the one current state; the earlier ones are history only.
 */
export async function StatusHistory({ applicationId, current }: { applicationId: string; current: { stage: string; status: string } }) {
  const rows = await db.select({ id: s.activities.id, at: s.activities.createdAt, summary: s.activities.summary, changes: s.activities.changes })
    .from(s.activities)
    .where(and(eq(s.activities.applicationId, applicationId), sql`JSON_CONTAINS_PATH(${s.activities.changes}, 'one', '$.status', '$.stage', '$.visaStage')`))
    .orderBy(asc(s.activities.createdAt), asc(s.activities.id));
  return (
    <section className="card p-6" data-testid="status-history">
      <h2 className="text-xl">Stage and status history</h2>
      <p className="mt-1 text-sm muted">Current: <strong data-testid="status-history-current">{label(current.status)}{current.status !== "COMPLETED" ? ` at ${sg(current.stage)}` : ""}</strong>. Earlier stages and statuses are kept below for reference; only the current one applies.</p>
      {rows.length ? (
        <ol className="mt-3 space-y-2 text-sm">
          {rows.map((r) => {
            const c = (r.changes ?? {}) as Changes;
            const parts = [
              c.status && c.status[0] !== c.status[1] ? `Status ${st(c.status[0])} → ${st(c.status[1])}` : null,
              c.stage && c.stage[0] !== c.stage[1] ? `Stage ${sg(c.stage[0])} → ${sg(c.stage[1])}` : null,
              c.visaStage && c.visaStage[0] !== c.visaStage[1] ? `Visa stage ${vs(c.visaStage[0])} → ${vs(c.visaStage[1])}` : null,
            ].filter(Boolean);
            if (!parts.length) return null;
            return (
              <li key={r.id} className="flex flex-wrap gap-x-3 border-b border-line pb-2" data-testid="status-history-row">
                <span className="w-40 shrink-0 muted">{dateTime(r.at)}</span>
                <span className="flex-1"><strong>{parts.join(" · ")}</strong><span className="block muted">{r.summary}</span></span>
              </li>
            );
          })}
        </ol>
      ) : <p className="mt-2 text-sm muted">No stage or status changes recorded yet.</p>}
    </section>
  );
}
