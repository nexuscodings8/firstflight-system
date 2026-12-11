"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { deleteApplication } from "@/lib/deletion";

export type DelState = { ok?: string; error?: string } | undefined;

/** Administrators only: permanently deletes an application with no money, contract or accounting attached. */
export async function deleteApplicationAction(_: DelState, fd: FormData): Promise<DelState> {
  const admin = await requireUser(["ADMIN"]);
  const id = String(fd.get("applicationId") ?? "").slice(0, 36);
  const ref = String(fd.get("reference") ?? "");
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== ref.toUpperCase()) return { error: `Type ${ref} to confirm the permanent deletion.` };
  const r = await deleteApplication(id, admin);
  if ("error" in r) return { error: r.error };
  revalidatePath("/staff/applications");
  redirect(`/staff/applications?deleted=${encodeURIComponent(r.reference)}`);
}
