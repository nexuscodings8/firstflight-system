import { hitIp } from "@/lib/rate-limit";
import { recordPageError } from "@/lib/page-errors";

// The browser reports a page that failed to load (see app/global-error.tsx). Only same-site pages, a few a minute.
export async function POST(req: Request) {
  if (!(await hitIp("page-error", 10, 60_000)).ok) return new Response(null, { status: 204 });
  const b = (await req.json().catch(() => null)) as { path?: unknown; message?: unknown; digest?: unknown; retried?: unknown } | null;
  const path = typeof b?.path === "string" && b.path.startsWith("/") ? b.path : "/";
  await recordPageError({ where: "browser", path, message: typeof b?.message === "string" ? b.message : "unknown error", digest: typeof b?.digest === "string" ? b.digest.slice(0, 40) : undefined, extra: b?.retried ? "(after an automatic reload)" : "(reloading automatically)" });
  return new Response(null, { status: 204 });
}
