// Consultants: a notice that stays at the top of every staff page while clients they could take are waiting.
// It's computed from the same query as the Available clients list, so the number always matches the list and
// disappears by itself when the last one is assigned.
import Link from "next/link";
import { availableCount } from "@/lib/create-application";

export async function AvailableNotice({ services }: { services: string[] | null | undefined }) {
  const n = await availableCount(services);
  if (!n) return null;
  return (
    <p role="status" className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-gold bg-gold/10 px-4 py-3 text-sm font-semibold" data-testid="available-notice">
      <span><span data-testid="available-count">{n}</span> client{n === 1 ? " is" : "s are"} waiting for a consultant in your services.</span>
      <Link href="/staff/available" className="btn-primary btn-sm">Open Available clients</Link>
    </p>
  );
}
