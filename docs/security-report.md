# FIRST FLIGHT – Security review and hardening

Branch `mysql` (the live system at firstflightltd.com). Defensive review of the system's own code and setup. Nothing changes for legitimate users.

## Already in good shape (checked, no change needed)
- **Sessions:**
  - random 256-bit tokens; only their SHA-256 fingerprint is stored;
  - httpOnly, Secure, SameSite=Lax cookies;
  - deactivated users are signed out immediately;
  - password change or reset signs out every device.
- **Passwords:** bcrypt (cost 12); the same message for a wrong email or password; reset links are single-use and last 1 hour.
- **Access control:**
  - every server action checks the signed-in role;
  - clients only reach their own applications, documents, invoices, receipts and refund forms;
  - staff exports are for Finance and administrators only.
- **No script injection paths:** no raw HTML insertion anywhere (React escapes all text), and no hand-built SQL (Drizzle parameterises every query).
- **Uploads:**
  - type allow-list, 10 MB limit;
  - the real content is checked against the claimed type;
  - random server-chosen names, with strict name checks when reading files back;
  - files served only after a permission check, with `nosniff` and a sandboxed policy.
- **Stored web links** (ads, content, maps, email settings) must be `https://` addresses or pages on this site.
- **CSV exports** neutralise spreadsheet formulas.
- **Git history:** no passwords, keys or connection strings were ever committed. The full history was scanned.
- **Existing headers:** HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy; the framework banner is hidden.

## Fixed
1. **Attempt limits now live in the database** (new table `rate_limits`, migration `0004`). They survive restarts and are shared by every server process; before, they were in memory. Keys are SHA-256 fingerprints, so no emails or addresses are stored. If the database fails, the limiter falls back to memory instead of blocking people.
2. **Visitor address can't be faked.**
   - Before, the first `X-Forwarded-For` entry was used, which the visitor controls.
   - Now the list is read from the right, skipping the hosting's internal proxies.
   - If no real internet address is visible, limits per visitor are skipped rather than lumping every visitor into one shared counter.
3. **Per-account sign-in limit:** 20 wrong passwords in 15 minutes from *any* address pauses that account's sign-in for 15 minutes. The existing limit of 8 per address and account stays. Each pause is written to the activity log (`security.login_throttled`) for administrators.
4. **New limits:**
   - self-registration: 5 accounts per visitor per hour;
   - activation-link requests: 5 per visitor per 15 minutes;
   - reset emails: 3 per account per hour.
5. **Demo accounts** (`@firstflight.test`, whose shared password is in the code) can't sign in on the live site once a real administrator exists, and any open demo session ends. `ALLOW_DEMO_ACCOUNTS=true` turns this off for a training copy.
6. **Content Security Policy** on every page (Next.js proxy):
   - scripts only with a per-request nonce (`strict-dynamic`), so no `unsafe-inline` for scripts;
   - styles from this site and Google Fonts only;
   - connections only to this site; no plugins;
   - forms post only here; can't be framed;
   - HTTPS upgrade on the live site.
   
   Also added `Cross-Origin-Opener-Policy: same-origin`.
7. **Sign-in redirects:** `next` addresses containing tabs, line breaks, spaces or backslashes are refused. Browsers drop those characters, so `/<tab>/evil.com` would otherwise become `//evil.com`.
8. **Change password** now applies the same rules as registration and reset: letters and numbers, no common passwords, not the email.
9. **Commission CSV:** tab and carriage return also neutralised.
10. **Dependencies: 0 known vulnerabilities in production packages** (was 9: 3 high, 6 moderate).
    - nodemailer 7 → 10.6.4, fixing SMTP command and header injection;
    - exceljs's zip and uuid helpers pinned to patched versions (`overrides` in package.json);
    - the Excel export was verified.
11. **Launch checks:** new *Security* rows:
    - whether the hosting passes visitor addresses;
    - whether demo accounts are blocked on the live site.
12. **Build download** (`scripts/fetch-build.sh`) can use a read-only GitHub token (`~/.ff-github-token`), so the repository can be made private.

## Tests
- **Unit:**
  - redirect safety, including tab, newline, backslash and long-address tricks;
  - live-site detection;
  - password rules;
  - visitor address behind proxies.
- **End-to-end `security.spec.ts`:**
  - CSP with a fresh nonce on each request, and no unsafe-inline;
  - all protective headers present;
  - a client named `<img onerror=…>` is shown as text and never runs;
  - injected inline handlers are refused by the browser;
  - unsafe `next` addresses are ignored after sign-in;
  - 20 guesses from 20 different addresses still pause the account, even for the right password, and the pause is logged;
  - a client can't open another client's application, invoice, receipt or document, or staff exports;
  - signed-out visitors get 401 or a redirect;
  - weak new passwords are refused.
- **Email** checked against the test mail server with nodemailer 10.
- **Full suite** passing.

## For the owner (hosting and accounts)
See the chat instructions. In order of importance:
1. **Make the GitHub repository private.** It's public now, so the whole source code, including the demo password, is readable by anyone.
2. **Rotate the old Render database password.** It was exposed in chat. Or delete the old Render database once it's no longer needed.
3. **Create your own administrator account** and deactivate the `@firstflight.test` demo accounts (Launch checks shows both).
4. **Turn on two-step sign-in** for DirectAdmin, GitHub, and the Gmail account `firstflight250@gmail.com`, which receives the Finance and Admin mail.
5. In DirectAdmin, turn on **Force SSL with https redirect** for firstflightltd.com.
6. **Schedule database backups**, and keep a copy off the server.
7. **Check Launch checks → Security → "Visitor addresses detected"** after deploying.

## Session timeout (added 8 December 2026)
- **10 minutes without activity:** the person is signed out, in both portals.
  - **Activity** means a page opened, a click, typing, touch, scrolling or mouse movement, in any of their open tabs. Background refreshes (live notifications) don't count.
  - **Warning:** one minute before, a dialog says *Are you still there?*, with *Stay signed in* and *Sign out now*.
  - **Sign-out:** at 10 minutes the session ends on the server and the person lands on the sign-in page with an explanation. After signing in, they return to the page they were on.
  - **Server enforcement:** the page reports activity at most once a minute (`POST /api/session`, column `sessions.last_seen_at`, migration `0005`). The server refuses any session not seen for 10 minutes, so a closed, sleeping or offline page can't keep a session alive.
  - **Configuration:** `SESSION_IDLE_MINUTES` changes the limit (default 10).
- **Closing the browser:** the sign-in cookie has no expiry date, so the browser deletes it when it closes, and reopening the system needs a new sign-in.
  - Caveat: browsers set to "continue where you left off" may restore that cookie. The 10-minute rule still ends such a session once it has been idle.
- **Tests** (`session-timeout.spec.ts`):
  - the cookie has no expiry;
  - the warning appears at 9 minutes, and "Stay signed in" restarts the count;
  - sign-out at 10 minutes, with the server session removed and a return to the same page after signing in again;
  - activity is reported to the server;
  - the server refuses a session idle for more than 10 minutes, including staff.
