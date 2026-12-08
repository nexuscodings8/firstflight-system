// FIRST FLIGHT BEST TRAVEL SOLUTION LTD: one shared database for the website and every portal.
// Each record has a unique id; links between departments are real foreign keys.
import { relations, sql } from "drizzle-orm";
import {
  boolean, check, datetime, decimal, index, int, json, longtext, mysqlEnum, mysqlTable, uniqueIndex, varchar,
} from "drizzle-orm/mysql-core";

// MariaDB keeps enum values on each column (PostgreSQL had named enum types). The values stay the same.
function enumType<const T extends readonly [string, ...string[]]>(values: T) {
  return Object.assign((column: string) => mysqlEnum(column, values as unknown as [T[number], ...T[number][]]), { enumValues: values });
}

// Ids are time-ordered UUIDs (version 7): InnoDB stores rows in primary-key order, so this keeps new rows in the
// order they were created, as PostgreSQL returned them, wherever a query doesn't sort explicitly.
let lastMs = 0, seq = 0;
export function uuidv7() {
  let ms = Date.now();
  if (ms <= lastMs) { ms = lastMs; seq += 1; if (seq > 0xfff) { lastMs += 1; ms = lastMs; seq = 0; } } else { lastMs = ms; seq = 0; }
  const b = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | (seq >> 8); b[7] = seq & 0xff; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const id = () => varchar("id", { length: 36 }).primaryKey().$defaultFn(uuidv7);
const created = () => datetime("created_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`);
const updated = () => datetime("updated_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`).$onUpdate(() => new Date());

// ---------- enums ----------
export const role = enumType(["CLIENT", "CONSULTANT", "FINANCE", "ADMIN", "CONTENT_MANAGER"]);
export const publishStatus = enumType(["DRAFT", "PUBLISHED", "ARCHIVED"]);
export const employmentType = enumType(["FULL_TIME", "PART_TIME", "CONTRACT", "SEASONAL", "TEMPORARY"]);
export const payPeriod = enumType(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]);
export const availability = enumType(["OPEN", "CLOSING_SOON", "CLOSED", "FILLED"]);
export const studyLevel = enumType(["FOUNDATION", "CERTIFICATE", "DIPLOMA", "BACHELOR", "MASTER", "PHD", "LANGUAGE"]);
export const billingPeriod = enumType(["YEAR", "SEMESTER", "TERM", "MONTH", "FULL_PROGRAM"]);
export const reviewState = enumType(["CURRENT", "NEEDS_REVIEW"]);
export const serviceType = enumType(["WORK", "STUDY", "VISA"]);
export const stage = enumType(["SUBMITTED", "ELIGIBILITY_REVIEW", "INITIAL_PAYMENT", "DOCUMENT_SIGNING", "PROCESSING", "GETTING_OFFER", "VISA_PROCESSING", "FINAL_COLLECTION", "COMPLETED"]);
export const applicationStatus = enumType(["ACTIVE", "ON_HOLD", "COMPLETED", "NOT_ELIGIBLE", "UNSUCCESSFUL", "WITHDRAWN"]);
export const checklistState = enumType(["PENDING", "REQUESTED", "UPLOADED", "VERIFIED", "REJECTED"]);
export const updateVisibility = enumType(["CLIENT", "INTERNAL"]);
export const enquiryType = enumType(["PROGRAM_GUIDANCE", "VISA_CONSULTATION", "JOB_QUESTION", "GENERAL", "CHATBOT_HANDOFF", "FLIGHT_BOOKING"]);
export const enquiryStatus = enumType(["NEW", "IN_PROGRESS", "CLOSED"]);
export const invoiceStatus = enumType(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"]);
export const paymentMethod = enumType(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD", "LOAN"]);

// ---------- people and access ----------
export const users = mysqlTable("users", {
  id: id(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: longtext("name").notNull(),
  phone: longtext("phone"),
  passwordHash: longtext("password_hash").notNull(),
  role: role("role").notNull().default("CLIENT"),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false), // set for temporary passwords
  // When the account owner first chose their own password (registration, activation link or reset). Null for a
  // client registered by staff who hasn't activated their portal account yet.
  activatedAt: datetime("activated_at", { mode: "date", fsp: 3 }),
  employeeNumber: varchar("employee_number", { length: 255 }).unique(), // staff and admin only: FF-EMP-0001…, generated, never changes
  jobTitle: longtext("job_title"), department: longtext("department"), joinedOn: datetime("joined_on", { mode: "date", fsp: 3 }), // staff card details (set by an admin)
  photoKey: longtext("photo_key"), photoName: longtext("photo_name"), photoMime: longtext("photo_mime"),
  createdAt: created(),
  updatedAt: updated(),
});

// The cookie holds a random token; only its SHA-256 hash is stored here.
export const sessions = mysqlTable("sessions", {
  id: varchar("id", { length: 255 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
  // Last sign of the person using the portal (page opened, click, typing…). After 10 minutes without one, the
  // session ends. Background refreshes don't count.
  lastSeenAt: datetime("last_seen_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  createdAt: created(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

// ---------- catalogue: places ----------
export const continents = mysqlTable("continents", {
  id: id(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  sortOrder: int("sort_order").notNull().default(0),
});

export const countries = mysqlTable("countries", {
  id: id(),
  name: longtext("name").notNull(),
  isoCode: varchar("iso_code", { length: 255 }).notNull().unique(), // ISO 3166-1 alpha-2, same codes as the locations API
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  continentId: varchar("continent_id", { length: 36 }).references(() => continents.id),
  workDestination: boolean("work_destination").notNull().default(false),
  studyDestination: boolean("study_destination").notNull().default(false),
  blurb: longtext("blurb"),
  status: publishStatus("status").notNull().default("PUBLISHED"),
  sortOrder: int("sort_order").notNull().default(0),
});

// ---------- catalogue: work abroad ----------
export const jobCategories = mysqlTable("job_categories", {
  id: id(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
});

export const jobs = mysqlTable("jobs", {
  id: id(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  title: longtext("title").notNull(),
  countryId: varchar("country_id", { length: 36 }).notNull().references(() => countries.id),
  location: longtext("location").notNull(),
  categoryId: varchar("category_id", { length: 36 }).notNull().references(() => jobCategories.id),
  employmentType: employmentType("employment_type").notNull(),
  summary: longtext("summary").notNull(),
  description: longtext("description").notNull(),
  eligibility: longtext("eligibility").notNull(),
  benefits: longtext("benefits").notNull(),
  salaryMin: decimal("salary_min", { precision: 12, scale: 2 }),
  salaryMax: decimal("salary_max", { precision: 12, scale: 2 }),
  salaryCurrency: varchar("salary_currency", { length: 255 }).notNull().default("USD"),
  salaryPeriod: payPeriod("salary_period").notNull().default("MONTH"),
  deadline: datetime("deadline", { mode: "date", fsp: 3 }),
  availability: availability("availability").notNull().default("OPEN"),
  status: publishStatus("status").notNull().default("DRAFT"),
  featured: boolean("featured").notNull().default(false),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("jobs_country_status_idx").on(t.countryId, t.status), index("jobs_category_idx").on(t.categoryId)]);

// ---------- catalogue: study abroad ----------
export const universities = mysqlTable("universities", {
  id: id(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  name: longtext("name").notNull(),
  countryId: varchar("country_id", { length: 36 }).notNull().references(() => countries.id),
  city: longtext("city").notNull(),
  website: longtext("website"),
  description: longtext("description").notNull(),
  status: publishStatus("status").notNull().default("PUBLISHED"),
}, (t) => [index("universities_country_idx").on(t.countryId)]);

export const programs = mysqlTable("programs", {
  id: id(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  universityId: varchar("university_id", { length: 36 }).notNull().references(() => universities.id),
  name: longtext("name").notNull(),
  level: studyLevel("level").notNull(),
  intakes: json("intakes").$type<string[]>().notNull().default([]),
  duration: longtext("duration").notNull(),
  admission: longtext("admission").notNull(),
  language: longtext("language").notNull(),
  tuitionAmount: decimal("tuition_amount", { precision: 12, scale: 2 }),
  tuitionCurrency: varchar("tuition_currency", { length: 255 }).notNull().default("USD"),
  billingPeriod: billingPeriod("billing_period").notNull().default("YEAR"),
  deadline: datetime("deadline", { mode: "date", fsp: 3 }),
  availability: availability("availability").notNull().default("OPEN"),
  status: publishStatus("status").notNull().default("DRAFT"),
  featured: boolean("featured").notNull().default(false),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("programs_university_status_idx").on(t.universityId, t.status)]);

// ---------- catalogue: visa processing ----------
export const visaCategories = mysqlTable("visa_categories", {
  id: id(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  sortOrder: int("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  // Visa processing configuration (Admin → Visa services). Copied onto each new application, so later changes
  // never alter applications already in progress.
  description: longtext("description"),
  appointmentRequirement: varchar("appointment_requirement", { length: 255 }).notNull().default("REQUIRED"), // REQUIRED | OPTIONAL | NOT_REQUIRED
  biometricsRequirement: varchar("biometrics_requirement", { length: 255 }).notNull().default("REQUIRED"),
  processingNotes: longtext("processing_notes"),
  outcomes: json("outcomes").$type<VisaOutcome[]>().notNull().default([{ label: "Approved", result: "APPROVED" }, { label: "Rejected", result: "REJECTED" }]),
});
export type VisaOutcome = { label: string; result: "APPROVED" | "REJECTED" | "WITHDRAWN" | "OTHER" };
export type VisaFormField = { key: string; label: string; type: "text" | "textarea" | "date" | "select" | "yesno" | "file"; required: boolean; options?: string[]; help?: string };

// Application forms Admin issues for a visa category, for one destination (or every destination when null).
// The most specific active form is sent to the client once their documents are validated.
export const visaForms = mysqlTable("visa_forms", {
  id: id(),
  categoryId: varchar("category_id", { length: 36 }).notNull().references(() => visaCategories.id),
  destinationIso: varchar("destination_iso", { length: 255 }),
  title: longtext("title").notNull(),
  instructions: longtext("instructions"),
  fields: json("fields").$type<VisaFormField[]>().notNull(),
  templateKey: longtext("template_key"), templateName: longtext("template_name"), templateMime: longtext("template_mime"), // official form to download (optional)
  version: int("version").notNull().default(1),
  active: boolean("active").notNull().default(true),
  updatedById: varchar("updated_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("visa_forms_lookup").on(t.categoryId, t.destinationIso)]);

// Source-backed guidance kept by staff. Matching picks the most specific published entry for the
// destination + purpose (nationality, residence, city). Missing, stale or flagged entries route to a consultation.
export const visaGuidance = mysqlTable("visa_guidance", {
  id: id(),
  destinationIso: varchar("destination_iso", { length: 255 }).notNull(),
  destinationCity: longtext("destination_city"), // null: whole country
  categoryId: varchar("category_id", { length: 36 }).notNull().references(() => visaCategories.id),
  nationalityIso: longtext("nationality_iso"), // null: any passport
  residenceIso: longtext("residence_iso"), // null: any country of residence
  title: longtext("title").notNull(),
  summary: longtext("summary").notNull(),
  processingTime: longtext("processing_time"),
  feeNote: longtext("fee_note"),
  localGuidance: longtext("local_guidance"), // e.g. where to submit biometrics in this city
  sourceName: longtext("source_name").notNull(),
  sourceUrl: longtext("source_url").notNull(),
  lastCheckedAt: datetime("last_checked_at", { mode: "date", fsp: 3 }).notNull(),
  reviewState: reviewState("review_state").notNull().default("CURRENT"),
  status: publishStatus("status").notNull().default("DRAFT"),
  updatedById: varchar("updated_by_id", { length: 36 }).references(() => users.id),
  updatedAt: updated(),
}, (t) => [index("visa_guidance_lookup_idx").on(t.destinationIso, t.categoryId, t.status)]);

// Document checklist templates shared by jobs, programs and visa guidance.
export const requirementItems = mysqlTable("requirement_items", {
  id: id(),
  label: longtext("label").notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  note: longtext("note"),
  sortOrder: int("sort_order").notNull().default(0),
  jobId: varchar("job_id", { length: 36 }).references(() => jobs.id, { onDelete: "cascade" }),
  programId: varchar("program_id", { length: 36 }).references(() => programs.id, { onDelete: "cascade" }),
  visaGuidanceId: varchar("visa_guidance_id", { length: 36 }).references(() => visaGuidance.id, { onDelete: "cascade" }),
});

// ---------- applications and enquiries ----------
export const applications = mysqlTable("applications", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // FF-WA-2026-0001
  service: serviceType("service").notNull(),
  clientId: varchar("client_id", { length: 36 }).notNull().references(() => users.id),
  consultantId: varchar("consultant_id", { length: 36 }).references(() => users.id),
  servedById: varchar("served_by_id", { length: 36 }).references(() => users.id), // the consultant credited with serving the client (commission)
  jobId: varchar("job_id", { length: 36 }).references(() => jobs.id),
  programId: varchar("program_id", { length: 36 }).references(() => programs.id),
  visaGuidanceId: varchar("visa_guidance_id", { length: 36 }).references(() => visaGuidance.id),
  selection: json("selection").notNull(), // snapshot of the client's choice at submission
  clientNote: longtext("client_note"),
  feePlan: json("fee_plan"), // agreed service fee and instalments, copied from the fee rule when applied (never changes afterwards)
  feePlanHistory: json("fee_plan_history"), // earlier agreed plans, kept when an approved amendment changes the fee
  previousApplicationId: varchar("previous_application_id", { length: 255 }), // set when this is an approved reapplication
  origin: varchar("origin", { length: 255 }).notNull().default("ONLINE"), // ONLINE | STAFF | EXISTING (a client served manually before the platform)
  originalStartDate: datetime("original_start_date", { mode: "date", fsp: 3 }), // existing clients: when the service really began
  importedStageReachedAt: datetime("imported_stage_reached_at", { mode: "date", fsp: 3 }), // existing clients: when they reached the recorded stage
  importNote: longtext("import_note"),
  completedAt: datetime("completed_at", { mode: "date", fsp: 3 }), // when the application was completed; starts refund/reapplication waiting periods
  finalCollectionMode: longtext("final_collection_mode"), // OFFICE | REMOTE: the client's choice at Final collection
  finalCollectionChosenAt: datetime("final_collection_chosen_at", { mode: "date", fsp: 3 }),
  holdReason: longtext("hold_reason"), // ON_HOLD: why processing is suspended (REFUND_PENDING)
  heldAt: datetime("held_at", { mode: "date", fsp: 3 }),
  closedReason: longtext("closed_reason"), // e.g. REFUND_ACCEPTED: the remaining process is permanently disabled
  contractSignMode: longtext("contract_sign_mode"), // ONLINE | OFFICE: how the client chose to sign the contract
  contractSignModeAt: datetime("contract_sign_mode_at", { mode: "date", fsp: 3 }),
  stage: stage("stage").notNull().default("SUBMITTED"),
  status: applicationStatus("status").notNull().default("ACTIVE"),
  // Visa applications made since the dedicated visa workflow: REQUEST | DOCUMENTS | FORM_COMPLETED | APPOINTMENT |
  // EMBASSY | DECISION. Null for work/study applications and for visa applications made before it.
  visaStage: longtext("visa_stage"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("applications_client_idx").on(t.clientId), index("applications_consultant_idx").on(t.consultantId), index("applications_status_stage_idx").on(t.status, t.stage),
  // One current outcome: the Completed stage only with the Completed status (never with active, on hold or stopped),
  // and a completion date only while completed. Earlier states live in the activity history.
  check("applications_completed_stage_status", sql`(${t.stage} = 'COMPLETED') = (${t.status} = 'COMPLETED')`),
  check("applications_completed_date", sql`(${t.status} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`)]);

export const checklistItems = mysqlTable("checklist_items", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  label: longtext("label").notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  state: checklistState("state").notNull().default("PENDING"),
  note: longtext("note"), // consultant's request or rejection reason, shown to the client
  requestedById: varchar("requested_by_id", { length: 36 }).references(() => users.id),
  reviewedById: varchar("reviewed_by_id", { length: 36 }).references(() => users.id),
  reviewedAt: datetime("reviewed_at", { mode: "date", fsp: 3 }),
  sortOrder: int("sort_order").notNull().default(0),
  updatedAt: updated(),
}, (t) => [index("checklist_application_idx").on(t.applicationId)]);

// One per visa-workflow application: the category's requirements as they were when the client applied, and the
// appointment, embassy submission and decision records.
export const visaCases = mysqlTable("visa_cases", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().unique().references(() => applications.id, { onDelete: "cascade" }),
  categoryId: varchar("category_id", { length: 36 }).references(() => visaCategories.id),
  categoryName: longtext("category_name").notNull(),
  destinationIso: longtext("destination_iso").notNull(),
  destinationName: longtext("destination_name").notNull(),
  appointmentRequirement: longtext("appointment_requirement").notNull(),
  biometricsRequirement: longtext("biometrics_requirement").notNull(),
  processingNotes: longtext("processing_notes"),
  outcomes: json("outcomes").$type<VisaOutcome[]>().notNull(),
  appointmentStatus: varchar("appointment_status", { length: 255 }).notNull().default("PENDING"), // PENDING | SCHEDULED | COMPLETED | NOT_REQUIRED
  appointmentAt: datetime("appointment_at", { mode: "date", fsp: 3 }),
  appointmentLocation: longtext("appointment_location"),
  appointmentInstructions: longtext("appointment_instructions"),
  appointmentCompletedAt: datetime("appointment_completed_at", { mode: "date", fsp: 3 }),
  biometricsStatus: varchar("biometrics_status", { length: 255 }).notNull().default("PENDING"), // PENDING | COMPLETED | NOT_REQUIRED
  biometricsCompletedAt: datetime("biometrics_completed_at", { mode: "date", fsp: 3 }),
  notRequiredReason: longtext("not_required_reason"),
  embassySubmittedAt: datetime("embassy_submitted_at", { mode: "date", fsp: 3 }),
  embassyName: longtext("embassy_name"),
  embassyReference: longtext("embassy_reference"),
  embassyNote: longtext("embassy_note"),
  decisionOutcome: longtext("decision_outcome"),
  decisionResult: longtext("decision_result"),
  decisionAt: datetime("decision_at", { mode: "date", fsp: 3 }),
  decisionNote: longtext("decision_note"),
  createdAt: created(),
  updatedAt: updated(),
});

// The visa form sent to the client (a copy of the form as it was when issued) and the client's answers.
export const visaFormResponses = mysqlTable("visa_form_responses", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().unique().references(() => applications.id, { onDelete: "cascade" }),
  formId: varchar("form_id", { length: 36 }).notNull().references(() => visaForms.id),
  formVersion: int("form_version").notNull(),
  title: longtext("title").notNull(),
  instructions: longtext("instructions"),
  fields: json("fields").$type<VisaFormField[]>().notNull(),
  templateKey: longtext("template_key"), templateName: longtext("template_name"), templateMime: longtext("template_mime"),
  answers: json("answers").$type<Record<string, string>>().notNull().default({}),
  files: json("files").$type<Record<string, { key: string; name: string; mime: string }>>().notNull().default({}),
  status: varchar("status", { length: 255 }).notNull().default("ISSUED"), // ISSUED | SUBMITTED | CORRECTION
  correctionNote: longtext("correction_note"),
  issuedById: varchar("issued_by_id", { length: 36 }).references(() => users.id), // null: issued automatically on document validation
  issuedAt: datetime("issued_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  submittedAt: datetime("submitted_at", { mode: "date", fsp: 3 }),
  reviewedById: varchar("reviewed_by_id", { length: 36 }).references(() => users.id),
  reviewedAt: datetime("reviewed_at", { mode: "date", fsp: 3 }),
});

export const documents = mysqlTable("documents", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  checklistItemId: varchar("checklist_item_id", { length: 36 }).references(() => checklistItems.id, { onDelete: "set null" }),
  uploadedById: varchar("uploaded_by_id", { length: 36 }).notNull().references(() => users.id),
  fileName: longtext("file_name").notNull(),
  mimeType: longtext("mime_type").notNull(),
  size: int("size").notNull(),
  storageKey: varchar("storage_key", { length: 255 }).notNull().unique(), // opaque key; never a public URL
  createdAt: created(),
}, (t) => [index("documents_application_idx").on(t.applicationId)]);

export const applicationUpdates = mysqlTable("application_updates", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  authorId: varchar("author_id", { length: 36 }).notNull().references(() => users.id),
  body: longtext("body").notNull(),
  visibility: updateVisibility("visibility").notNull().default("CLIENT"),
  createdAt: created(),
}, (t) => [index("updates_application_idx").on(t.applicationId)]);

export const enquiries = mysqlTable("enquiries", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(),
  type: enquiryType("type").notNull(),
  name: longtext("name").notNull(),
  email: longtext("email").notNull(),
  phone: longtext("phone"),
  message: longtext("message").notNull(),
  context: json("context"), // carried selections: program, university, visa inputs, page
  clientId: varchar("client_id", { length: 36 }).references(() => users.id),
  assignedToId: varchar("assigned_to_id", { length: 36 }).references(() => users.id),
  status: enquiryStatus("status").notNull().default("NEW"),
  resolution: longtext("resolution"), // staff summary of the answer given
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("enquiries_status_idx").on(t.status)]);

// ---------- finance ----------
export const invoices = mysqlTable("invoices", {
  id: id(),
  number: varchar("number", { length: 255 }).notNull().unique(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id),
  description: longtext("description").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 255 }).notNull().default("USD"),
  dueDate: datetime("due_date", { mode: "date", fsp: 3 }),
  status: invoiceStatus("status").notNull().default("ISSUED"),
  sentAt: datetime("sent_at", { mode: "date", fsp: 3 }), // last time Finance sent it to the client
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
}, (t) => [index("invoices_application_idx").on(t.applicationId)]);

export const payments = mysqlTable("payments", {
  id: id(),
  invoiceId: varchar("invoice_id", { length: 36 }).notNull().references(() => invoices.id),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  method: paymentMethod("method").notNull(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // bank / mobile money reference: blocks duplicates
  receiptNumber: varchar("receipt_number", { length: 255 }).notNull().unique(),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull(),
  note: longtext("note"),
  loanFunded: boolean("loan_funded").notNull().default(false),
  loanProvider: longtext("loan_provider"),
  receiptSentAt: datetime("receipt_sent_at", { mode: "date", fsp: 3 }),
  historical: boolean("historical").notNull().default(false), // paid before the platform, validated by Finance
  // Multi-currency: what the client actually paid, the rate applied, and the RWF value used by the books.
  // "amount" above is what it counts for on the invoice (invoice currency). Fixed once set (database rule).
  originalAmount: decimal("original_amount", { precision: 14, scale: 2 }),
  originalCurrency: longtext("original_currency"),
  exchangeRate: decimal("exchange_rate", { precision: 18, scale: 6 }), // RWF per 1 unit of the original currency
  rateId: varchar("rate_id", { length: 255 }),
  rwfAmount: decimal("rwf_amount", { precision: 16, scale: 2 }),
  invoiceRate: decimal("invoice_rate", { precision: 18, scale: 6 }), // RWF per 1 unit of the invoice currency (cross rate)
  rateAppliedAt: datetime("rate_applied_at", { mode: "date", fsp: 3 }),
  rateNote: longtext("rate_note"), // a rate set by Finance (no recorded rate for the payment date), with the reason
  recordedById: varchar("recorded_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
}, (t) => [index("payments_invoice_idx").on(t.invoiceId)]);

// Service fees: Finance/Admin set them per service, optionally narrowed to a country, job, university,
// program or visa purpose. The most specific active rule is offered when a fee plan is applied to an application.
export const feeRules = mysqlTable("fee_rules", {
  id: id(),
  name: longtext("name").notNull(),
  service: serviceType("service").notNull(),
  countryId: varchar("country_id", { length: 36 }).references(() => countries.id),
  jobId: varchar("job_id", { length: 36 }).references(() => jobs.id),
  universityId: varchar("university_id", { length: 36 }).references(() => universities.id),
  programId: varchar("program_id", { length: 36 }).references(() => programs.id),
  visaCategoryId: varchar("visa_category_id", { length: 36 }).references(() => visaCategories.id),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: longtext("currency").notNull(),
  installments: json("installments").notNull(), // [{ label, percent, dueDays, stage? }]
  active: boolean("active").notNull().default(true),
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("fee_rules_service_idx").on(t.service, t.active)]);

// Refunds work in two steps: the client asks, Finance/Admin approve the request, then the client fills in
// the refund form (how to be paid) and Finance pays or declines it.
export const refundStatus = enumType(["REQUESTED", "FORM_OPEN", "FORM_SUBMITTED", "PAID", "DECLINED"]);
export const refundRequests = mysqlTable("refund_requests", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // RF-2026-0001
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id),
  invoiceId: varchar("invoice_id", { length: 36 }).references(() => invoices.id),
  clientId: varchar("client_id", { length: 36 }).notNull().references(() => users.id),
  reason: longtext("reason").notNull(),
  status: refundStatus("status").notNull().default("REQUESTED"), // legacy two-step status, kept for old rows
  state: varchar("state", { length: 255 }).notNull().default("SUBMITTED"), // SUBMITTED → CONSULTANT_REVIEW → FINANCE_REVIEW → ADMIN_APPROVAL → APPROVED → PROCESSING → COMPLETED, or REJECTED
  kind: varchar("kind", { length: 255 }).notNull().default("REFUND"), // REFUND | REAPPLICATION
  amountPaid: decimal("amount_paid", { precision: 12, scale: 2 }),
  paymentReference: longtext("payment_reference"),
  declarationName: longtext("declaration_name"), // typed signature
  source: varchar("source", { length: 255 }).notNull().default("ONLINE"), // ONLINE | PAPER (scanned form uploaded by staff)
  formKey: longtext("form_key"), formName: longtext("form_name"), // uploaded paper form or supporting document
  consultantNote: longtext("consultant_note"), consultantReviewedById: varchar("consultant_reviewed_by_id", { length: 36 }).references(() => users.id),
  financeNote: longtext("finance_note"), amountApproved: decimal("amount_approved", { precision: 12, scale: 2 }), financeReviewedById: varchar("finance_reviewed_by_id", { length: 36 }).references(() => users.id),
  adminNote: longtext("admin_note"), adminDecidedById: varchar("admin_decided_by_id", { length: 36 }).references(() => users.id),
  reapplyMode: longtext("reapply_mode"), // CONTINUE | NEW, decided when a reapplication is approved
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  decisionNote: longtext("decision_note"),
  decidedById: varchar("decided_by_id", { length: 36 }).references(() => users.id),
  // refund form (step 2)
  amountRequested: decimal("amount_requested", { precision: 12, scale: 2 }),
  currency: longtext("currency"),
  payoutMethod: paymentMethod("payout_method"),
  accountName: longtext("account_name"),
  accountDetails: longtext("account_details"), // bank name and account, or mobile money number
  formSubmittedAt: datetime("form_submitted_at", { mode: "date", fsp: 3 }),
  // payout
  paidAmount: decimal("paid_amount", { precision: 12, scale: 2 }),
  paidReference: longtext("paid_reference"),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }),
  processedById: varchar("processed_by_id", { length: 36 }).references(() => users.id),
  // controlled refund process (REFUND kind)
  holdStage: longtext("hold_stage"), // the stage the application was at when the request suspended it
  initialDecisionNote: longtext("initial_decision_note"), initialDecidedById: varchar("initial_decided_by_id", { length: 36 }).references(() => users.id), initialDecidedAt: datetime("initial_decided_at", { mode: "date", fsp: 3 }),
  signedFormKey: longtext("signed_form_key"), signedFormName: longtext("signed_form_name"), // the refund form the client signed and uploaded
  supportingDocs: json("supporting_docs").$type<{ key: string; name: string; mime: string; at: string }[]>(),
  formReviewNote: longtext("form_review_note"), formReviewedById: varchar("form_reviewed_by_id", { length: 36 }).references(() => users.id), formReviewedAt: datetime("form_reviewed_at", { mode: "date", fsp: 3 }),
  deductions: json("deductions").$type<{ reason: string; amount: string }[]>(),
  totalDeductions: decimal("total_deductions", { precision: 12, scale: 2 }),
  finalAmount: decimal("final_amount", { precision: 12, scale: 2 }),
  paymentSchedule: json("payment_schedule").$type<{ amount: string; dueDate: string; paidAt?: string; reference?: string; method?: string; recordedById?: string; rate?: string; rwf?: string }[]>(),
  receiptNumber: longtext("receipt_number"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("refunds_application_idx").on(t.applicationId), index("refunds_status_idx").on(t.status)]);

// A client asks to change something about their application; the consultant or an admin decides.
export const amendmentStatus = enumType(["REQUESTED", "APPROVED", "DECLINED"]);
export const amendmentRequests = mysqlTable("amendment_requests", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id),
  clientId: varchar("client_id", { length: 36 }).notNull().references(() => users.id),
  kind: longtext("kind").notNull(), // CHANGE_LISTING | CHANGE_DETAILS | CHANGE_DATES | OTHER
  details: longtext("details").notNull(),
  status: amendmentStatus("status").notNull().default("REQUESTED"),
  // Formal amendments created by staff (source STAFF) go through approval and client signature.
  source: varchar("source", { length: 255 }).notNull().default("CLIENT"), // CLIENT (change request) | STAFF (formal amendment)
  state: longtext("state"), // STAFF only: PENDING_APPROVAL → AWAITING_SIGNATURE → SIGNED, or REJECTED
  reason: longtext("reason"),
  contractId: varchar("contract_id", { length: 255 }), // the agreement being amended
  newFeeAmount: decimal("new_fee_amount", { precision: 12, scale: 2 }),
  attachmentKey: longtext("attachment_key"), attachmentName: longtext("attachment_name"),
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  approvedById: varchar("approved_by_id", { length: 36 }).references(() => users.id),
  approvedAt: datetime("approved_at", { mode: "date", fsp: 3 }),
  signedContractId: varchar("signed_contract_id", { length: 255 }),
  decisionNote: longtext("decision_note"),
  decidedById: varchar("decided_by_id", { length: 36 }).references(() => users.id),
  decidedAt: datetime("decided_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("amendments_application_idx").on(t.applicationId)]);

// ---------- upgrade: permissions, assignments, settings, contracts, appointments, payments, messaging ----------

// Which services (WORK, STUDY, VISA, FLIGHT) each consultant may handle. No row = no access.
export const consultantServices = mysqlTable("consultant_services", {
  userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  service: varchar("service", { length: 255 }).notNull(),
  grantedById: varchar("granted_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
}, (t) => [uniqueIndex("consultant_services_unique").on(t.userId, t.service)]);

// A consultant asks to serve an unassigned application; an admin approves or rejects.
export const assignmentRequests = mysqlTable("assignment_requests", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  consultantId: varchar("consultant_id", { length: 36 }).notNull().references(() => users.id),
  status: varchar("status", { length: 255 }).notNull().default("PENDING"), // PENDING | APPROVED | REJECTED | WITHDRAWN
  note: longtext("note"),
  decidedById: varchar("decided_by_id", { length: 36 }).references(() => users.id),
  decidedAt: datetime("decided_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("assignment_requests_app_idx").on(t.applicationId), index("assignment_requests_status_idx").on(t.status)]);

// Every change of consultant on an application.
export const assignmentHistory = mysqlTable("assignment_history", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  fromConsultantId: varchar("from_consultant_id", { length: 36 }).references(() => users.id),
  toConsultantId: varchar("to_consultant_id", { length: 36 }).references(() => users.id),
  kind: longtext("kind").notNull(), // ASSIGNED | REASSIGNED | UNASSIGNED | REQUEST_APPROVED
  reason: longtext("reason"),
  changedById: varchar("changed_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
}, (t) => [index("assignment_history_app_idx").on(t.applicationId)]);

// Account activation and password links. Only a hash of the token is stored.
export const accountTokens = mysqlTable("account_tokens", {
  id: id(),
  userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 255 }).notNull().unique(),
  purpose: longtext("purpose").notNull(), // ACTIVATE
  expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
  usedAt: datetime("used_at", { mode: "date", fsp: 3 }),
  supersededAt: datetime("superseded_at", { mode: "date", fsp: 3 }), // replaced by a newer link (usedAt is set too, so it no longer works)
  // Activation emails: whether the link reached the client's email (SENT | FAILED | SKIPPED), to whom and when.
  emailStatus: longtext("email_status"), emailError: longtext("email_error"), emailTo: longtext("email_to"), emailedAt: datetime("emailed_at", { mode: "date", fsp: 3 }),
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
});

// Company settings edited by admins: office details, refund policies per service.
export const settings = mysqlTable("settings", {
  key: varchar("key", { length: 255 }).primaryKey(),
  value: json("value").notNull(),
  updatedById: varchar("updated_by_id", { length: 36 }).references(() => users.id),
  updatedAt: updated(),
});

// Contract wording per service. Editing creates a new version; signed contracts keep the text they were shown.
export const contractTemplates = mysqlTable("contract_templates", {
  id: id(),
  service: varchar("service", { length: 255 }).notNull(), // WORK | STUDY | VISA
  version: int("version").notNull(),
  title: longtext("title").notNull(),
  body: longtext("body").notNull(),
  active: boolean("active").notNull().default(true),
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
}, (t) => [uniqueIndex("contract_templates_version").on(t.service, t.version)]);

// Signed agreements and amendments: online (typed signature) or uploaded scans of paper copies.
export const contracts = mysqlTable("contracts", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 255 }).notNull().default("CONTRACT"), // CONTRACT | AMENDMENT
  method: longtext("method").notNull(), // ONLINE | UPLOADED
  templateId: varchar("template_id", { length: 36 }).references(() => contractTemplates.id),
  version: int("version"),
  title: longtext("title").notNull(),
  body: longtext("body"), // exact text the client signed (online)
  signedName: longtext("signed_name"),
  signedAt: datetime("signed_at", { mode: "date", fsp: 3 }).notNull(),
  signedById: varchar("signed_by_id", { length: 36 }).references(() => users.id), // the client (online)
  signedIp: longtext("signed_ip"),
  signedUserAgent: longtext("signed_user_agent"),
  storageKey: longtext("storage_key").notNull(), // PDF (generated or uploaded scan)
  fileName: longtext("file_name").notNull(),
  mimeType: longtext("mime_type").notNull(),
  uploadedById: varchar("uploaded_by_id", { length: 36 }).references(() => users.id),
  amendmentId: varchar("amendment_id", { length: 255 }),
  supersedesId: varchar("supersedes_id", { length: 255 }),
  description: longtext("description"), // manual uploads: what this copy is
  supersededAt: datetime("superseded_at", { mode: "date", fsp: 3 }), // set when a newer upload replaces this one
  createdAt: created(),
}, (t) => [index("contracts_application_idx").on(t.applicationId)]);

// Office visit invitations from consultants.
export const appointments = mysqlTable("appointments", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  consultantId: varchar("consultant_id", { length: 36 }).notNull().references(() => users.id),
  reason: longtext("reason").notNull(),
  startsAt: datetime("starts_at", { mode: "date", fsp: 3 }).notNull(),
  expectedStage: longtext("expected_stage"),
  remoteAllowed: boolean("remote_allowed").notNull().default(false),
  office: json("office").notNull(), // address, maps link and phone at the time of the invitation
  status: varchar("status", { length: 255 }).notNull().default("PENDING"), // PENDING | ACCEPTED | DECLINED | REMOTE | COMPLETED
  clientNote: longtext("client_note"),
  respondedAt: datetime("responded_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("appointments_application_idx").on(t.applicationId)]);

// Payments reported by clients (with proof) or prepared by Finance, waiting for Finance approval.
export const paymentSubmissions = mysqlTable("payment_submissions", {
  id: id(),
  // Null for a consultant's entry not yet tied to an invoice (the instalment isn't invoiced yet, or none chosen).
  invoiceId: varchar("invoice_id", { length: 36 }).references(() => invoices.id),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id),
  submittedById: varchar("submitted_by_id", { length: 36 }).notNull().references(() => users.id),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  method: paymentMethod("method").notNull(),
  reference: longtext("reference").notNull(),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull(),
  proofKey: longtext("proof_key"), proofName: longtext("proof_name"), proofMime: longtext("proof_mime"),
  loanFunded: boolean("loan_funded").notNull().default(false),
  loanProvider: longtext("loan_provider"),
  loanDocKey: longtext("loan_doc_key"), loanDocName: longtext("loan_doc_name"),
  status: varchar("status", { length: 255 }).notNull().default("PENDING"), // PENDING | APPROVED | REJECTED
  clientNote: longtext("client_note"),
  internalNote: longtext("internal_note"),
  rejectionReason: longtext("rejection_reason"),
  reviewedById: varchar("reviewed_by_id", { length: 36 }).references(() => users.id),
  reviewedAt: datetime("reviewed_at", { mode: "date", fsp: 3 }),
  paymentId: varchar("payment_id", { length: 36 }).references(() => payments.id),
  // The currency the client paid in, and the rates locked when they confirmed (applied when Finance approves).
  originalAmount: decimal("original_amount", { precision: 14, scale: 2 }),
  originalCurrency: longtext("original_currency"),
  exchangeRate: decimal("exchange_rate", { precision: 18, scale: 6 }),
  rateId: varchar("rate_id", { length: 255 }),
  rwfAmount: decimal("rwf_amount", { precision: 16, scale: 2 }),
  invoiceRate: decimal("invoice_rate", { precision: 18, scale: 6 }),
  invoiceRateId: varchar("invoice_rate_id", { length: 255 }),
  rateLockedAt: datetime("rate_locked_at", { mode: "date", fsp: 3 }),
  // Consultant payment entry: a payment an existing client made, recorded by their consultant and counted only once
  // Finance or an administrator approves it. Status may also be CORRECTION (sent back to the consultant).
  source: varchar("source", { length: 255 }).notNull().default("CLIENT"), // CLIENT | CONSULTANT
  submissionRef: varchar("submission_ref", { length: 255 }).unique(), // PS-YYYY-NNNN
  instalmentIndex: int("instalment_index"),
  consultantNote: longtext("consultant_note"),
  correctionNote: longtext("correction_note"),
  rateNote: longtext("rate_note"), // why Finance used a rate other than the recorded rate for the payment date
  history: json("history").$type<{ at: string; by: string; action: string; note?: string | null; changes?: Record<string, [unknown, unknown]> }[]>().notNull().default([]),
  createdAt: created(),
}, (t) => [index("payment_submissions_status_idx").on(t.status), index("payment_submissions_invoice_idx").on(t.invoiceId)]);

// Staff conversations: direct messages, groups, application threads and Finance/Admin-only rooms.
export const conversations = mysqlTable("conversations", {
  id: id(),
  kind: longtext("kind").notNull(), // DIRECT | GROUP | APPLICATION
  title: longtext("title"),
  applicationId: varchar("application_id", { length: 36 }).references(() => applications.id, { onDelete: "cascade" }),
  financePrivate: boolean("finance_private").notNull().default(false), // only Finance and Admin, ever
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  lastMessageAt: datetime("last_message_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  createdAt: created(),
}, (t) => [index("conversations_application_idx").on(t.applicationId)]);

export const conversationMembers = mysqlTable("conversation_members", {
  conversationId: varchar("conversation_id", { length: 36 }).notNull().references(() => conversations.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  lastReadAt: datetime("last_read_at", { mode: "date", fsp: 3 }),
  following: boolean("following").notNull().default(false), // notified of every new message (members of direct and group chats always are)
  createdAt: created(),
}, (t) => [uniqueIndex("conversation_members_unique").on(t.conversationId, t.userId)]);

export const messages = mysqlTable("messages", {
  id: id(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull().references(() => conversations.id, { onDelete: "cascade" }),
  authorId: varchar("author_id", { length: 36 }).notNull().references(() => users.id),
  body: longtext("body").notNull(),
  mentions: json("mentions"), // user ids mentioned or tagged as concerned
  parentId: varchar("parent_id", { length: 255 }), // reply to another message in the same conversation
  createdAt: created(),
}, (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)]);

// ---------- offer letters, visas and documents from before the platform ----------
export const caseFiles = mysqlTable("case_files", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 255 }).notNull(), // OFFER_LETTER | VISA | CONTRACT_SCAN | PAYMENT_EVIDENCE | OTHER
  title: longtext("title").notNull(),
  note: longtext("note"), // staff description / internal note
  issuedOn: datetime("issued_on", { mode: "date", fsp: 3 }), // date on the document (offer date, visa grant date)
  historical: boolean("historical").notNull().default(false), // brought in when registering an existing client
  storageKey: longtext("storage_key").notNull(),
  fileName: longtext("file_name").notNull(),
  mimeType: longtext("mime_type").notNull(),
  uploadedById: varchar("uploaded_by_id", { length: 36 }).notNull().references(() => users.id),
  clientViewedAt: datetime("client_viewed_at", { mode: "date", fsp: 3 }),
  // Final collection documents: category, status and version history (a replacement points at the file it replaces).
  category: longtext("category"),
  status: longtext("status"), // UPLOADED | AVAILABLE | VIEWED | CORRECTION_REQUIRED | UPDATED
  correctionNote: longtext("correction_note"),
  replacesId: varchar("replaces_id", { length: 255 }),
  supersededAt: datetime("superseded_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("case_files_app_idx").on(t.applicationId, t.kind)]);

// The consultant's estimate of when the visa will be received. Every update is kept; the latest is shown.
// An estimate never marks the visa as received.
export const visaEstimates = mysqlTable("visa_estimates", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  expectedDate: longtext("expected_date").notNull(), // YYYY-MM-DD, Kigali time
  expectedTime: longtext("expected_time"), // HH:MM, optional
  note: longtext("note"),
  setById: varchar("set_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
}, (t) => [index("visa_estimates_app_idx").on(t.applicationId, t.createdAt)]);

// Payments made before the platform: recorded by staff, counted only once Finance validates them.
export const historicalPayments = mysqlTable("historical_payments", {
  id: id(),
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: longtext("currency").notNull(),
  method: paymentMethod("method").notNull(),
  reference: longtext("reference").notNull(),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull(),
  evidenceFileId: varchar("evidence_file_id", { length: 36 }).references(() => caseFiles.id),
  status: varchar("status", { length: 255 }).notNull().default("PENDING"), // PENDING | VALIDATED | REJECTED
  note: longtext("note"),
  decisionNote: longtext("decision_note"),
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  validatedById: varchar("validated_by_id", { length: 36 }).references(() => users.id),
  validatedAt: datetime("validated_at", { mode: "date", fsp: 3 }),
  paymentId: varchar("payment_id", { length: 36 }).references(() => payments.id),
  createdAt: created(),
}, (t) => [index("historical_payments_app_idx").on(t.applicationId)]);

// Loan-based payment of the third and final instalment (only for schedules with exactly three instalments).
export const loanRequests = mysqlTable("loan_requests", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // LN-2026-0001
  applicationId: varchar("application_id", { length: 36 }).notNull().references(() => applications.id, { onDelete: "cascade" }),
  invoiceId: varchar("invoice_id", { length: 36 }).notNull().references(() => invoices.id),
  installmentIndex: int("installment_index").notNull(), // always 2 (the third instalment), checked on the server
  clientId: varchar("client_id", { length: 36 }).notNull().references(() => users.id),
  provider: longtext("provider").notNull(),
  amountRequested: decimal("amount_requested", { precision: 12, scale: 2 }).notNull(),
  details: longtext("details").notNull(),
  docKey: longtext("doc_key"), docName: longtext("doc_name"), docMime: longtext("doc_mime"),
  status: varchar("status", { length: 255 }).notNull().default("PENDING_REVIEW"), // PENDING_REVIEW | APPROVED | REJECTED
  approvedAmount: decimal("approved_amount", { precision: 12, scale: 2 }),
  approvedProvider: longtext("approved_provider"),
  conditions: longtext("conditions"),
  internalNote: longtext("internal_note"),
  decisionNote: longtext("decision_note"),
  decidedById: varchar("decided_by_id", { length: 36 }).references(() => users.id),
  decidedAt: datetime("decided_at", { mode: "date", fsp: 3 }),
  paymentId: varchar("payment_id", { length: 36 }).references(() => payments.id),
  createdAt: created(),
}, (t) => [index("loan_requests_app_idx").on(t.applicationId), index("loan_requests_status_idx").on(t.status)]);

// ---------- activity and notifications ----------
export const activities = mysqlTable("activities", {
  id: id(),
  actorId: varchar("actor_id", { length: 36 }).references(() => users.id),
  action: longtext("action").notNull(), // application.submitted, document.requested, payment.recorded, ...
  entityType: longtext("entity_type").notNull(),
  entityId: varchar("entity_id", { length: 255 }).notNull(),
  applicationId: varchar("application_id", { length: 36 }).references(() => applications.id, { onDelete: "set null" }),
  summary: longtext("summary").notNull(),
  changes: json("changes"),
  createdAt: created(),
}, (t) => [index("activities_application_idx").on(t.applicationId), index("activities_created_idx").on(t.createdAt)]);

export const notifications = mysqlTable("notifications", {
  id: id(),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "cascade" }), // a person...
  role: role("role"), // ...or a whole department
  title: longtext("title").notNull(),
  body: longtext("body").notNull(),
  link: longtext("link"),
  section: longtext("section"), // where it's shown in context: payments, contracts, offer, visa, final, appointments, refunds, reapplication, messages, …
  applicationId: varchar("application_id", { length: 255 }),
  kind: longtext("kind"), // AWAITING_ASSIGNMENT | NEW_CLIENT_AVAILABLE | …: lets the system resolve a notice when its cause is gone
  resolvedAt: datetime("resolved_at", { mode: "date", fsp: 3 }), // no longer relevant: hidden from lists and counts
  readAt: datetime("read_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("notifications_user_idx").on(t.userId, t.readAt), index("notifications_role_idx").on(t.role, t.readAt)]);

// Attempt counters for sign-in, password reset, registration and public forms (keys are SHA-256 fingerprints, so
// no email or address is stored here). Kept in the database so every server process and restart shares them.
export const rateLimits = mysqlTable("rate_limits", {
  key: varchar("k", { length: 64 }).primaryKey(),
  count: int("n").notNull(),
  resetAt: datetime("reset_at", { mode: "date", fsp: 3 }).notNull(),
}, (t) => [index("rate_limits_reset_idx").on(t.resetAt)]);

// Every email the system tries to send. SKIPPED means email is not connected yet (no RESEND_API_KEY).
// SENT = accepted by the mail server (the system can't see into the recipient's inbox); SENDING = in progress.
export const emailStatus = enumType(["SENT", "FAILED", "SKIPPED", "SENDING"]);
export const emailDepartment = enumType(["GENERAL", "FINANCE", "ADMIN"]);
export type EmailAttachmentRef = { kind: "INVOICE" | "RECEIPT" | "UPLOAD"; id: string; name: string; mime?: string };
export const emailLog = mysqlTable("email_log", {
  id: id(),
  toEmail: longtext("to_email").notNull(),
  subject: longtext("subject").notNull(),
  status: emailStatus("status").notNull(),
  error: longtext("error"),
  body: longtext("body"), // the message as sent, with secure link tokens removed
  // Departmental emails (older rows: empty, meaning the general sender).
  department: emailDepartment("department"),
  fromEmail: longtext("from_email"),
  replyTo: longtext("reply_to"),
  clientId: varchar("client_id", { length: 36 }).references(() => users.id),
  sentById: varchar("sent_by_id", { length: 36 }).references(() => users.id),
  attachments: json("attachments").$type<EmailAttachmentRef[]>(),
  messageId: longtext("message_id"), // the mail server's id for the message
  idempotencyKey: varchar("idempotency_key", { length: 64 }).unique(), // one send per form submission
  sentAt: datetime("sent_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
}, (t) => [index("email_log_created_idx").on(t.createdAt), index("email_log_client_idx").on(t.clientId, t.createdAt), index("email_log_department_idx").on(t.department, t.createdAt)]);

// ---------- website content ----------
export const promotions = mysqlTable("promotions", {
  id: id(),
  title: longtext("title").notNull(),
  body: longtext("body").notNull(),
  ctaLabel: longtext("cta_label").notNull(),
  ctaUrl: longtext("cta_url").notNull(),
  startsAt: datetime("starts_at", { mode: "date", fsp: 3 }).notNull(),
  expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
  status: publishStatus("status").notNull().default("DRAFT"), // PUBLISHED = active
  // Promotional ads (the animated banner under the navigation bar).
  imageKey: longtext("image_key"), imageName: longtext("image_name"), imageMime: longtext("image_mime"),
  sortOrder: int("sort_order").notNull().default(0),
  updatedById: varchar("updated_by_id", { length: 36 }).references(() => users.id),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }),
  createdAt: created(),
});

export const portfolioEntries = mysqlTable("portfolio_entries", {
  id: id(),
  title: longtext("title").notNull(),
  summary: longtext("summary").notNull(),
  year: int("year"),
  status: publishStatus("status").notNull().default("DRAFT"),
  sortOrder: int("sort_order").notNull().default(0),
});

export const testimonials = mysqlTable("testimonials", {
  id: id(),
  clientName: longtext("client_name").notNull(),
  service: serviceType("service").notNull(),
  quote: longtext("quote").notNull(),
  consentGiven: boolean("consent_given").notNull().default(false),
  status: publishStatus("status").notNull().default("DRAFT"),
  createdAt: created(),
});

export const newsPosts = mysqlTable("news_posts", {
  id: id(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  title: longtext("title").notNull(),
  excerpt: longtext("excerpt").notNull(),
  body: longtext("body").notNull(),
  publishedAt: datetime("published_at", { mode: "date", fsp: 3 }),
  status: publishStatus("status").notNull().default("DRAFT"),
});

export const whatsappContacts = mysqlTable("whatsapp_contacts", {
  id: id(),
  name: longtext("name").notNull(),
  department: longtext("department").notNull(),
  number: longtext("number").notNull(), // international digits only, e.g. 250792881863
  active: boolean("active").notNull().default(true),
  sortOrder: int("sort_order").notNull().default(0),
});

// Running counters for readable references (FF-WA-2026-0001, INV-2026-0001, RC-2026-0001).
export const counters = mysqlTable("counters", {
  key: varchar("key", { length: 255 }).primaryKey(),
  value: int("value").notNull().default(0),
}, (t) => [uniqueIndex("counters_key_idx").on(t.key)]);

// Named locks held until the end of a transaction (PostgreSQL advisory locks on MariaDB): one row per name,
// locked with SELECT … FOR UPDATE, so two payments with the same reference can't be recorded at once.
export const appLocks = mysqlTable("app_locks", {
  name: varchar("name", { length: 255 }).primaryKey(),
});

// ---------- relations (for typed nested queries) ----------
export const usersRelations = relations(users, ({ many }) => ({
  applications: many(applications, { relationName: "client" }),
  assigned: many(applications, { relationName: "consultant" }),
}));
export const continentsRelations = relations(continents, ({ many }) => ({ countries: many(countries) }));
export const countriesRelations = relations(countries, ({ one, many }) => ({
  continent: one(continents, { fields: [countries.continentId], references: [continents.id] }),
  jobs: many(jobs),
  universities: many(universities),
}));
export const jobCategoriesRelations = relations(jobCategories, ({ many }) => ({ jobs: many(jobs) }));
export const jobsRelations = relations(jobs, ({ one, many }) => ({
  country: one(countries, { fields: [jobs.countryId], references: [countries.id] }),
  category: one(jobCategories, { fields: [jobs.categoryId], references: [jobCategories.id] }),
  requirements: many(requirementItems),
}));
export const universitiesRelations = relations(universities, ({ one, many }) => ({
  country: one(countries, { fields: [universities.countryId], references: [countries.id] }),
  programs: many(programs),
}));
export const programsRelations = relations(programs, ({ one, many }) => ({
  university: one(universities, { fields: [programs.universityId], references: [universities.id] }),
  requirements: many(requirementItems),
}));
export const visaCategoriesRelations = relations(visaCategories, ({ many }) => ({ guidance: many(visaGuidance), forms: many(visaForms) }));
export const visaGuidanceRelations = relations(visaGuidance, ({ one, many }) => ({
  category: one(visaCategories, { fields: [visaGuidance.categoryId], references: [visaCategories.id] }),
  requirements: many(requirementItems),
}));
export const requirementItemsRelations = relations(requirementItems, ({ one }) => ({
  job: one(jobs, { fields: [requirementItems.jobId], references: [jobs.id] }),
  program: one(programs, { fields: [requirementItems.programId], references: [programs.id] }),
  visaGuidance: one(visaGuidance, { fields: [requirementItems.visaGuidanceId], references: [visaGuidance.id] }),
}));
export const applicationsRelations = relations(applications, ({ one, many }) => ({
  client: one(users, { fields: [applications.clientId], references: [users.id], relationName: "client" }),
  consultant: one(users, { fields: [applications.consultantId], references: [users.id], relationName: "consultant" }),
  servedBy: one(users, { fields: [applications.servedById], references: [users.id], relationName: "servedBy" }),
  job: one(jobs, { fields: [applications.jobId], references: [jobs.id] }),
  program: one(programs, { fields: [applications.programId], references: [programs.id] }),
  visaGuidance: one(visaGuidance, { fields: [applications.visaGuidanceId], references: [visaGuidance.id] }),
  checklist: many(checklistItems),
  documents: many(documents),
  updates: many(applicationUpdates),
  invoices: many(invoices),
  refunds: many(refundRequests),
  amendments: many(amendmentRequests),
  contracts: many(contracts),
  appointments: many(appointments),
  assignmentRequests: many(assignmentRequests),
  paymentSubmissions: many(paymentSubmissions),
  caseFiles: many(caseFiles),
  visaEstimates: many(visaEstimates),
  historicalPayments: many(historicalPayments),
  loanRequests: many(loanRequests),
  visaCase: one(visaCases, { fields: [applications.id], references: [visaCases.applicationId] }),
  visaForm: one(visaFormResponses, { fields: [applications.id], references: [visaFormResponses.applicationId] }),
}));
export const visaCasesRelations = relations(visaCases, ({ one }) => ({ application: one(applications, { fields: [visaCases.applicationId], references: [applications.id] }) }));
export const visaFormResponsesRelations = relations(visaFormResponses, ({ one }) => ({
  application: one(applications, { fields: [visaFormResponses.applicationId], references: [applications.id] }),
  reviewedBy: one(users, { fields: [visaFormResponses.reviewedById], references: [users.id], relationName: "visaFormReviewer" }),
}));
export const visaFormsRelations = relations(visaForms, ({ one }) => ({
  category: one(visaCategories, { fields: [visaForms.categoryId], references: [visaCategories.id] }),
  updatedBy: one(users, { fields: [visaForms.updatedById], references: [users.id], relationName: "visaFormEditor" }),
}));
export const checklistItemsRelations = relations(checklistItems, ({ one, many }) => ({
  application: one(applications, { fields: [checklistItems.applicationId], references: [applications.id] }),
  reviewedBy: one(users, { fields: [checklistItems.reviewedById], references: [users.id] }),
  documents: many(documents),
}));
export const documentsRelations = relations(documents, ({ one }) => ({
  application: one(applications, { fields: [documents.applicationId], references: [applications.id] }),
  checklistItem: one(checklistItems, { fields: [documents.checklistItemId], references: [checklistItems.id] }),
}));
export const applicationUpdatesRelations = relations(applicationUpdates, ({ one }) => ({
  application: one(applications, { fields: [applicationUpdates.applicationId], references: [applications.id] }),
  author: one(users, { fields: [applicationUpdates.authorId], references: [users.id] }),
}));
export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  application: one(applications, { fields: [invoices.applicationId], references: [applications.id] }),
  payments: many(payments),
}));
export const refundRequestsRelations = relations(refundRequests, ({ one }) => ({
  application: one(applications, { fields: [refundRequests.applicationId], references: [applications.id] }),
  invoice: one(invoices, { fields: [refundRequests.invoiceId], references: [invoices.id] }),
  client: one(users, { fields: [refundRequests.clientId], references: [users.id] }),
  initialDecidedBy: one(users, { fields: [refundRequests.initialDecidedById], references: [users.id] }),
  formReviewedBy: one(users, { fields: [refundRequests.formReviewedById], references: [users.id] }),
}));
export const amendmentRequestsRelations = relations(amendmentRequests, ({ one }) => ({
  application: one(applications, { fields: [amendmentRequests.applicationId], references: [applications.id] }),
  client: one(users, { fields: [amendmentRequests.clientId], references: [users.id] }),
}));
export const paymentsRelations = relations(payments, ({ one }) => ({
  invoice: one(invoices, { fields: [payments.invoiceId], references: [invoices.id] }),
  recordedBy: one(users, { fields: [payments.recordedById], references: [users.id] }),
}));
export const enquiriesRelations = relations(enquiries, ({ one }) => ({
  assignedTo: one(users, { fields: [enquiries.assignedToId], references: [users.id] }),
  client: one(users, { fields: [enquiries.clientId], references: [users.id] }),
}));
export const activitiesRelations = relations(activities, ({ one }) => ({
  actor: one(users, { fields: [activities.actorId], references: [users.id] }),
  application: one(applications, { fields: [activities.applicationId], references: [applications.id] }),
}));

export const assignmentRequestsRelations = relations(assignmentRequests, ({ one }) => ({
  application: one(applications, { fields: [assignmentRequests.applicationId], references: [applications.id] }),
  consultant: one(users, { fields: [assignmentRequests.consultantId], references: [users.id] }),
}));
export const assignmentHistoryRelations = relations(assignmentHistory, ({ one }) => ({
  from: one(users, { fields: [assignmentHistory.fromConsultantId], references: [users.id], relationName: "history_from" }),
  to: one(users, { fields: [assignmentHistory.toConsultantId], references: [users.id], relationName: "history_to" }),
  changedBy: one(users, { fields: [assignmentHistory.changedById], references: [users.id], relationName: "history_by" }),
  application: one(applications, { fields: [assignmentHistory.applicationId], references: [applications.id] }),
}));
export const contractsRelations = relations(contracts, ({ one }) => ({
  application: one(applications, { fields: [contracts.applicationId], references: [applications.id] }),
  uploadedBy: one(users, { fields: [contracts.uploadedById], references: [users.id] }),
}));
export const appointmentsRelations = relations(appointments, ({ one }) => ({
  application: one(applications, { fields: [appointments.applicationId], references: [applications.id] }),
  consultant: one(users, { fields: [appointments.consultantId], references: [users.id] }),
}));
export const paymentSubmissionsRelations = relations(paymentSubmissions, ({ one }) => ({
  invoice: one(invoices, { fields: [paymentSubmissions.invoiceId], references: [invoices.id] }),
  application: one(applications, { fields: [paymentSubmissions.applicationId], references: [applications.id] }),
  submittedBy: one(users, { fields: [paymentSubmissions.submittedById], references: [users.id], relationName: "submission_by" }),
  reviewedBy: one(users, { fields: [paymentSubmissions.reviewedById], references: [users.id], relationName: "submission_reviewer" }),
}));
export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  application: one(applications, { fields: [conversations.applicationId], references: [applications.id] }),
  members: many(conversationMembers),
  messages: many(messages),
}));
export const conversationMembersRelations = relations(conversationMembers, ({ one }) => ({
  conversation: one(conversations, { fields: [conversationMembers.conversationId], references: [conversations.id] }),
  user: one(users, { fields: [conversationMembers.userId], references: [users.id] }),
}));
export const visaEstimatesRelations = relations(visaEstimates, ({ one }) => ({
  application: one(applications, { fields: [visaEstimates.applicationId], references: [applications.id] }),
  setBy: one(users, { fields: [visaEstimates.setById], references: [users.id] }),
}));
export const caseFilesRelations = relations(caseFiles, ({ one }) => ({
  application: one(applications, { fields: [caseFiles.applicationId], references: [applications.id] }),
  uploadedBy: one(users, { fields: [caseFiles.uploadedById], references: [users.id] }),
}));
export const historicalPaymentsRelations = relations(historicalPayments, ({ one }) => ({
  application: one(applications, { fields: [historicalPayments.applicationId], references: [applications.id] }),
  evidence: one(caseFiles, { fields: [historicalPayments.evidenceFileId], references: [caseFiles.id] }),
  createdBy: one(users, { fields: [historicalPayments.createdById], references: [users.id] }),
}));
export const loanRequestsRelations = relations(loanRequests, ({ one }) => ({
  application: one(applications, { fields: [loanRequests.applicationId], references: [applications.id] }),
  invoice: one(invoices, { fields: [loanRequests.invoiceId], references: [invoices.id] }),
  client: one(users, { fields: [loanRequests.clientId], references: [users.id] }),
}));
export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
  author: one(users, { fields: [messages.authorId], references: [users.id] }),
}));

// ---------- consultant commissions ----------
// One SERVICE commission per completed application (a partial unique index keeps it that way unless the earlier
// one was cancelled). ADJUSTMENT rows are authorised additions (+) or deductions (−). Payments are allocated to
// the records they settle, so every record knows how much of it is paid.
export const commissions = mysqlTable("commissions", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(),
  kind: longtext("kind").notNull(), // SERVICE | ADJUSTMENT
  consultantId: varchar("consultant_id", { length: 36 }).notNull().references(() => users.id),
  clientId: varchar("client_id", { length: 36 }).references(() => users.id),
  applicationId: varchar("application_id", { length: 36 }).references(() => applications.id),
  service: serviceType("service"),
  earnedOn: datetime("earned_on", { mode: "date", fsp: 3 }).notNull(), // completion date (service) or adjustment date
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(), // signed for adjustments
  currency: varchar("currency", { length: 255 }).notNull().default("RWF"),
  status: longtext("status").notNull(), // PENDING | EARNED | APPROVED | PARTIALLY_PAID | PAID | ADJUSTED | CANCELLED
  paidAmount: decimal("paid_amount", { precision: 14, scale: 2 }).notNull().default("0"),
  reason: longtext("reason"), // adjustments, corrections
  relatedId: varchar("related_id", { length: 255 }), // an adjustment may relate to a service commission
  adjusted: boolean("adjusted").notNull().default(false), // amount or consultant corrected after creation
  verifiedById: varchar("verified_by_id", { length: 36 }).references(() => users.id), verifiedAt: datetime("verified_at", { mode: "date", fsp: 3 }),
  approvedById: varchar("approved_by_id", { length: 36 }).references(() => users.id), approvedAt: datetime("approved_at", { mode: "date", fsp: 3 }),
  cancelledById: varchar("cancelled_by_id", { length: 36 }).references(() => users.id), cancelledAt: datetime("cancelled_at", { mode: "date", fsp: 3 }), cancelReason: longtext("cancel_reason"),
  // The approved payment that earned it (the client's initial instalment), with its amount and approval time.
  paymentId: varchar("payment_id", { length: 36 }).references(() => payments.id), invoiceId: varchar("invoice_id", { length: 36 }).references(() => invoices.id),
  triggerAmount: decimal("trigger_amount", { precision: 14, scale: 2 }), triggerCurrency: longtext("trigger_currency"), paymentApprovedAt: datetime("payment_approved_at", { mode: "date", fsp: 3 }),
  // Accrual accounting: amount currently booked as "Commissions payable"; legacyPaid = paid before accrual began.
  accruedAmount: decimal("accrued_amount", { precision: 14, scale: 2 }).notNull().default("0"),
  legacyPaid: decimal("legacy_paid", { precision: 14, scale: 2 }).notNull().default("0"),
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
  updatedAt: updated(),
  activeServiceKey: varchar("active_service_key", { length: 36 }).generatedAlwaysAs(sql`(case when kind = 'SERVICE' and status not in ('CANCELLED', 'REVERSED') then application_id end)`, { mode: "stored" }),
  activeInstalmentKey: varchar("active_instalment_key", { length: 80 }).generatedAlwaysAs(sql`(case when kind = 'INSTALMENT' and status not in ('CANCELLED', 'REVERSED') then concat(application_id, ':', coalesce(invoice_id, '')) end)`, { mode: "stored" }),
}, (t) => [
  index("commissions_consultant_idx").on(t.consultantId),
  // One active commission per application (SERVICE) and per application instalment (INSTALMENT). MariaDB has no
  // partial indexes: these keys are filled only for active rows (NULL otherwise), and NULLs never clash.
  uniqueIndex("commissions_one_per_instalment").on(t.activeInstalmentKey),
  uniqueIndex("commissions_one_per_service").on(t.activeServiceKey),
]);

export const commissionPayments = mysqlTable("commission_payments", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // CP-YYYY-NNNN
  consultantId: varchar("consultant_id", { length: 36 }).notNull().references(() => users.id),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 255 }).notNull().default("RWF"),
  method: paymentMethod("method").notNull(),
  paymentReference: longtext("payment_reference"), // bank or mobile money transaction reference
  paidOn: datetime("paid_on", { mode: "date", fsp: 3 }).notNull(),
  note: longtext("note"),
  balanceAfter: decimal("balance_after", { precision: 14, scale: 2 }).notNull(),
  recordedById: varchar("recorded_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
}, (t) => [index("commission_payments_consultant_idx").on(t.consultantId)]);

export const commissionAllocations = mysqlTable("commission_allocations", {
  id: id(),
  paymentId: varchar("payment_id", { length: 36 }).notNull().references(() => commissionPayments.id),
  commissionId: varchar("commission_id", { length: 36 }).notNull().references(() => commissions.id),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
}, (t) => [uniqueIndex("commission_allocations_unique").on(t.paymentId, t.commissionId)]);

export const commissionsRelations = relations(commissions, ({ one, many }) => ({
  consultant: one(users, { fields: [commissions.consultantId], references: [users.id], relationName: "commissionConsultant" }),
  client: one(users, { fields: [commissions.clientId], references: [users.id], relationName: "commissionClient" }),
  application: one(applications, { fields: [commissions.applicationId], references: [applications.id] }),
  createdBy: one(users, { fields: [commissions.createdById], references: [users.id], relationName: "commissionCreatedBy" }),
  allocations: many(commissionAllocations),
}));
export const commissionPaymentsRelations = relations(commissionPayments, ({ one, many }) => ({
  consultant: one(users, { fields: [commissionPayments.consultantId], references: [users.id], relationName: "commissionPaymentConsultant" }),
  recordedBy: one(users, { fields: [commissionPayments.recordedById], references: [users.id], relationName: "commissionPaymentRecorder" }),
  allocations: many(commissionAllocations),
}));
export const commissionAllocationsRelations = relations(commissionAllocations, ({ one }) => ({
  payment: one(commissionPayments, { fields: [commissionAllocations.paymentId], references: [commissionPayments.id] }),
  commission: one(commissions, { fields: [commissionAllocations.commissionId], references: [commissions.id] }),
}));

// ---------- employee identification cards ----------
// One card per staff account (created by the database with the employee number). It shows the live profile;
// reissuing updates the issue date and version, so a printed card can be told apart from a newer one.
export const employeeCards = mysqlTable("employee_cards", {
  id: id(),
  userId: varchar("user_id", { length: 36 }).notNull().unique().references(() => users.id),
  version: int("version").notNull().default(1),
  issuedAt: datetime("issued_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  issuedById: varchar("issued_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
});
export const employeeCardsRelations = relations(employeeCards, ({ one }) => ({
  user: one(users, { fields: [employeeCards.userId], references: [users.id], relationName: "cardUser" }),
  issuedBy: one(users, { fields: [employeeCards.issuedById], references: [users.id], relationName: "cardIssuer" }),
}));

// ---------- accounting (double entry) ----------
// Chart of accounts. Journal entries are created by verified business events (payments, refund payouts,
// commission payments, expenses) or by approved adjustments, never typed in freely. Posted entries and lines
// can't be changed or deleted (database triggers); a correction is a new, approved reversal/adjustment entry.
export const accountType = enumType(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]);
export const ledgerAccounts = mysqlTable("ledger_accounts", {
  id: id(),
  code: varchar("code", { length: 255 }).notNull().unique(),
  name: longtext("name").notNull(),
  type: accountType("type").notNull(),
  contra: boolean("contra").notNull().default(false), // e.g. refunds: an income account with a debit balance
  cash: boolean("cash").notNull().default(false), // counts as cash for the cash flow statement
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const journalEntries = mysqlTable("journal_entries", {
  id: id(),
  number: varchar("number", { length: 255 }).notNull().unique(), // JE-YYYY-NNNN
  entryDate: datetime("entry_date", { mode: "date", fsp: 3 }).notNull(),
  description: longtext("description").notNull(),
  currency: longtext("currency").notNull(),
  sourceType: varchar("source_type", { length: 255 }).notNull(), // CLIENT_PAYMENT | REFUND_PAYOUT | COMMISSION_PAYMENT | EXPENSE | ADJUSTMENT
  sourceId: varchar("source_id", { length: 255 }).notNull(),
  sourceRef: longtext("source_ref"), // receipt, refund, payment or adjustment reference shown to people
  applicationId: varchar("application_id", { length: 36 }).references(() => applications.id),
  clientId: varchar("client_id", { length: 36 }).references(() => users.id),
  invoiceId: varchar("invoice_id", { length: 36 }).references(() => invoices.id),
  recordedById: varchar("recorded_by_id", { length: 36 }).references(() => users.id), // the person whose action posted it
  process: longtext("process").notNull(), // what posted it, in words
  reversesId: varchar("reverses_id", { length: 255 }), // a reversal entry points to the entry it reverses
  reversedById: varchar("reversed_by_id", { length: 255 }), // set once, when an approved reversal is posted
  // Foreign-currency source: the original amount and the rate used to get the RWF lines.
  originalAmount: decimal("original_amount", { precision: 14, scale: 2 }),
  originalCurrency: longtext("original_currency"),
  exchangeRate: decimal("exchange_rate", { precision: 18, scale: 6 }),
  createdAt: created(),
}, (t) => [uniqueIndex("journal_one_per_source").on(t.sourceType, t.sourceId), index("journal_date_idx").on(t.entryDate)]);

export const journalLines = mysqlTable("journal_lines", {
  id: id(),
  entryId: varchar("entry_id", { length: 36 }).notNull().references(() => journalEntries.id),
  accountId: varchar("account_id", { length: 36 }).notNull().references(() => ledgerAccounts.id),
  debit: decimal("debit", { precision: 14, scale: 2 }).notNull().default("0"),
  credit: decimal("credit", { precision: 14, scale: 2 }).notNull().default("0"),
  memo: longtext("memo"),
}, (t) => [index("journal_lines_entry_idx").on(t.entryId), index("journal_lines_account_idx").on(t.accountId)]);

export const expenses = mysqlTable("expenses", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // EX-YYYY-NNNN
  spentOn: datetime("spent_on", { mode: "date", fsp: 3 }).notNull(),
  accountId: varchar("account_id", { length: 36 }).notNull().references(() => ledgerAccounts.id), // expense account
  paidFromId: varchar("paid_from_id", { length: 36 }).notNull().references(() => ledgerAccounts.id), // cash, bank or mobile money
  description: longtext("description").notNull(),
  supplier: longtext("supplier"),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
  currency: longtext("currency").notNull(),
  paymentReference: longtext("payment_reference"),
  exchangeRate: decimal("exchange_rate", { precision: 18, scale: 6 }), // RWF per 1 unit of the expense currency
  rwfAmount: decimal("rwf_amount", { precision: 16, scale: 2 }),
  receiptKey: longtext("receipt_key"), receiptName: longtext("receipt_name"), receiptMime: longtext("receipt_mime"),
  recordedById: varchar("recorded_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
});

// Control and adjustment records: proposed by one authorised person, approved by another, then posted.
export const accountingAdjustments = mysqlTable("accounting_adjustments", {
  id: id(),
  reference: varchar("reference", { length: 255 }).notNull().unique(), // ADJ-YYYY-NNNN
  kind: longtext("kind").notNull(), // CORRECTION | RECONCILIATION | REVERSAL | OTHER
  entryDate: datetime("entry_date", { mode: "date", fsp: 3 }).notNull(),
  description: longtext("description").notNull(),
  reason: longtext("reason").notNull(),
  currency: longtext("currency").notNull(),
  lines: json("lines").$type<{ accountId: string; debit: string; credit: string; memo?: string }[]>().notNull(),
  relatedEntryId: varchar("related_entry_id", { length: 36 }).references(() => journalEntries.id), // the entry corrected or reversed
  status: longtext("status").notNull(), // PENDING | APPROVED | REJECTED
  initiatedById: varchar("initiated_by_id", { length: 36 }).notNull().references(() => users.id),
  decidedById: varchar("decided_by_id", { length: 36 }).references(() => users.id),
  decidedAt: datetime("decided_at", { mode: "date", fsp: 3 }),
  decisionNote: longtext("decision_note"),
  journalEntryId: varchar("journal_entry_id", { length: 36 }).references(() => journalEntries.id), // the posted entry, once approved
  createdAt: created(),
});

export const reconciliations = mysqlTable("reconciliations", {
  id: id(),
  accountId: varchar("account_id", { length: 36 }).notNull().references(() => ledgerAccounts.id),
  currency: longtext("currency").notNull(),
  asOf: datetime("as_of", { mode: "date", fsp: 3 }).notNull(),
  statementBalance: decimal("statement_balance", { precision: 14, scale: 2 }).notNull(),
  systemBalance: decimal("system_balance", { precision: 14, scale: 2 }).notNull(),
  difference: decimal("difference", { precision: 14, scale: 2 }).notNull(),
  note: longtext("note"),
  adjustmentId: varchar("adjustment_id", { length: 36 }).references(() => accountingAdjustments.id),
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
});

export const journalEntriesRelations = relations(journalEntries, ({ one, many }) => ({
  lines: many(journalLines),
  recordedBy: one(users, { fields: [journalEntries.recordedById], references: [users.id], relationName: "journalRecorder" }),
  client: one(users, { fields: [journalEntries.clientId], references: [users.id], relationName: "journalClient" }),
  application: one(applications, { fields: [journalEntries.applicationId], references: [applications.id] }),
}));
export const journalLinesRelations = relations(journalLines, ({ one }) => ({
  entry: one(journalEntries, { fields: [journalLines.entryId], references: [journalEntries.id] }),
  account: one(ledgerAccounts, { fields: [journalLines.accountId], references: [ledgerAccounts.id] }),
}));
export const expensesRelations = relations(expenses, ({ one }) => ({
  account: one(ledgerAccounts, { fields: [expenses.accountId], references: [ledgerAccounts.id], relationName: "expenseAccount" }),
  paidFrom: one(ledgerAccounts, { fields: [expenses.paidFromId], references: [ledgerAccounts.id], relationName: "expensePaidFrom" }),
  recordedBy: one(users, { fields: [expenses.recordedById], references: [users.id], relationName: "expenseRecorder" }),
}));
export const accountingAdjustmentsRelations = relations(accountingAdjustments, ({ one }) => ({
  initiatedBy: one(users, { fields: [accountingAdjustments.initiatedById], references: [users.id], relationName: "adjInitiator" }),
  decidedBy: one(users, { fields: [accountingAdjustments.decidedById], references: [users.id], relationName: "adjDecider" }),
  journalEntry: one(journalEntries, { fields: [accountingAdjustments.journalEntryId], references: [journalEntries.id], relationName: "adjEntry" }),
  relatedEntry: one(journalEntries, { fields: [accountingAdjustments.relatedEntryId], references: [journalEntries.id], relationName: "adjRelated" }),
}));
export const reconciliationsRelations = relations(reconciliations, ({ one }) => ({
  account: one(ledgerAccounts, { fields: [reconciliations.accountId], references: [ledgerAccounts.id] }),
  createdBy: one(users, { fields: [reconciliations.createdById], references: [users.id], relationName: "reconCreator" }),
  adjustment: one(accountingAdjustments, { fields: [reconciliations.adjustmentId], references: [accountingAdjustments.id] }),
}));

// ---------- currencies and exchange rates (RWF is the accounting currency) ----------
export const currencies = mysqlTable("currencies", {
  code: varchar("code", { length: 255 }).primaryKey(), // ISO 4217
  name: longtext("name").notNull(),
  active: boolean("active").notNull().default(true),
  createdById: varchar("created_by_id", { length: 36 }).references(() => users.id),
  createdAt: created(),
});
// Every rate is a new row with the moment it takes effect: rates are never edited (database rule), so a
// payment's rate snapshot always matches the rate history.
export const exchangeRates = mysqlTable("exchange_rates", {
  id: id(),
  currency: varchar("currency", { length: 255 }).notNull().references(() => currencies.code),
  rate: decimal("rate", { precision: 18, scale: 6 }).notNull(), // RWF for 1 unit of the currency
  effectiveFrom: datetime("effective_from", { mode: "date", fsp: 3 }).notNull(),
  note: longtext("note"),
  createdById: varchar("created_by_id", { length: 36 }).notNull().references(() => users.id),
  createdAt: created(),
}, (t) => [index("exchange_rates_lookup").on(t.currency, t.effectiveFrom)]);
export const exchangeRatesRelations = relations(exchangeRates, ({ one }) => ({
  createdBy: one(users, { fields: [exchangeRates.createdById], references: [users.id], relationName: "rateCreator" }),
}));
