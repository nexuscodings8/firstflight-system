DROP INDEX "commissions_one_per_service";--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "payment_id" text;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "invoice_id" text;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "trigger_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "trigger_currency" text;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "payment_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "accrued_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "legacy_paid" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_key" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_name" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_mime" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "updated_by_id" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_one_per_instalment" ON "commissions" USING btree ("application_id","invoice_id") WHERE kind = 'INSTALMENT' and status not in ('CANCELLED', 'REVERSED');--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_one_per_service" ON "commissions" USING btree ("application_id") WHERE kind = 'SERVICE' and status not in ('CANCELLED', 'REVERSED');--> statement-breakpoint
-- Commissions recorded before accrual accounting: what was already paid was booked as an expense when paid.
UPDATE commissions SET legacy_paid = paid_amount;
