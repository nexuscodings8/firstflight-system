import { STAGES, STAGE_LABEL, label } from "@/lib/format";
import { isStopped, outcomeOf } from "@/lib/app-status";
import { VISA_STAGES, VISA_STAGE_LABEL } from "@/lib/visa-flow";

/** FIRST FLIGHT's little plane, from the brand demo. */
export function PlaneArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="-35 -45 255 95" aria-hidden="true" className={className}>
      <path d="M-2 -2 L-28 -40 L-4 -40 L34 -6Z" fill="#f7bf29" />
      <path d="M0 0 Q0 -14 18 -14 L170 -14 Q200 -12 214 2 Q200 14 170 14 L18 14 Q0 14 0 0Z" fill="#04429f" />
      <path d="M2 1 L212 1 Q210 5 207 6 L4 6 Q2 4 2 1Z" fill="#f7bf29" />
      <path d="M92 4 L60 44 L86 44 L140 4Z" fill="#2f72d8" />
      <ellipse cx="98" cy="20" rx="17" ry="6.5" fill="#f7bf29" />
      <g fill="#f7bf29">{[40, 54, 68, 82, 96, 110, 124, 138, 152].map((x) => <circle key={x} cx={x} cy="-4" r="3" />)}<path d="M184 -9 Q199 -7 207 -1 L186 -1Z" /></g>
      <path d="M16 -3 L-6 -18 L8 -18 L38 -3Z" fill="#d9a514" />
    </svg>
  );
}

export type StepState = "Completed" | "In progress" | "On hold" | "Stopped" | "Upcoming" | "Not reached";
type Step = { key: string; label: string; state: StepState; note?: string };

const MARK: Record<StepState, string> = {
  Completed: "border-brand bg-brand text-white",
  "In progress": "border-brand bg-gold text-brand ring-4 ring-gold/30",
  "On hold": "border-amber-500 bg-amber-50 text-amber-700 ring-4 ring-amber-200/60",
  Stopped: "border-red-600 bg-red-50 text-red-700 ring-4 ring-red-200/60",
  Upcoming: "border-line bg-white text-transparent",
  "Not reached": "border-dashed border-slate-300 bg-white text-transparent",
};
const TEXT: Record<StepState, string> = {
  Completed: "text-ink", "In progress": "text-brand font-semibold", "On hold": "font-semibold text-amber-800", Stopped: "font-semibold text-red-700", Upcoming: "muted", "Not reached": "muted",
};

function Glyph({ state }: { state: StepState }) {
  const p = { viewBox: "0 0 24 24", className: "size-3.5", "aria-hidden": true } as const;
  if (state === "Completed") return <svg {...p} fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
  if (state === "In progress") return <svg {...p} fill="currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" transform="rotate(90 12 12)" /></svg>;
  if (state === "Stopped") return <svg {...p} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round"><path d="M7 7l10 10M17 7L7 17" /></svg>;
  if (state === "On hold") return <svg {...p} fill="currentColor"><rect x="7" y="6" width="3.5" height="12" rx="1" /><rect x="13.5" y="6" width="3.5" height="12" rx="1" /></svg>;
  return null;
}

const BADGE: Record<string, string> = { IN_PROGRESS: "bg-blue-50 text-brand", ON_HOLD: "bg-amber-50 text-amber-800", COMPLETED: "bg-emerald-50 text-emerald-800", STOPPED: "bg-red-50 text-red-700" };
const OUTCOME_TEXT = (status: string) => ({ IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", STOPPED: `Stopped · ${label(status)}` })[outcomeOf(status)];

/**
 * The application route. One marker per stage, joined by a line that runs through the markers' centres.
 * Wide panels (container ≥ 56rem): one row, every stage in an equal column, labels left-aligned under their
 * marker so the first marker sits on the panel's left edge and nothing overflows. Narrower panels: a vertical list.
 * The layout follows the panel's own width (container query), not the screen's, so the side menu is accounted for.
 */
function RouteTrack({ steps, label: aria, status, testId }: { steps: Step[]; label: string; status: string; testId?: string }) {
  const lit = (i: number) => steps[i].state === "Completed" || steps[i].state === "In progress" || steps[i].state === "On hold" || steps[i].state === "Stopped";
  return (
    <div className="@container">
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm"><span className="muted">Status</span><span className={`badge ${BADGE[outcomeOf(status)]}`} data-testid="track-status">{OUTCOME_TEXT(status)}</span></p>
      <ol aria-label={aria} data-testid={testId} className="grid @4xl:[grid-template-columns:repeat(var(--steps),minmax(0,1fr))]" style={{ "--steps": steps.length } as React.CSSProperties}>
        {steps.map((st, i) => {
          const last = i === steps.length - 1;
          const nextLit = !last && lit(i + 1);
          return (
            <li key={st.key} data-stage={st.key} data-state={st.state} aria-current={st.state === "In progress" || st.state === "On hold" || st.state === "Stopped" ? "step" : undefined}
              className={`relative min-w-0 pl-10 text-sm leading-snug ${last ? "" : "pb-5"} @4xl:pb-0 @4xl:pl-0 @4xl:pr-3 @4xl:pt-9`}>
              {!last && <span aria-hidden="true" className={`absolute left-[10.5px] top-6 bottom-0 w-[3px] @4xl:left-6 @4xl:right-0 @4xl:top-[10.5px] @4xl:bottom-auto @4xl:h-[3px] @4xl:w-auto ${nextLit ? "bg-brand" : "bg-line"}`} />}
              <span aria-hidden="true" className={`absolute left-0 top-0 z-[1] grid size-6 place-items-center rounded-full border-[3px] ${MARK[st.state]}`}><Glyph state={st.state} /></span>
              <span className="block break-words font-semibold [hyphens:auto]">{st.label}</span>
              <span className={`block text-[13px] ${TEXT[st.state]}`}>{st.note ?? st.state}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** States along a route: before the current step done, the current one in progress / on hold / stopped, the rest upcoming. */
function states(n: number, cur: number, status: string): StepState[] {
  const stopped = isStopped(status), held = status === "ON_HOLD";
  return Array.from({ length: n }, (_, i) => i < cur ? "Completed" : i === cur ? (stopped ? "Stopped" : held ? "On hold" : "In progress") : stopped ? "Not reached" : "Upcoming");
}

/** The general application route (one current stage, from the application's one status). */
export function StageTracker({ stage, status }: { stage: string; status: string }) {
  const cur = status === "COMPLETED" ? STAGES.length : Math.max(0, STAGES.indexOf(stage as (typeof STAGES)[number]));
  const ss = states(STAGES.length, cur, status);
  return <RouteTrack status={status} label="Application progress" steps={STAGES.map((k, i) => ({ key: k, label: STAGE_LABEL[k], state: ss[i], note: ss[i] === "Stopped" ? `Stopped · ${label(status)}` : undefined }))} />;
}

/** The six visa processing stages, the same route style as the general tracker. */
export function VisaTracker({ visaStage, status, decided }: { visaStage: string; status: string; decided?: boolean }) {
  const cur = VISA_STAGES.indexOf(visaStage as (typeof VISA_STAGES)[number]) + (decided && status !== "ACTIVE" ? 1 : 0);
  // After the decision the route is complete whatever the outcome; the status badge says how it ended.
  const shownStatus = decided && status !== "ACTIVE" && status !== "ON_HOLD" ? "COMPLETED_ROUTE" : status;
  const ss = states(VISA_STAGES.length, cur, shownStatus);
  return <RouteTrack status={status} testId="visa-tracker" label="Visa application progress" steps={VISA_STAGES.map((k, i) => ({ key: k, label: `${i + 1}. ${VISA_STAGE_LABEL[k]}`, state: ss[i], note: ss[i] === "Stopped" ? `Stopped · ${label(status)}` : undefined }))} />;
}
