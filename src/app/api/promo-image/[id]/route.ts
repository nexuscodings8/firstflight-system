import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { isLive } from "@/lib/ads";
import { readStored } from "@/lib/storage";

// An ad's image. Public while the ad is live; before that (or after) only Content managers and administrators see it, for the preview.
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [a] = await db.select().from(s.promotions).where(eq(s.promotions.id, id.slice(0, 64)));
  if (!a?.imageKey || !a.imageMime || !/^image\/(jpeg|png)$/.test(a.imageMime)) return new Response("Not found", { status: 404 });
  const live = isLive(a);
  if (!live) {
    const u = await getCurrentUser();
    if (!u || (u.role !== "ADMIN" && u.role !== "CONTENT_MANAGER")) return new Response("Not found", { status: 404 });
  }
  let body: Buffer;
  try { body = await readStored(a.imageKey); } catch { return new Response("Not found", { status: 404 }); }
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": a.imageMime, "X-Content-Type-Options": "nosniff", "Cache-Control": live ? "public, max-age=300" : "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
