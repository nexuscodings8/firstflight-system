# FIRST FLIGHT – Account creation emails & client support contacts

Branch `mysql` (the version hosted at firstflightltd.com).

## What changed

### 1. Staff accounts: invitation link, no temporary password
- When an administrator creates a staff account, no password is generated for the person to use. The account gets an unusable random password, and the person receives a **single-use invitation link** to create their own.
- The welcome email contains:
  - the FIRST FLIGHT logo;
  - the person's name, employee number and role;
  - the staff login link;
  - the activation link and instructions.
- The link expires after the number of days set in **Settings → Email & support** (1–30, default 3).
- Nothing usable is stored or shown:
  - only a hash of the link is stored;
  - the copy in the email log has the token removed;
  - activity logs never contain it.
- The Users page shows each new member's status:
  - Invitation sent · waiting for password;
  - Invitation email failed (with the error);
  - Invitation not emailed (email not set up);
  - Invitation link expired;
  - Temporary password (accounts created before this change).
- **Resend invitation** issues a new link for the same account (no duplicate account). The previous link stops working immediately.
- If the email can't be delivered, the administrator sees the link once, so they can pass it on in person.
- **Send password reset link** (for active staff) emails a 24-hour reset link instead of setting a new password.
- A staff member whose link has expired can request a new one from the activation page.

### 2. Client welcome email on self-registration
- Subject: *Welcome to FIRST FLIGHT LTD – Continue Your Application*.
- Contents:
  - personal greeting;
  - continue-application link (keeps where the client was heading, e.g. a visa application);
  - client portal login link;
  - official contacts;
  - a note that it is automated.
- Sent **in the background after the response**. The client is already signed in and continues immediately. An email failure is logged (`client.welcome_email_failed`) and never blocks anything.

### 3. Client Portal → Contact support
- New **Contact support** item in the portal menu. A compact contacts box also appears at the bottom of the dashboard.
- Shows phone numbers (`tel:`), support email (`mailto:`), WhatsApp (`wa.me`), support hours, and the two required messages.
- The office address appears only once an administrator has **confirmed** it in Settings → Office. Until then the placeholder address is not shown, in the portal or in emails.

### 4. Settings → Email & support (administrators only)
- Support contacts: support email, phone, WhatsApp number and support hours.
- Logo used in emails.
- Client continuation URL, client login URL and staff login URL.
- Invitation validity in days.
- Staff and client welcome email subject and body, with placeholders:
  - staff: `{{name}} {{email}} {{employee_number}} {{role}} {{activation_link}} {{expiry_days}} {{staff_login_url}}`;
  - client: `{{name}} {{email}} {{continue_url}} {{client_login_url}}`.
- Validation:
  - the staff email must contain `{{activation_link}}`;
  - the client email must contain both of its links;
  - unknown placeholders are refused.
- There is no placeholder for passwords.
- Buttons:
  - **Send both test emails to me** (sample data, nothing created);
  - **Restore default** for each template.
- Every change is recorded in the activity log.

### 5. Every email
- Branded, responsive HTML version plus a plain-text version.
- Footer with clickable official contacts and the automated-message note.
- Uses the existing SMTP setup (`consultancy@firstflightltd.com`); no credentials are in the code.

## Tests
- Unit tests: template filling, URL handling, HTML escaping and links, invitation statuses.
- New end-to-end suite `welcome-emails.spec.ts`:
  - invitation validity rule (also enforced by the server);
  - email content with no credentials;
  - cannot sign in before activation;
  - resend invalidates the old link, with no duplicate account;
  - activation lands in the Staff portal, and the link is single use;
  - client registration continues immediately and gets the welcome email;
  - support contacts editable and shown as working links;
  - administrators only.
- Existing staff-creation tests updated from temporary passwords to invitation links.
- Checked by hand against a real SMTP server:
  - delivered (status SENT), UTF-8 subject correct, layout checked at phone width;
  - unreachable mail server: registration still succeeds and the failure is logged.
