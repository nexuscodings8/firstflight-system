"use client";
// Admin editor for a visa application form: the questions the client answers, instructions, and the official
// form to download. Saving an existing form makes a new version; forms already sent keep theirs.
import { useState } from "react";
import { saveVisaForm } from "@/app/staff/(app)/visa-services/actions";
import type { VisaFormField } from "@/db/schema";
import { FIELD_TYPES } from "@/lib/visa-flow";
import { ActionForm } from "./action-form";

type Q = { key: string; label: string; type: VisaFormField["type"]; required: boolean; options: string; help: string };
const blank = (): Q => ({ key: "", label: "", type: "text", required: true, options: "", help: "" });

export function VisaFormEditor({ form, categories, destinations, idPrefix }: {
  form?: { id: string; categoryId: string; destinationIso: string | null; title: string; instructions: string | null; fields: VisaFormField[]; active: boolean; templateName: string | null };
  categories: { id: string; name: string }[]; destinations: { iso: string; name: string }[]; idPrefix: string;
}) {
  const [qs, setQs] = useState<Q[]>(form ? form.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, required: f.required, options: f.options?.join(", ") ?? "", help: f.help ?? "" })) : [blank(), blank()]);
  const set = (i: number, p: Partial<Q>) => setQs((x) => x.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <ActionForm action={saveVisaForm} submit={form ? "Save as a new version" : "Add the form"} className="grid gap-3" resetOnSuccess={!form}>
      {form && <input type="hidden" name="id" value={form.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor={id("cat")}>Visa category</label><select id={id("cat")} name="categoryId" className="input" required defaultValue={form?.categoryId ?? ""}><option value="" disabled>Choose…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className="label" htmlFor={id("dest")}>Destination</label><select id={id("dest")} name="destinationIso" className="input" defaultValue={form?.destinationIso ?? ""}><option value="">Every destination</option>{destinations.map((d) => <option key={d.iso} value={d.iso}>{d.name}</option>)}</select></div>
        <div><label className="label" htmlFor={id("title")}>Form title</label><input id={id("title")} name="title" className="input" required maxLength={150} defaultValue={form?.title ?? ""} /></div>
      </div>
      <div><label className="label" htmlFor={id("ins")}>Instructions for the client (optional)</label><textarea id={id("ins")} name="instructions" rows={2} className="input" maxLength={4000} defaultValue={form?.instructions ?? ""} /></div>
      <div><label className="label" htmlFor={id("tpl")}>Official form to download (optional{form?.templateName ? `; current: ${form.templateName}` : ""})</label><input id={id("tpl")} name="template" type="file" className="input" accept="application/pdf,image/jpeg,image/png,.doc,.docx" /></div>
      <fieldset className="grid gap-2"><legend className="label">Questions</legend>
        {qs.map((q, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-line bg-white p-3 sm:grid-cols-[2fr_1fr_1.4fr_auto]" data-testid="form-question">
            <input type="hidden" name={`key${i}`} value={q.key} />
            <div><label className="label" htmlFor={id(`l${i}`)}>Question {i + 1}</label><input id={id(`l${i}`)} name={`label${i}`} className="input" value={q.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={150} /></div>
            <div><label className="label" htmlFor={id(`t${i}`)}>Type</label><select id={id(`t${i}`)} name={`type${i}`} className="input" value={q.type} onChange={(e) => set(i, { type: e.target.value as Q["type"] })}>{Object.entries(FIELD_TYPES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
            <div>{q.type === "select" ? <><label className="label" htmlFor={id(`o${i}`)}>Choices (comma separated)</label><input id={id(`o${i}`)} name={`options${i}`} className="input" value={q.options} onChange={(e) => set(i, { options: e.target.value })} /></> : <><label className="label" htmlFor={id(`h${i}`)}>Hint (optional)</label><input id={id(`h${i}`)} name={`help${i}`} className="input" value={q.help} onChange={(e) => set(i, { help: e.target.value })} maxLength={200} /></>}</div>
            <div className="flex items-end gap-3 pb-2"><label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name={`required${i}`} checked={q.required} onChange={(e) => set(i, { required: e.target.checked })} className="accent-brand" /> Required</label>
              <button type="button" className="text-sm text-red-700 underline" onClick={() => setQs((x) => x.filter((_, j) => j !== i))} aria-label={`Remove question ${i + 1}`}>Remove</button></div>
          </div>
        ))}
        {qs.length < 30 && <button type="button" className="btn-ghost btn-sm justify-self-start" onClick={() => setQs((x) => [...x, blank()])}>Add a question</button>}
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={form?.active ?? true} className="accent-brand" /> Active (sent to clients of this category and destination)</label>
    </ActionForm>
  );
}
