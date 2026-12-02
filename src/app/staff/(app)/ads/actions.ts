"use server";
// Promotional ads (the animated banner under the website navigation). Content managers and administrators only;
// every change is checked on the server and recorded in the audit log.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { CTA_LABELS } from "@/lib/ads";
import { isErr, storeUpload } from "@/lib/upload";

export type AdState = { ok?: string; error?: string } | undefined;
const ROLES = ["ADMIN", "CONTENT_MANAGER"] as const;
const str = (fd: FormData, k: string, n = 200) => String(fd.get(k) ?? "").trim().slice(0, n);
const day = (raw: string, end: boolean) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T${end ? "23:59:00" : "00:00:00"}+02:00`) : null);
const LINK = /^\/[^\s/][^\s]*$|^\/$|^https?:\/\/[^\s]+\.[^\s]+$/i;
const refresh = (id?: string) => { revalidatePath("/staff/ads"); if (id) { revalidatePath(`/staff/ads/${id}`); revalidatePath(`/promotions/${id}`); } revalidatePath("/", "layout"); };

export async function saveAd(_: AdState, fd: FormData): Promise<AdState> {
  const user = await requireUser([...ROLES]);
  const id = str(fd, "id", 64);
  const title = str(fd, "title", 101), body = str(fd, "body", 401);
  if (!title) return { error: "Enter the ad's title." };
  if (title.length > 100) return { error: "The title must be 100 characters or fewer." };
  if (!body) return { error: "Enter a short description." };
  if (body.length > 400) return { error: "The description must be 400 characters or fewer." };
  const cta = str(fd, "ctaLabel", 40);
  if (cta && !(CTA_LABELS as readonly string[]).includes(cta)) return { error: "Choose a button text from the list." };
  const dest = str(fd, "destination", 10);
  const link = str(fd, "link", 500);
  if (dest !== "details" && dest !== "link") return { error: "Choose where the ad leads." };
  if (dest === "link" && !LINK.test(link)) return { error: "The destination must be a page on this site (like /visa or /apply/start) or a full address starting with https://" };
  const startsAt = day(str(fd, "startsAt", 10), false), expiresAt = day(str(fd, "expiresAt", 10), true);
  if (!startsAt || !expiresAt) return { error: "Enter the start and expiry dates." };
  if (+expiresAt <= +startsAt) return { error: "The expiry date must be after the start date." };
  const sortRaw = str(fd, "sortOrder", 6) || "0";
  if (!/^-?\d{1,5}$/.test(sortRaw)) return { error: "Display order must be a whole number." };
  const active = fd.get("active") === "on";
  const file = fd.get("image");
  if (file instanceof File && file.size > 0 && !["image/jpeg", "image/png"].includes(file.type)) return { error: "The image must be a JPG or PNG." };
  const img = await storeUpload(file, { required: false, label: "the image", imagesAndPdfOnly: true });
  if (isErr(img)) return { error: img.error };
  const [old] = id ? await db.select().from(s.promotions).where(eq(s.promotions.id, id)) : [null];
  if (id && !old) return { error: "Ad not found." };
  if (!img && !old?.imageKey) return { error: "Upload the ad's image (JPG or PNG)." };
  const values = {
    title, body, ctaLabel: cta, startsAt, expiresAt, sortOrder: Number(sortRaw), status: active ? "PUBLISHED" as const : "DRAFT" as const, updatedById: user.id, updatedAt: new Date(),
    ...(img ? { imageKey: img.key, imageName: img.name, imageMime: img.mime } : {}),
  };
  const saved = await db.transaction(async (tx) => {
    let rowId = id;
    if (old) await tx.update(s.promotions).set({ ...values, ctaUrl: dest === "link" ? link : "" }).where(eq(s.promotions.id, old.id));
    else rowId = (await tx.insert(s.promotions).values({ ...values, ctaUrl: dest === "link" ? link : "" }).returning({ id: s.promotions.id }))[0].id;
    const changes: Record<string, [unknown, unknown]> = {};
    if (old) for (const k of ["title", "body", "ctaLabel", "ctaUrl", "status", "sortOrder"] as const) { const nv = k === "ctaUrl" ? (dest === "link" ? link : "") : values[k]; if (old[k] !== nv) changes[k] = [old[k], nv]; }
    if (old && +old.startsAt !== +startsAt) changes.startsAt = [old.startsAt, startsAt];
    if (old && +old.expiresAt !== +expiresAt) changes.expiresAt = [old.expiresAt, expiresAt];
    if (img && old) changes.image = [old.imageName, img.name];
    await logActivity(tx, { actorId: user.id, action: old ? "ad.updated" : "ad.created", entityType: "promotion", entityId: rowId, summary: `${user.name} ${old ? "updated" : "created"} promotional ad "${title}" (${active ? "active" : "inactive"})`, changes: old ? changes : undefined });
    return rowId;
  });
  refresh(saved);
  if (!old) redirect(`/staff/ads/${saved}?created=1`);
  return { ok: `Saved. ${active ? "The ad is active and shows on the website between its dates." : "The ad is inactive: check the preview, then activate it."}` };
}

export async function setAdActive(_: AdState, fd: FormData): Promise<AdState> {
  const user = await requireUser([...ROLES]);
  const [a] = await db.select().from(s.promotions).where(eq(s.promotions.id, str(fd, "id", 64)));
  if (!a) return { error: "Ad not found." };
  const on = str(fd, "to", 3) === "on";
  if (on && +a.expiresAt <= Date.now()) return { error: "This ad has already expired. Change its expiry date first." };
  if (on && !a.imageKey) return { error: "Upload the ad's image before activating it." };
  await db.transaction(async (tx) => {
    await tx.update(s.promotions).set({ status: on ? "PUBLISHED" : "DRAFT", updatedById: user.id, updatedAt: new Date() }).where(eq(s.promotions.id, a.id));
    await logActivity(tx, { actorId: user.id, action: on ? "ad.activated" : "ad.deactivated", entityType: "promotion", entityId: a.id, summary: `${user.name} ${on ? "activated" : "deactivated"} promotional ad "${a.title}"`, changes: { status: [a.status, on ? "PUBLISHED" : "DRAFT"] } });
  });
  refresh(a.id);
  return { ok: on ? (+a.startsAt > Date.now() ? "Activated. It shows from its start date." : "Activated. It now shows on the website.") : "Deactivated. It no longer shows on the website." };
}

export async function moveAd(_: AdState, fd: FormData): Promise<AdState> {
  const user = await requireUser([...ROLES]);
  const all = await db.select({ id: s.promotions.id, title: s.promotions.title, sortOrder: s.promotions.sortOrder }).from(s.promotions).orderBy(asc(s.promotions.sortOrder), asc(s.promotions.createdAt));
  const k = all.findIndex((x) => x.id === str(fd, "id", 64));
  if (k < 0) return { error: "Ad not found." };
  const j = str(fd, "dir", 4) === "up" ? k - 1 : k + 1;
  if (j < 0 || j >= all.length) return { ok: "Already there." };
  [all[k], all[j]] = [all[j], all[k]];
  await db.transaction(async (tx) => {
    for (const [n, x] of all.entries()) if (x.sortOrder !== n + 1) await tx.update(s.promotions).set({ sortOrder: n + 1 }).where(eq(s.promotions.id, x.id));
    await logActivity(tx, { actorId: user.id, action: "ad.reordered", entityType: "promotion", entityId: all[j].id, summary: `${user.name} moved promotional ad "${all[j].title}" ${str(fd, "dir", 4) === "up" ? "up" : "down"} the display order` });
  });
  refresh();
  return { ok: "Display order updated." };
}

export async function deleteAd(_: AdState, fd: FormData): Promise<AdState> {
  const user = await requireUser([...ROLES]);
  const [a] = await db.select().from(s.promotions).where(eq(s.promotions.id, str(fd, "id", 64)));
  if (!a) return { error: "Ad not found." };
  if (str(fd, "confirm", 120) !== a.title) return { error: "Type the ad's title exactly to confirm." };
  await db.transaction(async (tx) => {
    await tx.delete(s.promotions).where(eq(s.promotions.id, a.id));
    await logActivity(tx, { actorId: user.id, action: "ad.deleted", entityType: "promotion", entityId: a.id, summary: `${user.name} deleted promotional ad "${a.title}" (was ${a.status === "PUBLISHED" ? "active" : "inactive"})` });
  });
  refresh();
  redirect("/staff/ads?deleted=1");
}
