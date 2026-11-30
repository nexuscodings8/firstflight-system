// "Apply for This Visa" (and any listing): continues straight into a real application. Not signed in → the
// client signs in or registers and comes back here with the same choice. Signed in → the application is created
// (one active application per client, so repeating this or refreshing never makes a second one) and the client
// lands on it in the portal. A request coming from another website only gets the confirmation page.
import { getCurrentUser } from "@/lib/auth";
import { resolveSelection, SELECTION_KEYS } from "@/lib/selection";
import { activeApplication, createApplication } from "@/lib/create-application";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const keep = Object.fromEntries(SELECTION_KEYS.filter((k) => url.searchParams.get(k)).map((k) => [k, url.searchParams.get(k)!.slice(0, 120)]));
  const qs = new URLSearchParams(keep).toString();
  // A relative Location: behind Render's proxy the request URL carries the internal address (localhost:10000),
  // so an absolute redirect built from it would send the browser off the site.
  const to = (path: string) => new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
  const user = await getCurrentUser();
  if (!user) return to(`/register?next=${encodeURIComponent(`/apply/start?${qs}`)}`);
  if (user.role !== "CLIENT") return to("/forbidden");
  if (user.mustChangePassword) return to("/account/password?required=1");
  if (req.headers.get("sec-fetch-site") === "cross-site") return to(`/apply?${qs}`);
  const sel = await resolveSelection(keep);
  if (!sel) return to(`/apply?${qs}`); // shows "not available"
  const open = await activeApplication(user.id);
  if (open) return to(`/portal/applications/${open.id}?existing=1`);
  if (!sel.open) return to(`/apply?${qs}`);
  const r = await createApplication({ client: user, sel, note: null, actor: user, via: "client" });
  if ("existing" in r && r.existing) return to(`/portal/applications/${r.existing.id}?existing=1`);
  return to(`/portal/applications/${r.created!.id}?submitted=1`);
}
