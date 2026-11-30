CREATE TYPE "public"."account_type" AS ENUM('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');--> statement-breakpoint
CREATE TABLE "accounting_adjustments" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"entry_date" timestamp with time zone NOT NULL,
	"description" text NOT NULL,
	"reason" text NOT NULL,
	"currency" text NOT NULL,
	"lines" jsonb NOT NULL,
	"related_entry_id" text,
	"status" text NOT NULL,
	"initiated_by_id" text NOT NULL,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"journal_entry_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounting_adjustments_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "employee_cards" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_cards_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"spent_on" timestamp with time zone NOT NULL,
	"account_id" text NOT NULL,
	"paid_from_id" text NOT NULL,
	"description" text NOT NULL,
	"supplier" text,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text NOT NULL,
	"payment_reference" text,
	"receipt_key" text,
	"receipt_name" text,
	"receipt_mime" text,
	"recorded_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"entry_date" timestamp with time zone NOT NULL,
	"description" text NOT NULL,
	"currency" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"source_ref" text,
	"application_id" text,
	"client_id" text,
	"invoice_id" text,
	"recorded_by_id" text,
	"process" text NOT NULL,
	"reverses_id" text,
	"reversed_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_id" text NOT NULL,
	"account_id" text NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"memo" text
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" "account_type" NOT NULL,
	"contra" boolean DEFAULT false NOT NULL,
	"cash" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_accounts_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "reconciliations" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"currency" text NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"statement_balance" numeric(14, 2) NOT NULL,
	"system_balance" numeric(14, 2) NOT NULL,
	"difference" numeric(14, 2) NOT NULL,
	"note" text,
	"adjustment_id" text,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "job_title" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "department" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "joined_on" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "photo_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "photo_mime" text;--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_related_entry_id_journal_entries_id_fk" FOREIGN KEY ("related_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_initiated_by_id_users_id_fk" FOREIGN KEY ("initiated_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_journal_entry_id_journal_entries_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_cards" ADD CONSTRAINT "employee_cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_cards" ADD CONSTRAINT "employee_cards_issued_by_id_users_id_fk" FOREIGN KEY ("issued_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_from_id_ledger_accounts_id_fk" FOREIGN KEY ("paid_from_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_adjustment_id_accounting_adjustments_id_fk" FOREIGN KEY ("adjustment_id") REFERENCES "public"."accounting_adjustments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_one_per_source" ON "journal_entries" USING btree ("source_type","source_id");--> statement-breakpoint
CREATE INDEX "journal_date_idx" ON "journal_entries" USING btree ("entry_date");--> statement-breakpoint
CREATE INDEX "journal_lines_entry_idx" ON "journal_lines" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "journal_lines_account_idx" ON "journal_lines" USING btree ("account_id");--> statement-breakpoint
-- Chart of accounts (codes are stable; names can be changed by an administrator).
INSERT INTO ledger_accounts (id, code, name, type, contra, cash) VALUES
 (gen_random_uuid()::text, '1000', 'Cash on hand', 'ASSET', false, true),
 (gen_random_uuid()::text, '1010', 'Bank account', 'ASSET', false, true),
 (gen_random_uuid()::text, '1020', 'Mobile money', 'ASSET', false, true),
 (gen_random_uuid()::text, '1030', 'Card payments receivable', 'ASSET', false, true),
 (gen_random_uuid()::text, '1150', 'Receivable from loan partners', 'ASSET', false, false),
 (gen_random_uuid()::text, '1500', 'Office equipment', 'ASSET', false, false),
 (gen_random_uuid()::text, '2000', 'Accounts payable', 'LIABILITY', false, false),
 (gen_random_uuid()::text, '2100', 'Commissions payable', 'LIABILITY', false, false),
 (gen_random_uuid()::text, '2200', 'Client refunds payable', 'LIABILITY', false, false),
 (gen_random_uuid()::text, '2300', 'Taxes payable', 'LIABILITY', false, false),
 (gen_random_uuid()::text, '2400', 'Loans payable', 'LIABILITY', false, false),
 (gen_random_uuid()::text, '3000', 'Owner''s capital', 'EQUITY', false, false),
 (gen_random_uuid()::text, '3100', 'Retained earnings', 'EQUITY', false, false),
 (gen_random_uuid()::text, '4000', 'Service fees: Work Abroad', 'INCOME', false, false),
 (gen_random_uuid()::text, '4010', 'Service fees: Study Abroad', 'INCOME', false, false),
 (gen_random_uuid()::text, '4020', 'Service fees: Visa Processing', 'INCOME', false, false),
 (gen_random_uuid()::text, '4100', 'Other income', 'INCOME', false, false),
 (gen_random_uuid()::text, '4900', 'Refunds to clients', 'INCOME', true, false),
 (gen_random_uuid()::text, '5000', 'Consultant commissions', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5100', 'Salaries and wages', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5200', 'Rent', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5300', 'Utilities and internet', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5400', 'Marketing and advertising', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5500', 'Office supplies', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5600', 'Bank and mobile money charges', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5700', 'Travel and transport', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5800', 'Software and IT services', 'EXPENSE', false, false),
 (gen_random_uuid()::text, '5900', 'Other expenses', 'EXPENSE', false, false)
ON CONFLICT (code) DO NOTHING;--> statement-breakpoint
-- Posted records are permanent: lines can't change; entries can't be deleted, and only "reversed_by_id" can be set, once.
CREATE OR REPLACE FUNCTION journal_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'journal_lines' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment';
  END IF;
  IF (to_jsonb(NEW) - 'reversed_by_id') IS DISTINCT FROM (to_jsonb(OLD) - 'reversed_by_id') OR OLD.reversed_by_id IS NOT NULL THEN
    RAISE EXCEPTION 'Posted journal records cannot be changed; record a reversal or an adjustment';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION journal_immutable();--> statement-breakpoint
CREATE TRIGGER journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION journal_immutable();--> statement-breakpoint
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_amounts CHECK (debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0));--> statement-breakpoint
-- Double entry: when the transaction commits, every entry's debits must equal its credits (and it must have lines).
CREATE OR REPLACE FUNCTION journal_balanced() RETURNS trigger AS $$
DECLARE d numeric; c numeric; n int;
BEGIN
  SELECT coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) INTO d, c, n FROM journal_lines WHERE entry_id = NEW.entry_id;
  IF n < 2 OR d <> c THEN
    RAISE EXCEPTION 'Journal entry % is not balanced (debits %, credits %)', NEW.entry_id, d, c;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_lines_balanced AFTER INSERT ON journal_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balanced();--> statement-breakpoint
-- Employee cards: one per staff account, created with it (and for every existing one now).
CREATE OR REPLACE FUNCTION ensure_employee_card() RETURNS trigger AS $$
BEGIN
  IF NEW.employee_number IS NOT NULL THEN
    INSERT INTO employee_cards (id, user_id, issued_at) VALUES (gen_random_uuid()::text, NEW.id, now()) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER users_employee_card AFTER INSERT OR UPDATE OF employee_number ON users FOR EACH ROW EXECUTE FUNCTION ensure_employee_card();--> statement-breakpoint
INSERT INTO employee_cards (id, user_id, issued_at) SELECT gen_random_uuid()::text, id, now() FROM users WHERE employee_number IS NOT NULL ON CONFLICT (user_id) DO NOTHING;--> statement-breakpoint
UPDATE users SET joined_on = created_at WHERE employee_number IS NOT NULL AND joined_on IS NULL;
