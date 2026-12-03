# FIRST FLIGHT – Finance and Admin departmental email

Branch `mysql` (the version hosted at firstflightltd.com).

## What was there before
- One company sender (`consultancy@firstflightltd.com`, via the hosting's mail server) sends every automated email:
  - client welcome;
  - client activation;
  - "a new application was registered for you";
  - staff invitation;
  - password reset;
  - a consultant's reply to an enquiry.
- No existing automated email is about payments or refunds, and none is an admin alert. Those reach people as in-app notifications. So **no existing automated email changes sender**: their content, timing, recipients and sender are exactly as before.
- Mail for firstflightltd.com is hosted on the DirectAdmin server (MX `mail.firstflightltd.com`). The domain already has SPF, DKIM (selector `x`) and DMARC (`p=quarantine`). Emails pass these checks only if they go out through that server, from the mailbox that logged in.

## What changed

### Separate senders
- **Company:** unchanged settings (`SMTP_*`, `EMAIL_FROM`).
- **Finance:** `FINANCE_SMTP_USER`, `FINANCE_SMTP_PASS`, `FINANCE_EMAIL_FROM`.
- **Admin:** `ADMIN_SMTP_USER`, `ADMIN_SMTP_PASS`, `ADMIN_EMAIL_FROM`.

How they behave:
- Each department logs in to the mail server as **its own mailbox**, so the server signs its mail for the domain.
- Reply-To is the department's own address. It can be changed with `FINANCE_REPLY_TO` / `ADMIN_REPLY_TO`.
- Server, port and TLS are shared with the company sender unless set per department.
- A department that isn't configured **never falls back** to another address. Its emails are refused with a clear message, never sent from the wrong mailbox.
- Passwords live only in the server's `.env`. They are not in code, the database or GitHub, and are never shown on screen.

### Finance → Client emails (`/staff/finance/emails`; Finance and administrators)
- Search a client by name, email, phone or application reference. The client's registered email is filled in from their record.
- Write a subject and message. `{{client_name}}` is replaced by the client's name.
- Attach that client's invoices or receipts as PDFs. Invoices or receipts belonging to anyone else are refused on the server.
- Optionally attach up to 3 other files (PDF, JPG, PNG or Word; 10 MB in total).
- The page shows whether each email was accepted by the mail server or failed (with the reason), and the history of Finance emails for each client.
- **Try again** resends a failed email, as written, in the same record.
- **Send a test to my own address** checks the mailbox without involving a client.

### Admin → Official email (`/staff/admin-email`; administrators only)
- Send to any address. The address book lists staff members.
- `{{name}}` is replaced by the person's name when the address belongs to someone in the system.
- Attachments, history, retry and a test button, as for Finance.

### Records
New nullable columns in `email_log`. Migration `0002_department_email.sql` only adds columns; existing rows are untouched. Each email records:
- department, sender address and reply-to;
- related client and sending user;
- attachment references;
- the mail server's message id;
- when it was accepted.

Statuses are accurate:
- **Accepted by mail server** means the mail server took the message. The system can't see into the recipient's inbox; bounces come back to the department mailbox.
- **Failed** shows the mail server's reason.
- **Not sent (account not set up)**.

### Duplicate protection
Each form carries a one-time key, unique in the database. A double click, a browser retry or a resubmission returns the first result instead of sending again. A retry can't run twice at the same time.

### Launch checklist
- Shows whether the Finance and Admin mailboxes are connected.
- The company "Email notifications" check now looks only at company emails.

## Tests
- Unit tests:
  - departments never borrow the company sender;
  - shared server with the department's own login;
  - reply-to;
  - warning when the sending address differs from the login;
  - no password in what is displayed.
- End-to-end suite `department-email.spec.ts`, against a test mail server with separate finance@, admin@ and no-reply@ mailboxes, checking the received messages themselves:
  1. Finance sends to a chosen client: sent from finance@, logged in as finance@, Reply-To finance@. The invoice PDF and the uploaded file are attached. The record has client, sender, status and time.
  2. A form submitted twice sends one email. Another client's invoice slipped into the form is refused and nothing is sent.
  3. Admin sends from admin@. A refused recipient is recorded as Failed with the reason; "Try again" retries the same record.
  4. Consultants can't open either page; Finance can't open Official email; administrators see Finance's history.
  5. The client welcome email still goes from the company sender.
- Manual check with all three mailboxes connected at once:
  - welcome email from no-reply@ (no Reply-To change);
  - Finance from finance@ and Admin from admin@, each logged in as itself;
  - the invoice attachment is a valid PDF;
  - the email renders correctly on a phone.

## Deployment (hosting)
1. In DirectAdmin → E-mail Manager → E-mail Accounts, make sure `finance@firstflightltd.com` and `admin@firstflightltd.com` exist, with strong passwords. Avoid the `'` character.
2. Update the code: `git pull`.
3. Add each department's settings to `.env` with the hidden-password command (see the chat instructions).
4. `npm run hosting-update`. This applies the migration and installs the new build.
5. Restart.
6. On each page, use **Send a test to my own address**, then reply to the test and check that the reply reaches the department inbox.

## Linking the mailboxes to Gmail
This is for people. The app itself does not use Gmail.
- **Receiving:** Gmail → Settings → Accounts and Import → *Check mail from other accounts*.
  - Server `mail.firstflightltd.com`, port 995, SSL on, user = the full address.
  - Or set up a forwarder in DirectAdmin.
- **Sending from Gmail:** Gmail → *Send mail as* → add the address.
  - SMTP server `mail.firstflightltd.com`, port 465 (SSL), user = the full address, the mailbox password.
  - It must go through the firstflightltd.com mail server. If Gmail sent as finance@ through Google's own servers, the domain's DMARC policy (quarantine) would send it to spam.
- No Gmail app password or OAuth is needed: the system sends through the hosting's mail server, not Gmail.
