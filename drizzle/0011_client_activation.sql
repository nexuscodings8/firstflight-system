ALTER TABLE "account_tokens" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_tokens" ADD COLUMN "email_status" text;--> statement-breakpoint
ALTER TABLE "account_tokens" ADD COLUMN "email_error" text;--> statement-breakpoint
ALTER TABLE "account_tokens" ADD COLUMN "email_to" text;--> statement-breakpoint
ALTER TABLE "account_tokens" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "activated_at" timestamp with time zone;--> statement-breakpoint
-- Accounts already in use count as activated: staff and admins, clients who registered themselves (no activation
-- link ever made for them), and clients who activated or reset their password through a link.
UPDATE users u SET activated_at = COALESCE(
  (SELECT min(a.created_at) FROM activities a WHERE a.actor_id = u.id AND a.action IN ('client.activated', 'user.password_reset_done', 'user.login')),
  u.created_at)
WHERE u.activated_at IS NULL AND (
  u.role <> 'CLIENT'
  OR NOT EXISTS (SELECT 1 FROM account_tokens t WHERE t.user_id = u.id AND t.purpose = 'ACTIVATE')
  OR EXISTS (SELECT 1 FROM activities a WHERE a.actor_id = u.id AND a.action IN ('client.activated', 'user.password_reset_done', 'user.login'))
);--> statement-breakpoint
-- Earlier activation links that were replaced by a newer one.
UPDATE account_tokens t SET superseded_at = t.used_at
WHERE t.purpose = 'ACTIVATE' AND t.used_at IS NOT NULL AND EXISTS (SELECT 1 FROM account_tokens n WHERE n.user_id = t.user_id AND n.purpose = 'ACTIVATE' AND n.created_at > t.created_at);
