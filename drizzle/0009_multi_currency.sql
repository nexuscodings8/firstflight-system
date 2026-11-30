CREATE TABLE "currencies" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"currency" text NOT NULL,
	"rate" numeric(18, 6) NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"note" text,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "exchange_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "rwf_amount" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "original_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "original_currency" text;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "exchange_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "original_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "original_currency" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "exchange_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "rate_id" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "rwf_amount" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "invoice_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "invoice_rate_id" text;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD COLUMN "rate_locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "original_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "original_currency" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "exchange_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "rate_id" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "rwf_amount" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "invoice_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "rate_applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "currencies" ADD CONSTRAINT "currencies_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exchange_rates_lookup" ON "exchange_rates" USING btree ("currency","effective_from");--> statement-breakpoint
-- Supported currencies: RWF (the accounting currency) plus those already used on invoices. Rates are NOT
-- invented here: Finance or an administrator sets them under Accounting → Exchange rates.
INSERT INTO currencies (code, name) VALUES ('RWF', 'Rwandan franc'), ('USD', 'US dollar'), ('EUR', 'Euro'), ('GBP', 'Pound sterling') ON CONFLICT (code) DO NOTHING;--> statement-breakpoint
INSERT INTO currencies (code, name) SELECT DISTINCT currency, currency FROM invoices ON CONFLICT (code) DO NOTHING;--> statement-breakpoint
-- Existing payments keep their amounts: what was paid = what was credited, in the invoice currency. RWF
-- payments already have their RWF value; foreign ones get theirs when Finance applies the historical rate.
UPDATE payments p SET original_amount = p.amount, original_currency = i.currency FROM invoices i WHERE i.id = p.invoice_id AND p.original_amount IS NULL;--> statement-breakpoint
UPDATE payments SET exchange_rate = 1, invoice_rate = 1, rwf_amount = amount, rate_applied_at = paid_at WHERE original_currency = 'RWF' AND rwf_amount IS NULL;--> statement-breakpoint
UPDATE payment_submissions s SET original_amount = s.amount, original_currency = i.currency FROM invoices i WHERE i.id = s.invoice_id AND s.original_amount IS NULL;--> statement-breakpoint
UPDATE expenses SET exchange_rate = 1, rwf_amount = amount WHERE currency = 'RWF' AND rwf_amount IS NULL;--> statement-breakpoint
-- Rates are history: never updated or deleted.
CREATE OR REPLACE FUNCTION exchange_rates_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Exchange rates are kept as history: add a new rate with its effective date instead'; END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER exchange_rates_no_change BEFORE UPDATE OR DELETE ON exchange_rates FOR EACH ROW EXECUTE FUNCTION exchange_rates_immutable();--> statement-breakpoint
-- A confirmed payment's amounts and rate snapshot never change (they can be filled in once if they were missing).
CREATE OR REPLACE FUNCTION payments_fx_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
     OR (OLD.original_amount IS NOT NULL AND NEW.original_amount IS DISTINCT FROM OLD.original_amount)
     OR (OLD.original_currency IS NOT NULL AND NEW.original_currency IS DISTINCT FROM OLD.original_currency)
     OR (OLD.exchange_rate IS NOT NULL AND NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate)
     OR (OLD.rwf_amount IS NOT NULL AND NEW.rwf_amount IS DISTINCT FROM OLD.rwf_amount) THEN
    RAISE EXCEPTION 'A confirmed payment keeps its original amount, currency, rate and RWF value; record a correction instead';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER payments_fx_no_change BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION payments_fx_fixed();
