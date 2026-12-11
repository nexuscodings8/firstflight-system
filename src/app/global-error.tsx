"use client";
import { useEffect, useState } from "react";

// Shown when a page fails to load. A one-off failure (for example the first page opened after the portal was quiet
// for a while) is retried automatically with one reload, so nobody has to press Reload themselves; only if the
// reload fails too is this message shown. Every failure is reported, so it shows in the activity log.
const KEY = "ff-auto-reload";

export default function GlobalError({ error }: { error: unknown; retry?: () => void }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const here = window.location.pathname + window.location.search;
    let last: { url?: string; at?: number } = {};
    try { last = JSON.parse(sessionStorage.getItem(KEY) ?? "{}"); } catch { /* storage unavailable */ }
    const retried = last.url === here && Date.now() - (last.at ?? 0) < 60_000;
    const e = error as { name?: string; message?: string; digest?: string } | null;
    // Errors with a digest happened on the server and are already recorded there with the real message.
    if (!e?.digest) void fetch("/api/page-error", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: here, message: `${e?.name ?? "Error"}: ${e?.message ?? String(error)}`, digest: e?.digest, retried }) }).catch(() => {});
    if (retried) { const t = window.setTimeout(() => setFailed(true), 0); return () => window.clearTimeout(t); }
    try { sessionStorage.setItem(KEY, JSON.stringify({ url: here, at: Date.now() })); } catch { /* reload anyway */ }
    const t = window.setTimeout(() => window.location.reload(), 400);
    return () => window.clearTimeout(t);
  }, [error]);

  const btn = { padding: "10px 18px", borderRadius: 10, fontWeight: 700, fontSize: 15, cursor: "pointer", border: "1px solid #04429f" } as const;
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Arial, Helvetica, sans-serif", color: "#0f2350", background: "#eef3fb" }}>
        <title>FIRST FLIGHT</title>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
          <div style={{ maxWidth: 460, width: "100%", background: "#fff", borderRadius: 16, padding: 28, boxShadow: "0 8px 30px rgba(15,35,80,.12)" }} data-testid="page-error">
            {!failed ? (
              <p role="status" style={{ margin: 0, fontSize: 16 }}>Loading the page again…</p>
            ) : (
              <>
                <h1 style={{ margin: "0 0 8px", fontSize: 24 }}>This page couldn&apos;t load</h1>
                <p style={{ margin: "0 0 20px", lineHeight: 1.5 }}>Please try again in a moment. If it keeps happening, contact the FIRST FLIGHT administrator: the problem has been recorded.</p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button type="button" style={{ ...btn, background: "#04429f", color: "#fff" }} onClick={() => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } window.location.reload(); }}>Try again</button>
                  <button type="button" style={{ ...btn, background: "#fff", color: "#04429f" }} onClick={() => window.history.back()}>Back</button>
                  {/* A full page load on purpose: the app failed, so nothing of it is reused. */}
                  {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
                  <button type="button" style={{ ...btn, background: "#fff", color: "#04429f" }} onClick={() => window.location.assign("/")}>Home page</button>
                </div>
              </>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
