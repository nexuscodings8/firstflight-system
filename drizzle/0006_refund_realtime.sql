ALTER TYPE "public"."application_status" ADD VALUE 'ON_HOLD' BEFORE 'COMPLETED';--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "hold_reason" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "closed_reason" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "contract_sign_mode" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "contract_sign_mode_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "hold_stage" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "initial_decision_note" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "initial_decided_by_id" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "initial_decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "signed_form_key" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "signed_form_name" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "supporting_docs" jsonb;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "form_review_note" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "form_reviewed_by_id" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "form_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "deductions" jsonb;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "total_deductions" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "final_amount" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "payment_schedule" jsonb;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "receipt_number" text;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_initial_decided_by_id_users_id_fk" FOREIGN KEY ("initial_decided_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_form_reviewed_by_id_users_id_fk" FOREIGN KEY ("form_reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Open refunds from the old workflow join the new one: requests still being reviewed go to the initial review,
-- approved ones keep their approved amount as the final amount, payable in one part.
UPDATE "refund_requests" SET "state" = 'PENDING_INITIAL_REVIEW' WHERE "kind" = 'REFUND' AND "state" IN ('SUBMITTED', 'CONSULTANT_REVIEW', 'FINANCE_REVIEW', 'ADMIN_APPROVAL');--> statement-breakpoint
UPDATE "refund_requests" SET "state" = CASE WHEN "state" = 'APPROVED' THEN 'APPROVED_FOR_PAYMENT' ELSE "state" END,
  "final_amount" = "amount_approved", "total_deductions" = GREATEST(COALESCE("amount_paid", "amount_approved") - "amount_approved", 0), "deductions" = '[]'::jsonb,
  "payment_schedule" = jsonb_build_array(jsonb_build_object('amount', "amount_approved"::text, 'dueDate', to_char(now(), 'YYYY-MM-DD')))
  WHERE "kind" = 'REFUND' AND "state" IN ('APPROVED', 'PROCESSING') AND "amount_approved" IS NOT NULL;--> statement-breakpoint
-- Assignment notices: tag the existing ones so they can be resolved, and resolve those whose client is assigned.
UPDATE "notifications" SET "kind" = 'AWAITING_ASSIGNMENT' WHERE "title" = 'Application received' AND "body" LIKE '%will be assigned%';--> statement-breakpoint
UPDATE "notifications" SET "kind" = 'NEW_CLIENT_AVAILABLE' WHERE "title" IN ('New client available', 'New application to assign');--> statement-breakpoint
UPDATE "notifications" n SET "resolved_at" = now(), "read_at" = COALESCE(n."read_at", now()) FROM "applications" a
  WHERE n."kind" IN ('AWAITING_ASSIGNMENT', 'NEW_CLIENT_AVAILABLE') AND n."application_id" = a."id" AND (a."consultant_id" IS NOT NULL OR a."status" <> 'ACTIVE');
--> statement-breakpoint
-- Older "new client available" notices weren't linked to an application; the live Available clients notice replaces them.
UPDATE "notifications" SET "resolved_at" = now(), "read_at" = COALESCE("read_at", now()) WHERE "kind" = 'NEW_CLIENT_AVAILABLE' AND "application_id" IS NULL;
