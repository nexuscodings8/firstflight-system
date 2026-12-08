import { IDLE_MS, destroySession, touchSession } from "@/lib/session";

// The portal page reports activity here (at most once a minute) and ends the session here after 10 minutes idle.
export async function POST() {
  const ok = await touchSession();
  return Response.json({ signedIn: ok, idleMs: IDLE_MS }, { status: ok ? 200 : 401, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE() {
  await destroySession();
  return Response.json({ signedIn: false }, { headers: { "Cache-Control": "no-store" } });
}
