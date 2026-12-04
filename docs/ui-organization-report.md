# FIRST FLIGHT – System-wide UI organisation

Branch `mysql`. This is presentation only. No business rule, permission, calculation, route or database operation changed. Every panel, form and button is the same component, connected to the same action, and only shown in a better place.

## What was reviewed
- Menus for all five roles (admin, Finance, consultant, content manager, client).
- Every page each menu links to, at phone (390px), tablet (800px) and desktop (1280px) widths.
- The client and staff application pages.
- The dashboards.

## Findings
- **Menus:** flat lists of up to about 30 items with no grouping. On phones and tablets the menu was one long sideways-scrolling strip.
- **Application page** (client and staff): about 15 panels in mixed order. For example the visa panel came before payments, final collection sat between visa and offer, and contracts came after invoices.
- **Pages wider than the screen:**
  - Commissions, Finance invoices, the monthly report and Visa services overflowed on phones and tablets;
  - Accounting overflowed slightly on laptops;
  - the consultant dashboard overflowed on phones.
  
  Cause: grid columns grew to the width of a wide table instead of letting the table scroll inside its own box.
- **Dashboards** had summary cards and queues but no single list of pending work.

## Changes

### Menus (`lib/staff-nav.ts`, `components/shell/side-nav.tsx`, `portal/layout.tsx`)
Same items, links, counts and permissions, now under headings:

- **Admin**
  - Clients and applications
  - Payments and invoices
  - Processing
  - Finance and accounting
  - Email
  - Staff
  - Website
  - System
  - Communication
  - Account
- **Finance**
  - Payments
  - Invoices and balances
  - Refunds and amendments
  - Commissions and accounting
  - Clients
  - Fees and rules
  - Communication
  - Account
- **Consultant**
  - Clients and applications
  - Contracts and final collection
  - Payments and commissions
  - Communication
  - Account
- **Content manager**
  - Destinations and services
  - Website
  - Communication
  - Account
- **Client**
  - My applications
  - Payments and requests
  - Help and messages
  - Account

The current page is highlighted. On phones and tablets a compact bar shows the current page and a **Menu** button with the total waiting count. It opens the same grouped list.

### Application page (`components/application-view.tsx`, client and staff pages)
Sections in a fixed order, each with a heading, and an **On this page** bar that stays at the top and highlights the section being read:

1. **Overview**
   - Header card (passenger, service, route).
   - Selection details.
   - New **Your details / Client details** card: name, email, phone, reference, service, current status.
   - Consultant card. Staff also see assignment and "served by" here.
2. **Progress (and next steps)**
   - Timeline and next step.
   - Visa workflow, visa record and offer letter.
   - Staff: the progress controls.
3. **Documents**
   - Checklist with uploads and reviews.
4. **Payments and invoices**
   - Invoices and payments.
   - Staff: payments recorded before the platform.
5. **Contracts and agreements**
6. **Appointments and updates**
   - Updates and appointments.
   - Staff: internal discussion.
7. **Final collection, refunds and other services**
   - Final collection, after-completion dates, refund, reapplication and change requests.
   - Staff: paper refund form.
8. **History** (staff only)
   - Stage and status history and the activity log.

Existing anchors (`#invoices`, `#contract`, `#final`, `#visa-flow`, `#after-completion`, …) are unchanged, so every notification link still opens the right place.

### Dashboards
- **Staff (admin, Finance, consultant):** new **Waiting for you** panel listing every queue with work in it, with the same counts as the menu and one click to each.
- **Client:** new **Quick actions**: open my application, upload documents, payments and balance, contact support.

### Fit and readability
- A global rule lets portal grid columns shrink to the screen. Wide tables now scroll inside their own box instead of widening the page. This fixed every overflow the review found.
- Summary-card values wrap instead of overflowing.

## Tests
- **New `menus.spec.ts`:** every role's menu has its groups, keeps its own items, never shows another role's items, has no duplicate links, and marks the current page.
- **`responsive.spec.ts`:**
  - every page in every role's menu fits the screen on phone, tablet and desktop;
  - the application page has its sections and a working "On this page" bar.
- **Full suite** (all existing workflow tests) passing.
