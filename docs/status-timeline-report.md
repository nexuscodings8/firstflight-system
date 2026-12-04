# FIRST FLIGHT – Process timeline redesign and one current status

Branch `mysql` (the version hosted at firstflightltd.com).

## What was wrong

### Timeline
- The tracker was a 7-column grid, but there are 9 stages.
- The last two stages wrapped onto a second row, and that row's connecting line reached left, out of the panel and into the side menu.

### Status
- An application already stored one `stage` and one `status`. But the manual **Save progress** form accepted any combination:
  - the *Completed* stage with *Withdrawn*, *Unsuccessful* or *Not eligible* (the screenshot showed "Completed – Stopped");
  - the *Completed* stage with *Active*;
  - anyone working on a completed application could switch it back.
- Nothing in the database prevented these combinations.

## What changed

### 1. Timeline (`stage-tracker.tsx`, used by the client portal, the client dashboard and the staff pages)
- **Wide panels:** all stages in one row of equal columns. Each marker sits at the left of its column with its label under it. So the first marker touches the panel's left edge, and the last label stays inside the panel.
- **Narrower panels** (tablet, phone, or any panel narrower than 56rem): a vertical route. The switch follows the panel's own width, not the screen's, so the side menu is taken into account.
- **The line** runs through the centres of the markers, blue up to the current step.
- **Step states:**
  - Completed: blue with a tick;
  - In progress: gold with the plane;
  - On hold: amber, paused;
  - Stopped: red with a cross and the reason;
  - Upcoming: hollow;
  - Not reached (after a stop): dashed.
- **A status badge** above the route: In progress, On hold, Completed, or Stopped · reason.
- **Labels wrap** instead of being cut off.
- The visa route (6 stages) uses the same design.

### 2. One current status (`lib/app-status.ts`, `case-actions.ts`, progress form)
- **The Completed stage goes only with the Completed status.** Completing an application moves it to the Completed stage. Closing it as not eligible, unsuccessful or withdrawn keeps it at the stage where it stopped.
- **Active:** move between stages, complete, or close at the current stage.
- **Stopped:** the only option is **Resume at <stage>**, which makes it active again where it stopped. It can't go straight to Completed. Only an administrator can change the closing reason, and must give a reason.
- **Completed:** it stays completed. Only an administrator can reopen it (choosing the stage) or correct it, with a reason. The completion date is cleared, and the old date is kept in the history.
- **On hold** (refund under review) and **refund accepted** behave as before: no change is possible.
- **The form only offers actions that fit the current state.** The server checks the same rules whatever is submitted and shows a clear message for an invalid change.
- **Simultaneous changes:**
  - the form records the stage and status it showed;
  - inside the transaction the application row is locked and re-checked;
  - if someone else changed it in the meantime, the change is refused with "Someone else changed this application…".

### 3. Database (`drizzle-mysql/0003_one_current_status.sql`)
- **Review and repair** of existing records, each repair written to the activity history with before and after values (nothing deleted):
  - (a) Completed stage without the Completed status: the status is kept, and the stage goes back to where it was before it was set to Completed (from the history), otherwise *Final collection*;
  - (b) Completed status at another stage: the stage becomes Completed, and the completion date is kept or taken from the history;
  - (c) completed without a completion date: the date is taken from the history;
  - (d) a completion date on a non-completed application: the date is cleared.
- **Two database rules** (CHECK constraints) on `applications`:
  - `applications_completed_stage_status`: the Completed stage if and only if the Completed status;
  - `applications_completed_date`: a completion date if and only if completed.
- Tested on a copy of the database with each kind of conflict planted. All were corrected, and a contradictory update is then refused by the database itself.

### 4. History
- New **Stage and status history** section on the staff application page.
- It lists every stage and status change, oldest first, with who did it and why, and marks which one is current.
- The general History log is unchanged.

## Tests
- **Unit tests** (`app-status.test.ts`): every allowed and refused change, including that Completed and Stopped can't coexist, resuming, administrator-only reopening, and refund holds.
- **End-to-end** (`status-rules.spec.ts`):
  - tampered forms are refused by the server, and direct database updates by the constraints;
  - stopping replaces the status at the same stage;
  - an outdated second page can't overwrite the change;
  - client portal, consultant and administrator all show the same status;
  - resume works, with history kept;
  - a completed application can't be changed by a consultant;
  - an administrator reopens it with a reason;
  - the timeline fits and aligns.
- **Responsive** (`responsive.spec.ts`), on desktop, tablet and phone: the timeline stays inside its panel, its first marker is on the left edge, no stage overlaps another and no label is cut off.
- Existing tests unchanged, except one that read the old status dropdown on a refund-closed application.

## Deployment
1. Back up the database first. The migration corrects data.
2. `git pull`.
3. `npm run hosting-update`. This applies the migration, installs the build and restarts.
4. To see what was corrected, check the activity log for "corrected automatically".
