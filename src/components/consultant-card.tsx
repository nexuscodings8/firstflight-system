// The client's consultant on one application: while nobody is assigned yet, a clear "waiting" notice that stays
// until the assignment actually happens; afterwards the consultant's name and contact details.
type App = { status: string; holdReason: string | null; closedReason: string | null; consultant: { name: string; email: string; phone: string | null } | null };

export function ConsultantCard({ app, notices }: { app: App; notices?: React.ReactNode }) {
  const k = app.consultant;
  return (
    <section id="consultant" className="card p-6" aria-labelledby="cs-h" data-testid="consultant-card">
      <h2 id="cs-h" className="text-xl">Your consultant</h2>
      {app.status === "ON_HOLD" && app.holdReason === "REFUND_PENDING" && (
        <p role="status" className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900" data-testid="hold-banner">
          Your refund request is pending review. Processing of this application is temporarily suspended until FIRST FLIGHT decides.
        </p>
      )}
      {app.closedReason === "REFUND_ACCEPTED" && (
        <p className="mt-3 rounded-xl bg-slate-100 p-3 text-sm font-semibold text-slate-700" data-testid="closed-banner">Your refund request was accepted, so the rest of this application&apos;s process is closed. Its history stays on record.</p>
      )}
      {k ? (
        <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-3" data-testid="consultant-details">
          <div><dt className="muted">Name</dt><dd className="font-semibold">{k.name}</dd></div>
          <div><dt className="muted">Email</dt><dd><a className="font-semibold text-brand underline" href={`mailto:${k.email}`}>{k.email}</a></dd></div>
          {k.phone && <div><dt className="muted">Phone</dt><dd><a className="font-semibold text-brand underline" href={`tel:${k.phone}`}>{k.phone}</a></dd></div>}
        </dl>
      ) : app.status === "ACTIVE" ? (
        <p role="status" className="mt-3 rounded-xl border-2 border-gold bg-gold/10 p-3 text-sm font-semibold" data-testid="awaiting-assignment">
          Your application has been received. You will be assigned to a consultant soon.
        </p>
      ) : <p className="mt-2 text-sm muted">No consultant is assigned.</p>}
      {notices}
    </section>
  );
}
