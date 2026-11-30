CREATE TABLE "visa_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"category_id" text,
	"category_name" text NOT NULL,
	"destination_iso" text NOT NULL,
	"destination_name" text NOT NULL,
	"appointment_requirement" text NOT NULL,
	"biometrics_requirement" text NOT NULL,
	"processing_notes" text,
	"outcomes" jsonb NOT NULL,
	"appointment_status" text DEFAULT 'PENDING' NOT NULL,
	"appointment_at" timestamp with time zone,
	"appointment_location" text,
	"appointment_instructions" text,
	"appointment_completed_at" timestamp with time zone,
	"biometrics_status" text DEFAULT 'PENDING' NOT NULL,
	"biometrics_completed_at" timestamp with time zone,
	"not_required_reason" text,
	"embassy_submitted_at" timestamp with time zone,
	"embassy_name" text,
	"embassy_reference" text,
	"embassy_note" text,
	"decision_outcome" text,
	"decision_result" text,
	"decision_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visa_cases_application_id_unique" UNIQUE("application_id")
);
--> statement-breakpoint
CREATE TABLE "visa_form_responses" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"form_id" text NOT NULL,
	"form_version" integer NOT NULL,
	"title" text NOT NULL,
	"instructions" text,
	"fields" jsonb NOT NULL,
	"template_key" text,
	"template_name" text,
	"template_mime" text,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"files" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'ISSUED' NOT NULL,
	"correction_note" text,
	"issued_by_id" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by_id" text,
	"reviewed_at" timestamp with time zone,
	CONSTRAINT "visa_form_responses_application_id_unique" UNIQUE("application_id")
);
--> statement-breakpoint
CREATE TABLE "visa_forms" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"destination_iso" text,
	"title" text NOT NULL,
	"instructions" text,
	"fields" jsonb NOT NULL,
	"template_key" text,
	"template_name" text,
	"template_mime" text,
	"version" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_submissions" ALTER COLUMN "invoice_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "visa_stage" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "source" text DEFAULT 'CLIENT' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "submission_ref" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "instalment_index" integer;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "consultant_note" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "correction_note" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "rate_note" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "rate_note" text;--> statement-breakpoint
ALTER TABLE "visa_categories" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "visa_categories" ADD COLUMN "appointment_requirement" text DEFAULT 'REQUIRED' NOT NULL;--> statement-breakpoint
ALTER TABLE "visa_categories" ADD COLUMN "biometrics_requirement" text DEFAULT 'REQUIRED' NOT NULL;--> statement-breakpoint
ALTER TABLE "visa_categories" ADD COLUMN "processing_notes" text;--> statement-breakpoint
ALTER TABLE "visa_categories" ADD COLUMN "outcomes" jsonb DEFAULT '[{"label":"Approved","result":"APPROVED"},{"label":"Rejected","result":"REJECTED"}]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "visa_cases" ADD CONSTRAINT "visa_cases_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_cases" ADD CONSTRAINT "visa_cases_category_id_visa_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."visa_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_form_responses" ADD CONSTRAINT "visa_form_responses_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_form_responses" ADD CONSTRAINT "visa_form_responses_form_id_visa_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."visa_forms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_form_responses" ADD CONSTRAINT "visa_form_responses_issued_by_id_users_id_fk" FOREIGN KEY ("issued_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_form_responses" ADD CONSTRAINT "visa_form_responses_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_forms" ADD CONSTRAINT "visa_forms_category_id_visa_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."visa_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visa_forms" ADD CONSTRAINT "visa_forms_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "visa_forms_lookup" ON "visa_forms" USING btree ("category_id","destination_iso");--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_submission_ref_unique" UNIQUE("submission_ref");--> statement-breakpoint
-- Approved payments are permanent: a payment can't be deleted, and an approved submission can't change.
-- Corrections go through a reversal or adjustment.
CREATE OR REPLACE FUNCTION payments_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'An approved payment cannot be deleted; record a reversal or an adjustment instead'; END $$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS payments_keep ON payments;--> statement-breakpoint
CREATE TRIGGER payments_keep BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION payments_no_delete();--> statement-breakpoint
CREATE OR REPLACE FUNCTION submissions_approved_fixed() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'APPROVED' THEN RAISE EXCEPTION 'An approved payment submission cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'APPROVED' AND (to_jsonb(NEW) - 'history') IS DISTINCT FROM (to_jsonb(OLD) - 'history') THEN
    RAISE EXCEPTION 'An approved payment submission cannot be changed; record a reversal or an adjustment instead';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS payment_submissions_approved ON payment_submissions;--> statement-breakpoint
CREATE TRIGGER payment_submissions_approved BEFORE UPDATE OR DELETE ON payment_submissions FOR EACH ROW EXECUTE FUNCTION submissions_approved_fixed();
