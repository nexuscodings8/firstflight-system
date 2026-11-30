CREATE TABLE "commission_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"payment_id" text NOT NULL,
	"commission_id" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commission_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"consultant_id" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'RWF' NOT NULL,
	"method" "payment_method" NOT NULL,
	"payment_reference" text,
	"paid_on" timestamp with time zone NOT NULL,
	"note" text,
	"balance_after" numeric(14, 2) NOT NULL,
	"recorded_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commission_payments_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "commissions" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"consultant_id" text NOT NULL,
	"client_id" text,
	"application_id" text,
	"service" "service_type",
	"earned_on" timestamp with time zone NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'RWF' NOT NULL,
	"status" text NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"reason" text,
	"related_id" text,
	"adjusted" boolean DEFAULT false NOT NULL,
	"verified_by_id" text,
	"verified_at" timestamp with time zone,
	"approved_by_id" text,
	"approved_at" timestamp with time zone,
	"cancelled_by_id" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commissions_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "served_by_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "employee_number" text;--> statement-breakpoint
ALTER TABLE "commission_allocations" ADD CONSTRAINT "commission_allocations_payment_id_commission_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."commission_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_allocations" ADD CONSTRAINT "commission_allocations_commission_id_commissions_id_fk" FOREIGN KEY ("commission_id") REFERENCES "public"."commissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_consultant_id_users_id_fk" FOREIGN KEY ("consultant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_consultant_id_users_id_fk" FOREIGN KEY ("consultant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_verified_by_id_users_id_fk" FOREIGN KEY ("verified_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commission_allocations_unique" ON "commission_allocations" USING btree ("payment_id","commission_id");--> statement-breakpoint
CREATE INDEX "commission_payments_consultant_idx" ON "commission_payments" USING btree ("consultant_id");--> statement-breakpoint
CREATE INDEX "commissions_consultant_idx" ON "commissions" USING btree ("consultant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_one_per_service" ON "commissions" USING btree ("application_id") WHERE kind = 'SERVICE' and status <> 'CANCELLED';--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_served_by_id_users_id_fk" FOREIGN KEY ("served_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_employee_number_unique" UNIQUE("employee_number");--> statement-breakpoint
-- Employee numbers: one sequence, assigned by the database itself to every staff or admin account (on creation,
-- or when an account becomes a staff account), so no path can forget it or produce a duplicate. Never changed.
CREATE SEQUENCE IF NOT EXISTS "employee_number_seq" START 1;--> statement-breakpoint
WITH staff AS (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM users WHERE role <> 'CLIENT' AND employee_number IS NULL)
UPDATE users u SET employee_number = 'FF-EMP-' || lpad(staff.n::text, 4, '0') FROM staff WHERE u.id = staff.id;--> statement-breakpoint
SELECT setval('employee_number_seq', GREATEST((SELECT count(*) FROM users WHERE employee_number IS NOT NULL), 1), (SELECT count(*) FROM users WHERE employee_number IS NOT NULL) > 0);--> statement-breakpoint
CREATE OR REPLACE FUNCTION assign_employee_number() RETURNS trigger AS $$
BEGIN
  IF NEW.role <> 'CLIENT' AND NEW.employee_number IS NULL THEN
    NEW.employee_number := 'FF-EMP-' || lpad(nextval('employee_number_seq')::text, 4, '0');
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.employee_number IS NOT NULL AND NEW.employee_number IS DISTINCT FROM OLD.employee_number THEN
    RAISE EXCEPTION 'Employee numbers never change';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER users_employee_number BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION assign_employee_number();--> statement-breakpoint
-- Commissions for clients served before this feature: every completed application with a consultant gets one
-- record at the standard rate (20,000 RWF), pending verification by Finance or an administrator.
WITH done AS (
  SELECT a.id, a.client_id, COALESCE(a.served_by_id, a.consultant_id) AS consultant_id, a.service, COALESCE(a.completed_at, a.updated_at) AS earned_on,
         row_number() OVER (ORDER BY COALESCE(a.completed_at, a.updated_at), a.id) AS n
  FROM applications a WHERE a.status = 'COMPLETED' AND COALESCE(a.served_by_id, a.consultant_id) IS NOT NULL
)
INSERT INTO commissions (id, reference, kind, consultant_id, client_id, application_id, service, earned_on, amount, currency, status, reason)
SELECT gen_random_uuid()::text, 'CM-' || extract(year FROM now())::int || '-' || lpad(n::text, 4, '0'), 'SERVICE', consultant_id, client_id, id, service, earned_on, 20000, 'RWF', 'PENDING',
       'Completed before commissions were introduced'
FROM done;--> statement-breakpoint
INSERT INTO counters (key, value) SELECT 'CM-' || extract(year FROM now())::int, count(*) FROM commissions HAVING count(*) > 0
  ON CONFLICT (key) DO UPDATE SET value = GREATEST(counters.value, EXCLUDED.value);--> statement-breakpoint
UPDATE applications SET served_by_id = consultant_id WHERE status = 'COMPLETED' AND served_by_id IS NULL AND consultant_id IS NOT NULL;
