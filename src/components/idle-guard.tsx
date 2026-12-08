"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const ACTIVITY_KEY = "ff-last-activity";
const SIGNED_OUT_KEY = "ff-signed-out";
const PING_EVERY = 60_000; // tell the server at most once a minute
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "mousemove"] as const;

const readShared = () => { try { return Number(localStorage.getItem(ACTIVITY_KEY)) || 0; } catch { return 0; } };
const writeShared = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: this tab only */ } };

/**
 * Signs the person out after `idleMs` without any activity (mouse, keyboard, touch, scrolling) in any of their open
 * portal tabs. One minute before, a warning offers to stay signed in. The server enforces the same limit, so a
 * closed or sleeping page can't keep the session alive.
 */
export function IdleGuard({ idleMs, warnMs = 60_000, loginPath }: { idleMs: number; warnMs?: number; loginPath: string }) {
  const last = useRef(0);
  const lastPing = useRef(0);
  const lastShared = useRef(0);
  const ending = useRef(false);
  const [left, setLeft] = useState<number | null>(null); // seconds left while the warning shows

  const leave = useCallback(() => {
    const here = window.location.pathname + window.location.search;
    // A full page load on purpose: nothing from the ended session stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${loginPath}?reason=idle&next=${encodeURIComponent(here)}`);
  }, [loginPath]);

  const end = useCallback(async () => {
    if (ending.current) return;
    ending.current = true;
    writeShared(SIGNED_OUT_KEY, String(Date.now()));
    try { await fetch("/api/session", { method: "DELETE", keepalive: true }); } catch { /* the server ends it anyway */ }
    leave();
  }, [leave]);

  const ping = useCallback(async () => {
    lastPing.current = Date.now();
    try {
      const r = await fetch("/api/session", { method: "POST", cache: "no-store" });
      if (r.status === 401) { ending.current = true; leave(); }
    } catch { /* offline for a moment: try again on the next activity */ }
  }, [leave]);

  const active = useCallback(() => {
    if (ending.current) return;
    const now = Date.now();
    last.current = now;
    if (now - lastShared.current > 2_000) { lastShared.current = now; writeShared(ACTIVITY_KEY, String(now)); }
    if (now - lastPing.current > PING_EVERY) void ping();
  }, [ping]);

  useEffect(() => {
    last.current = Date.now();
    writeShared(ACTIVITY_KEY, String(last.current));
    void ping(); // opening a page is activity
    const opts = { passive: true, capture: true } as const;
    for (const e of EVENTS) window.addEventListener(e, active, opts);
    const onStorage = (e: StorageEvent) => { if (e.key === SIGNED_OUT_KEY && e.newValue) { ending.current = true; leave(); } };
    window.addEventListener("storage", onStorage);
    const timer = window.setInterval(() => {
      if (ending.current) return;
      const idle = Date.now() - Math.max(last.current, readShared());
      if (idle >= idleMs) void end();
      else if (idle >= idleMs - warnMs) setLeft(Math.ceil((idleMs - idle) / 1000));
      else setLeft(null);
    }, 1000);
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, active, opts);
      window.removeEventListener("storage", onStorage);
      window.clearInterval(timer);
    };
  }, [active, end, idleMs, warnMs, leave, ping]);

  if (left === null) return null;
  const mins = Math.round(idleMs / 60_000);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-ink/50 p-4 no-print" role="presentation">
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-h" aria-describedby="idle-d" data-testid="idle-warning" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="idle-h" className="text-xl">Are you still there?</h2>
        <p id="idle-d" className="mt-2 text-sm">For your security, you&apos;ll be signed out in <strong aria-live="polite">{left} second{left === 1 ? "" : "s"}</strong> because there has been no activity for almost {mins} minutes.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" autoFocus onClick={() => { active(); void ping(); setLeft(null); }}>Stay signed in</button>
          <button type="button" className="btn-ghost" onClick={() => void end()}>Sign out now</button>
        </div>
      </div>
    </div>
  );
}
