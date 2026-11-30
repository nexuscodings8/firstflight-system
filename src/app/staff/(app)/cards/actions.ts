"use server";
// Employee ID cards (administrators): card details on the staff profile, and reissuing a card. The employee
// number itself can't be changed by anyone (database rule). Every change is audited.
import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { saveFile } from "@/lib/storage";

export type CardState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, max = 120) => String(fd.get(k) ?? "").trim().slice(0, max);

export async function updateCardDetails(_: CardState, fd: FormData): Promise<CardState> {
  const admin = await requireUser(["ADMIN"]);
  const [u] = await db.select().from(s.users).where(and(eq(s.users.id, str(fd, "userId", 64)), ne(s.users.role, "CLIENT")));
  if (!u) return { error: "Staff member not found." };
  const joined = str(fd, "joinedOn", 10);
  if (joined && !/^\d{4}-\d{2}-\d{2}$/.test(joined)) return { error: "Enter the joining date." };
  let photo: { key: string; name: string; mime: string } | null = null;
  const f = fd.get("photo");
  if (f instanceof File && f.size > 0) {
    if (!["image/jpeg", "image/png"].includes(f.type)) return { error: "The photo must be a JPG or PNG image." };
    if (f.size > 3 * 1024 * 1024) return { error: "The photo must be smaller than 3 MB." };
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    const isJpg = head[0] === 0xff && head[1] === 0xd8, isPng = head[0] === 0x89 && head[1] === 0x50;
    if (!(isJpg || isPng)) return { error: "That file doesn't look like a real JPG or PNG image." };
    photo = { key: await saveFile(f), name: f.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "photo", mime: f.type };
  }
  const next = { jobTitle: str(fd, "jobTitle") || null, department: str(fd, "department") || null, joinedOn: joined ? new Date(`${joined}T12:00:00+02:00`) : u.joinedOn };
  await db.transaction(async (tx) => {
    await tx.update(s.users).set({ ...next, ...(photo ? { photoKey: photo.key, photoName: photo.name, photoMime: photo.mime } : {}) }).where(eq(s.users.id, u.id));
    await logActivity(tx, { actorId: admin.id, action: "employee_card.profile", entityType: "user", entityId: u.id, summary: `${admin.name} updated the employee card details of ${u.name} (${u.employeeNumber})${photo ? ", with a new photo" : ""}`,
      changes: { jobTitle: [u.jobTitle, next.jobTitle], department: [u.department, next.department], joinedOn: [u.joinedOn?.toISOString() ?? null, next.joinedOn?.toISOString() ?? null] } });
  });
  revalidatePath("/staff/cards");
  return { ok: `Card details saved for ${u.name}.` };
}

/** Reissues a card (lost, damaged, or after a change): new issue date, version + 1. */
export async function reissueCard(_: CardState, fd: FormData): Promise<CardState> {
  const admin = await requireUser(["ADMIN"]);
  const userId = str(fd, "userId", 64);
  const res = await db.transaction(async (tx) => {
    const [c] = await tx.update(s.employeeCards).set({ version: sql`${s.employeeCards.version} + 1`, issuedAt: new Date(), issuedById: admin.id }).where(eq(s.employeeCards.userId, userId)).returning({ version: s.employeeCards.version });
    if (!c) return { error: "Card not found." };
    const [u] = await tx.select({ name: s.users.name, employeeNumber: s.users.employeeNumber }).from(s.users).where(eq(s.users.id, userId));
    await logActivity(tx, { actorId: admin.id, action: "employee_card.reissued", entityType: "user", entityId: userId, summary: `${admin.name} reissued the employee card of ${u.name} (${u.employeeNumber}), version ${c.version}` });
    return { ok: `Card reissued (version ${c.version}).` };
  });
  revalidatePath("/staff/cards");
  return res;
}
