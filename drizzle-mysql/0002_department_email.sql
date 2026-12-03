ALTER TABLE `email_log` MODIFY COLUMN `status` enum('SENT','FAILED','SKIPPED','SENDING') NOT NULL;--> statement-breakpoint
ALTER TABLE `email_log` ADD `department` enum('GENERAL','FINANCE','ADMIN');--> statement-breakpoint
ALTER TABLE `email_log` ADD `from_email` longtext;--> statement-breakpoint
ALTER TABLE `email_log` ADD `reply_to` longtext;--> statement-breakpoint
ALTER TABLE `email_log` ADD `client_id` varchar(36);--> statement-breakpoint
ALTER TABLE `email_log` ADD `sent_by_id` varchar(36);--> statement-breakpoint
ALTER TABLE `email_log` ADD `attachments` json;--> statement-breakpoint
ALTER TABLE `email_log` ADD `message_id` longtext;--> statement-breakpoint
ALTER TABLE `email_log` ADD `idempotency_key` varchar(64);--> statement-breakpoint
ALTER TABLE `email_log` ADD `sent_at` datetime(3);--> statement-breakpoint
ALTER TABLE `email_log` ADD CONSTRAINT `email_log_idempotency_key_unique` UNIQUE(`idempotency_key`);--> statement-breakpoint
ALTER TABLE `email_log` ADD CONSTRAINT `email_log_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_log` ADD CONSTRAINT `email_log_sent_by_id_users_id_fk` FOREIGN KEY (`sent_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `email_log_client_idx` ON `email_log` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `email_log_department_idx` ON `email_log` (`department`,`created_at`);