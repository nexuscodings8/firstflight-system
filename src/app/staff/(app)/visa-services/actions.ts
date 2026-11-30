"use server";
// Visa services configuration (administrators): visa categories and their processing requirements, and the
// application forms sent to clients. Changes apply to new applications; applications in progress keep the
// requirements copied when the client applied, and the form copied when it was sent.
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { VisaFormField } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { slugify } from "@/lib/slug";
import { isErr, storeUpload } from "@/lib/upload";
import { issueWaitingForms } from "@/lib/visa";
import { FIELD_TYPES, fieldKey, formFieldsProblem, parseOutcomes } from "@/lib/visa-flow";

export type CState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 500) => String(fd.get(k) ?? "").trim().slice(0, n);
const REQ = ["REQUIRED", "OPTIONAL", "NOT_REQUIRED"];
const refresh = () => { revalidatePath("/staff/visa-services"); revalidatePath("/visa"); };

/** Adds a visa category or changes one's processing configuration. */
export async function saveVisaCategory(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["ADMIN"]);
  const id = str(fd, "id", 64);
  const appointmentRequirement = str(fd, "appointmentRequirement", 20), biometricsRequirement = str(fd, "biometricsRequirement", 20);
  if (!REQ.includes(appointmentRequirement) || !REQ.includes(biometricsRequirement)) return { error: "Choose whether an appointment and biometrics are needed." };
  const outcomes = parseOutcomes(str(fd, "outcomes", 2000));
  if (typeof outcomes === "string") return { error: outcomes };
  const values = { description: str(fd, "description", 1000) || null, appointmentRequirement, biometricsRequirement, processingNotes: str(fd, "processingNotes", 1000) || null, outcomes, active: fd.get("active") === "on" };
  if (!id) {
    const name = str(fd, "name", 60);
    if (name.length < 3) return { error: "Name the visa category, e.g. \"Student visa\"." };
    const res = await db.transaction(async (tx) => {
      const [row] = await tx.insert(s.visaCategories).values({ name, slug: slugify(name), ...values }).onConflictDoNothing().returning({ id: s.visaCategories.id });
      if (!row) return { error: `"${name}" already exists.` };
      await logActivity(tx, { actorId: user.id, action: "visa_config.category_added", entityType: "visa_category", entityId: row.id, summary: `${user.name} added the visa category "${name}" (appointment ${appointmentRequirement.toLowerCase()}, biometrics ${biometricsRequirement.toLowerCase()})` });
      return { ok: `"${name}" added. Link it to destination countries and their documents, and add its application form.` };
    });
    refresh();
    return res;
  }
  const before = await db.query.visaCategories.findFirst({ where: eq(s.visaCategories.id, id) });
  if (!before) return { error: "Category not found." };
  const changes = Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((before as Record<string, unknown>)[k])).map(([k, v]) => [k, [(before as Record<string, unknown>)[k], v]]));
  if (!Object.keys(changes).length) return { ok: "No changes to save." };
  await db.transaction(async (tx) => {
    await tx.update(s.visaCategories).set(values).where(eq(s.visaCategories.id, id));
    await logActivity(tx, { actorId: user.id, action: "visa_config.category_changed", entityType: "visa_category", entityId: id, summary: `${user.name} changed the visa category "${before.name}" (${Object.keys(changes).join(", ")})`, changes });
  });
  refresh();
  return { ok: `"${before.name}" saved. New applications use it; applications in progress keep their own requirements.` };
}

/** Adds or updates a visa application form (its questions, instructions and the official form file). */
export async function saveVisaForm(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["ADMIN"]);
  const id = str(fd, "id", 64), categoryId = str(fd, "categoryId", 64), destinationIso = str(fd, "destinationIso", 2).toUpperCase() || null;
  const title = str(fd, "title", 150), instructions = str(fd, "instructions", 4000) || null;
  const cat = await db.query.visaCategories.findFirst({ where: eq(s.visaCategories.id, categoryId) });
  if (!cat) return { error: "Choose the visa category." };
  if (destinationIso && !/^[A-Z]{2}$/.test(destinationIso)) return { error: "Choose the destination country." };
  if (title.length < 3) return { error: "Give the form a title." };
  const fields: VisaFormField[] = [];
  for (let i = 0; i < 30; i++) {
    const label = str(fd, `label${i}`, 150);
    if (!label) continue;
    const type = str(fd, `type${i}`, 10) as VisaFormField["type"];
    const options = str(fd, `options${i}`, 500).split(",").map((o) => o.trim()).filter(Boolean);
    fields.push({ key: str(fd, `key${i}`, 60) || fieldKey(label, fields.length), label, type: FIELD_TYPES[type] ? type : "text", required: fd.get(`required${i}`) === "on", ...(type === "select" ? { options } : {}), ...(str(fd, `help${i}`, 200) ? { help: str(fd, `help${i}`, 200) } : {}) });
  }
  const bad = formFieldsProblem(fields);
  if (bad) return { error: bad };
  const file = await storeUpload(fd.get("template"), { required: false, label: "the official form", imagesAndPdfOnly: false });
  if (isErr(file)) return { error: file.error };
  const active = fd.get("active") === "on";
  const res = await db.transaction(async (tx) => {
    let formId = id;
    if (id) {
      const [before] = await tx.select().from(s.visaForms).where(eq(s.visaForms.id, id)).for("update");
      if (!before) return { error: "Form not found." };
      await tx.update(s.visaForms).set({ categoryId, destinationIso, title, instructions, fields, active, version: before.version + 1, updatedById: user.id, updatedAt: new Date(), ...(file ? { templateKey: file.key, templateName: file.name, templateMime: file.mime } : {}) }).where(eq(s.visaForms.id, id));
      await logActivity(tx, { actorId: user.id, action: "visa_config.form_updated", entityType: "visa_form", entityId: id, summary: `${user.name} updated the visa form "${title}" (${cat.name}, ${destinationIso ?? "all destinations"}) to version ${before.version + 1}${file ? ", new official form uploaded" : ""}. Forms already sent keep their version.` });
    } else {
      const [row] = await tx.insert(s.visaForms).values({ categoryId, destinationIso, title, instructions, fields, active, updatedById: user.id, ...(file ? { templateKey: file.key, templateName: file.name, templateMime: file.mime } : {}) }).returning({ id: s.visaForms.id });
      formId = row.id;
      await logActivity(tx, { actorId: user.id, action: "visa_config.form_added", entityType: "visa_form", entityId: row.id, summary: `${user.name} added the visa form "${title}" (${cat.name}, ${destinationIso ?? "all destinations"}, ${fields.length} questions)` });
    }
    // Clients whose documents were already validated, waiting for a form, get it now.
    const sent = active ? await issueWaitingForms(tx, user) : 0;
    return { ok: `Form "${title}" saved${id ? " as a new version" : ""}.${sent ? ` Sent to ${sent} client${sent === 1 ? "" : "s"} who were waiting for it.` : ""}`, formId };
  });
  refresh();
  return "formId" in res ? { ok: res.ok } : res;
}
