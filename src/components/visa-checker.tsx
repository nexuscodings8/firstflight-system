"use client";
import { useEffect, useState } from "react";

type Country = { iso: string; name: string };
type Cat = { slug: string; name: string };

/**
 * Visa requirements finder (no account needed): the type of visa and the destination are all that's required;
 * passport and residence are optional and only sharpen the checklist. Submits a GET to /visa/result.
 */
export function VisaChecker({ categories, initial, destinations }: { categories: Cat[]; initial: Record<string, string | undefined>; destinations: string[] }) {
  const [countries, setCountries] = useState<Country[]>([]);
  const [dest, setDest] = useState(initial.dest ?? "");
  const [cities, setCities] = useState<{ for: string; list: string[] }>({ for: "", list: [] });
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/locations/countries").then((r) => r.json()).then(setCountries).catch(() => setError("Could not load countries. Refresh the page to try again."));
  }, []);
  useEffect(() => {
    if (!dest) return;
    let live = true;
    fetch(`/api/locations/cities?country=${dest}`).then((r) => r.json()).then((c) => { if (live) setCities({ for: dest, list: Array.isArray(c) ? c : [] }); }).catch(() => { if (live) setCities({ for: dest, list: [] }); });
    return () => { live = false; };
  }, [dest]);
  const cityList = cities.for === dest ? cities.list : [];
  const loadingCities = !!dest && cities.for !== dest;
  const configured = new Set(destinations);
  const sorted = [...countries].sort((a, b) => Number(configured.has(b.iso)) - Number(configured.has(a.iso)));

  const sel = (id: string, name: string, text: string, def: string | undefined, required: boolean, onChange?: (v: string) => void, list = countries) => (
    <div>
      <label className="label" htmlFor={id}>{text}</label>
      <select className="input" id={id} name={name} required={required} defaultValue={def ?? ""} onChange={(e) => onChange?.(e.target.value)} disabled={!countries.length}>
        <option value="">{countries.length ? (required ? "Choose a country" : "Not specified") : "Loading countries…"}</option>
        {list.map((c) => <option key={c.iso} value={c.iso}>{c.name}{configured.has(c.iso) && name === "dest" ? " ✓" : ""}</option>)}
      </select>
    </div>
  );

  return (
    <form action="/visa/result" className="card grid gap-5 p-6 sm:grid-cols-2">
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 sm:col-span-2">{error}</p>}
      <div className="sm:col-span-2">
        <span className="label" id="purpose-label">1. Type of visa</span>
        <div role="radiogroup" aria-labelledby="purpose-label" className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <label key={c.slug} className="cursor-pointer">
              <input type="radio" name="purpose" value={c.slug} required defaultChecked={initial.purpose === c.slug} className="peer sr-only" />
              <span className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-medium peer-checked:border-brand peer-checked:bg-brand peer-checked:text-white peer-focus-visible:ring-4 peer-focus-visible:ring-brand/30">{c.name}</span>
            </label>
          ))}
        </div>
      </div>
      {sel("dest", "dest", "2. Destination country", initial.dest, true, setDest, sorted)}
      <div>
        <label className="label" htmlFor="city">3. Destination city (optional)</label>
        <input className="input" id="city" name="city" list="city-list" defaultValue={initial.city} placeholder={dest ? (loadingCities ? "Loading cities…" : "Start typing a city") : "Choose a destination first"} disabled={!dest} autoComplete="off" />
        <datalist id="city-list">{cityList.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      {sel("nat", "nat", "4. Passport nationality (optional)", initial.nat, false)}
      {sel("res", "res", "5. Country of residence (optional)", initial.res, false)}
      <p className="text-xs muted sm:col-span-2">Countries marked ✓ have published requirements. Your passport and residence help us show the exact checklist for you.</p>
      <div className="sm:col-span-2"><button className="btn-gold w-full sm:w-auto">Show the requirements</button></div>
    </form>
  );
}
