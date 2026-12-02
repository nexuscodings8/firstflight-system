CREATE TABLE `account_tokens` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`token_hash` varchar(255) NOT NULL,
	`purpose` longtext NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`superseded_at` datetime(3),
	`email_status` longtext,
	`email_error` longtext,
	`email_to` longtext,
	`emailed_at` datetime(3),
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `account_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `account_tokens_token_hash_unique` UNIQUE(`token_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `accounting_adjustments` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`kind` longtext NOT NULL,
	`entry_date` datetime(3) NOT NULL,
	`description` longtext NOT NULL,
	`reason` longtext NOT NULL,
	`currency` longtext NOT NULL,
	`lines` json NOT NULL,
	`related_entry_id` varchar(36),
	`status` longtext NOT NULL,
	`initiated_by_id` varchar(36) NOT NULL,
	`decided_by_id` varchar(36),
	`decided_at` datetime(3),
	`decision_note` longtext,
	`journal_entry_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `accounting_adjustments_id` PRIMARY KEY(`id`),
	CONSTRAINT `accounting_adjustments_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `activities` (
	`id` varchar(36) NOT NULL,
	`actor_id` varchar(36),
	`action` longtext NOT NULL,
	`entity_type` longtext NOT NULL,
	`entity_id` varchar(255) NOT NULL,
	`application_id` varchar(36),
	`summary` longtext NOT NULL,
	`changes` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `activities_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `amendment_requests` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`kind` longtext NOT NULL,
	`details` longtext NOT NULL,
	`status` enum('REQUESTED','APPROVED','DECLINED') NOT NULL DEFAULT 'REQUESTED',
	`source` varchar(255) NOT NULL DEFAULT 'CLIENT',
	`state` longtext,
	`reason` longtext,
	`contract_id` varchar(255),
	`new_fee_amount` decimal(12,2),
	`attachment_key` longtext,
	`attachment_name` longtext,
	`created_by_id` varchar(36),
	`approved_by_id` varchar(36),
	`approved_at` datetime(3),
	`signed_contract_id` varchar(255),
	`decision_note` longtext,
	`decided_by_id` varchar(36),
	`decided_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `amendment_requests_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `app_locks` (
	`name` varchar(255) NOT NULL,
	CONSTRAINT `app_locks_name` PRIMARY KEY(`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `application_updates` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`author_id` varchar(36) NOT NULL,
	`body` longtext NOT NULL,
	`visibility` enum('CLIENT','INTERNAL') NOT NULL DEFAULT 'CLIENT',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `application_updates_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `applications` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`service` enum('WORK','STUDY','VISA') NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`consultant_id` varchar(36),
	`served_by_id` varchar(36),
	`job_id` varchar(36),
	`program_id` varchar(36),
	`visa_guidance_id` varchar(36),
	`selection` json NOT NULL,
	`client_note` longtext,
	`fee_plan` json,
	`fee_plan_history` json,
	`previous_application_id` varchar(255),
	`origin` varchar(255) NOT NULL DEFAULT 'ONLINE',
	`original_start_date` datetime(3),
	`imported_stage_reached_at` datetime(3),
	`import_note` longtext,
	`completed_at` datetime(3),
	`final_collection_mode` longtext,
	`final_collection_chosen_at` datetime(3),
	`hold_reason` longtext,
	`held_at` datetime(3),
	`closed_reason` longtext,
	`contract_sign_mode` longtext,
	`contract_sign_mode_at` datetime(3),
	`stage` enum('SUBMITTED','ELIGIBILITY_REVIEW','INITIAL_PAYMENT','DOCUMENT_SIGNING','PROCESSING','GETTING_OFFER','VISA_PROCESSING','FINAL_COLLECTION','COMPLETED') NOT NULL DEFAULT 'SUBMITTED',
	`status` enum('ACTIVE','ON_HOLD','COMPLETED','NOT_ELIGIBLE','UNSUCCESSFUL','WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
	`visa_stage` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `applications_id` PRIMARY KEY(`id`),
	CONSTRAINT `applications_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `appointments` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`consultant_id` varchar(36) NOT NULL,
	`reason` longtext NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`expected_stage` longtext,
	`remote_allowed` boolean NOT NULL DEFAULT false,
	`office` json NOT NULL,
	`status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`client_note` longtext,
	`responded_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `appointments_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `assignment_history` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`from_consultant_id` varchar(36),
	`to_consultant_id` varchar(36),
	`kind` longtext NOT NULL,
	`reason` longtext,
	`changed_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `assignment_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `assignment_requests` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`consultant_id` varchar(36) NOT NULL,
	`status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`note` longtext,
	`decided_by_id` varchar(36),
	`decided_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `assignment_requests_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `case_files` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`kind` varchar(255) NOT NULL,
	`title` longtext NOT NULL,
	`note` longtext,
	`issued_on` datetime(3),
	`historical` boolean NOT NULL DEFAULT false,
	`storage_key` longtext NOT NULL,
	`file_name` longtext NOT NULL,
	`mime_type` longtext NOT NULL,
	`uploaded_by_id` varchar(36) NOT NULL,
	`client_viewed_at` datetime(3),
	`category` longtext,
	`status` longtext,
	`correction_note` longtext,
	`replaces_id` varchar(255),
	`superseded_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `case_files_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `checklist_items` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`label` longtext NOT NULL,
	`mandatory` boolean NOT NULL DEFAULT true,
	`state` enum('PENDING','REQUESTED','UPLOADED','VERIFIED','REJECTED') NOT NULL DEFAULT 'PENDING',
	`note` longtext,
	`requested_by_id` varchar(36),
	`reviewed_by_id` varchar(36),
	`reviewed_at` datetime(3),
	`sort_order` int NOT NULL DEFAULT 0,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `checklist_items_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `commission_allocations` (
	`id` varchar(36) NOT NULL,
	`payment_id` varchar(36) NOT NULL,
	`commission_id` varchar(36) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	CONSTRAINT `commission_allocations_id` PRIMARY KEY(`id`),
	CONSTRAINT `commission_allocations_unique` UNIQUE(`payment_id`,`commission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `commission_payments` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`consultant_id` varchar(36) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	`currency` varchar(255) NOT NULL DEFAULT 'RWF',
	`method` enum('CASH','BANK_TRANSFER','MOBILE_MONEY','CARD','LOAN') NOT NULL,
	`payment_reference` longtext,
	`paid_on` datetime(3) NOT NULL,
	`note` longtext,
	`balance_after` decimal(14,2) NOT NULL,
	`recorded_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `commission_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `commission_payments_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `commissions` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`kind` longtext NOT NULL,
	`consultant_id` varchar(36) NOT NULL,
	`client_id` varchar(36),
	`application_id` varchar(36),
	`service` enum('WORK','STUDY','VISA'),
	`earned_on` datetime(3) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	`currency` varchar(255) NOT NULL DEFAULT 'RWF',
	`status` longtext NOT NULL,
	`paid_amount` decimal(14,2) NOT NULL DEFAULT '0',
	`reason` longtext,
	`related_id` varchar(255),
	`adjusted` boolean NOT NULL DEFAULT false,
	`verified_by_id` varchar(36),
	`verified_at` datetime(3),
	`approved_by_id` varchar(36),
	`approved_at` datetime(3),
	`cancelled_by_id` varchar(36),
	`cancelled_at` datetime(3),
	`cancel_reason` longtext,
	`payment_id` varchar(36),
	`invoice_id` varchar(36),
	`trigger_amount` decimal(14,2),
	`trigger_currency` longtext,
	`payment_approved_at` datetime(3),
	`accrued_amount` decimal(14,2) NOT NULL DEFAULT '0',
	`legacy_paid` decimal(14,2) NOT NULL DEFAULT '0',
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`active_service_key` varchar(36) GENERATED ALWAYS AS ((case when kind = 'SERVICE' and status not in ('CANCELLED', 'REVERSED') then application_id end)) STORED,
	`active_instalment_key` varchar(80) GENERATED ALWAYS AS ((case when kind = 'INSTALMENT' and status not in ('CANCELLED', 'REVERSED') then concat(application_id, ':', coalesce(invoice_id, '')) end)) STORED,
	CONSTRAINT `commissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `commissions_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `commissions_one_per_instalment` UNIQUE(`active_instalment_key`),
	CONSTRAINT `commissions_one_per_service` UNIQUE(`active_service_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `consultant_services` (
	`user_id` varchar(36) NOT NULL,
	`service` varchar(255) NOT NULL,
	`granted_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `consultant_services_unique` UNIQUE(`user_id`,`service`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `continents` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `continents_id` PRIMARY KEY(`id`),
	CONSTRAINT `continents_name_unique` UNIQUE(`name`),
	CONSTRAINT `continents_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_templates` (
	`id` varchar(36) NOT NULL,
	`service` varchar(255) NOT NULL,
	`version` int NOT NULL,
	`title` longtext NOT NULL,
	`body` longtext NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `contract_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `contract_templates_version` UNIQUE(`service`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contracts` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`kind` varchar(255) NOT NULL DEFAULT 'CONTRACT',
	`method` longtext NOT NULL,
	`template_id` varchar(36),
	`version` int,
	`title` longtext NOT NULL,
	`body` longtext,
	`signed_name` longtext,
	`signed_at` datetime(3) NOT NULL,
	`signed_by_id` varchar(36),
	`signed_ip` longtext,
	`signed_user_agent` longtext,
	`storage_key` longtext NOT NULL,
	`file_name` longtext NOT NULL,
	`mime_type` longtext NOT NULL,
	`uploaded_by_id` varchar(36),
	`amendment_id` varchar(255),
	`supersedes_id` varchar(255),
	`description` longtext,
	`superseded_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `contracts_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `conversation_members` (
	`conversation_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`last_read_at` datetime(3),
	`following` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `conversation_members_unique` UNIQUE(`conversation_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` varchar(36) NOT NULL,
	`kind` longtext NOT NULL,
	`title` longtext,
	`application_id` varchar(36),
	`finance_private` boolean NOT NULL DEFAULT false,
	`created_by_id` varchar(36) NOT NULL,
	`last_message_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `conversations_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `counters` (
	`key` varchar(255) NOT NULL,
	`value` int NOT NULL DEFAULT 0,
	CONSTRAINT `counters_key` PRIMARY KEY(`key`),
	CONSTRAINT `counters_key_idx` UNIQUE(`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `countries` (
	`id` varchar(36) NOT NULL,
	`name` longtext NOT NULL,
	`iso_code` varchar(255) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`continent_id` varchar(36),
	`work_destination` boolean NOT NULL DEFAULT false,
	`study_destination` boolean NOT NULL DEFAULT false,
	`blurb` longtext,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'PUBLISHED',
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `countries_id` PRIMARY KEY(`id`),
	CONSTRAINT `countries_iso_code_unique` UNIQUE(`iso_code`),
	CONSTRAINT `countries_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `currencies` (
	`code` varchar(255) NOT NULL,
	`name` longtext NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `currencies_code` PRIMARY KEY(`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`checklist_item_id` varchar(36),
	`uploaded_by_id` varchar(36) NOT NULL,
	`file_name` longtext NOT NULL,
	`mime_type` longtext NOT NULL,
	`size` int NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `documents_storage_key_unique` UNIQUE(`storage_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `email_log` (
	`id` varchar(36) NOT NULL,
	`to_email` longtext NOT NULL,
	`subject` longtext NOT NULL,
	`status` enum('SENT','FAILED','SKIPPED') NOT NULL,
	`error` longtext,
	`body` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `email_log_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `employee_cards` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`issued_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`issued_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `employee_cards_id` PRIMARY KEY(`id`),
	CONSTRAINT `employee_cards_user_id_unique` UNIQUE(`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `enquiries` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`type` enum('PROGRAM_GUIDANCE','VISA_CONSULTATION','JOB_QUESTION','GENERAL','CHATBOT_HANDOFF','FLIGHT_BOOKING') NOT NULL,
	`name` longtext NOT NULL,
	`email` longtext NOT NULL,
	`phone` longtext,
	`message` longtext NOT NULL,
	`context` json,
	`client_id` varchar(36),
	`assigned_to_id` varchar(36),
	`status` enum('NEW','IN_PROGRESS','CLOSED') NOT NULL DEFAULT 'NEW',
	`resolution` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `enquiries_id` PRIMARY KEY(`id`),
	CONSTRAINT `enquiries_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` varchar(36) NOT NULL,
	`currency` varchar(255) NOT NULL,
	`rate` decimal(18,6) NOT NULL,
	`effective_from` datetime(3) NOT NULL,
	`note` longtext,
	`created_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exchange_rates_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`spent_on` datetime(3) NOT NULL,
	`account_id` varchar(36) NOT NULL,
	`paid_from_id` varchar(36) NOT NULL,
	`description` longtext NOT NULL,
	`supplier` longtext,
	`amount` decimal(14,2) NOT NULL,
	`currency` longtext NOT NULL,
	`payment_reference` longtext,
	`exchange_rate` decimal(18,6),
	`rwf_amount` decimal(16,2),
	`receipt_key` longtext,
	`receipt_name` longtext,
	`receipt_mime` longtext,
	`recorded_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `expenses_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `fee_rules` (
	`id` varchar(36) NOT NULL,
	`name` longtext NOT NULL,
	`service` enum('WORK','STUDY','VISA') NOT NULL,
	`country_id` varchar(36),
	`job_id` varchar(36),
	`university_id` varchar(36),
	`program_id` varchar(36),
	`visa_category_id` varchar(36),
	`amount` decimal(12,2) NOT NULL,
	`currency` longtext NOT NULL,
	`installments` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_rules_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `historical_payments` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`currency` longtext NOT NULL,
	`method` enum('CASH','BANK_TRANSFER','MOBILE_MONEY','CARD','LOAN') NOT NULL,
	`reference` longtext NOT NULL,
	`paid_at` datetime(3) NOT NULL,
	`evidence_file_id` varchar(36),
	`status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`note` longtext,
	`decision_note` longtext,
	`created_by_id` varchar(36) NOT NULL,
	`validated_by_id` varchar(36),
	`validated_at` datetime(3),
	`payment_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `historical_payments_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` varchar(36) NOT NULL,
	`number` varchar(255) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`description` longtext NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`currency` varchar(255) NOT NULL DEFAULT 'USD',
	`due_date` datetime(3),
	`status` enum('DRAFT','ISSUED','PARTIALLY_PAID','PAID','VOID') NOT NULL DEFAULT 'ISSUED',
	`sent_at` datetime(3),
	`created_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_number_unique` UNIQUE(`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `job_categories` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`slug` varchar(255) NOT NULL,
	CONSTRAINT `job_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `job_categories_name_unique` UNIQUE(`name`),
	CONSTRAINT `job_categories_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`title` longtext NOT NULL,
	`country_id` varchar(36) NOT NULL,
	`location` longtext NOT NULL,
	`category_id` varchar(36) NOT NULL,
	`employment_type` enum('FULL_TIME','PART_TIME','CONTRACT','SEASONAL','TEMPORARY') NOT NULL,
	`summary` longtext NOT NULL,
	`description` longtext NOT NULL,
	`eligibility` longtext NOT NULL,
	`benefits` longtext NOT NULL,
	`salary_min` decimal(12,2),
	`salary_max` decimal(12,2),
	`salary_currency` varchar(255) NOT NULL DEFAULT 'USD',
	`salary_period` enum('HOUR','DAY','WEEK','MONTH','YEAR') NOT NULL DEFAULT 'MONTH',
	`deadline` datetime(3),
	`availability` enum('OPEN','CLOSING_SOON','CLOSED','FILLED') NOT NULL DEFAULT 'OPEN',
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`featured` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `jobs_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` varchar(36) NOT NULL,
	`number` varchar(255) NOT NULL,
	`entry_date` datetime(3) NOT NULL,
	`description` longtext NOT NULL,
	`currency` longtext NOT NULL,
	`source_type` varchar(255) NOT NULL,
	`source_id` varchar(255) NOT NULL,
	`source_ref` longtext,
	`application_id` varchar(36),
	`client_id` varchar(36),
	`invoice_id` varchar(36),
	`recorded_by_id` varchar(36),
	`process` longtext NOT NULL,
	`reverses_id` varchar(255),
	`reversed_by_id` varchar(255),
	`original_amount` decimal(14,2),
	`original_currency` longtext,
	`exchange_rate` decimal(18,6),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `journal_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `journal_entries_number_unique` UNIQUE(`number`),
	CONSTRAINT `journal_one_per_source` UNIQUE(`source_type`,`source_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`id` varchar(36) NOT NULL,
	`entry_id` varchar(36) NOT NULL,
	`account_id` varchar(36) NOT NULL,
	`debit` decimal(14,2) NOT NULL DEFAULT '0',
	`credit` decimal(14,2) NOT NULL DEFAULT '0',
	`memo` longtext,
	CONSTRAINT `journal_lines_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ledger_accounts` (
	`id` varchar(36) NOT NULL,
	`code` varchar(255) NOT NULL,
	`name` longtext NOT NULL,
	`type` enum('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE') NOT NULL,
	`contra` boolean NOT NULL DEFAULT false,
	`cash` boolean NOT NULL DEFAULT false,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `ledger_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `ledger_accounts_code_unique` UNIQUE(`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `loan_requests` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`installment_index` int NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`provider` longtext NOT NULL,
	`amount_requested` decimal(12,2) NOT NULL,
	`details` longtext NOT NULL,
	`doc_key` longtext,
	`doc_name` longtext,
	`doc_mime` longtext,
	`status` varchar(255) NOT NULL DEFAULT 'PENDING_REVIEW',
	`approved_amount` decimal(12,2),
	`approved_provider` longtext,
	`conditions` longtext,
	`internal_note` longtext,
	`decision_note` longtext,
	`decided_by_id` varchar(36),
	`decided_at` datetime(3),
	`payment_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `loan_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `loan_requests_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` varchar(36) NOT NULL,
	`conversation_id` varchar(36) NOT NULL,
	`author_id` varchar(36) NOT NULL,
	`body` longtext NOT NULL,
	`mentions` json,
	`parent_id` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `messages_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `news_posts` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`title` longtext NOT NULL,
	`excerpt` longtext NOT NULL,
	`body` longtext NOT NULL,
	`published_at` datetime(3),
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	CONSTRAINT `news_posts_id` PRIMARY KEY(`id`),
	CONSTRAINT `news_posts_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`role` enum('CLIENT','CONSULTANT','FINANCE','ADMIN','CONTENT_MANAGER'),
	`title` longtext NOT NULL,
	`body` longtext NOT NULL,
	`link` longtext,
	`section` longtext,
	`application_id` varchar(255),
	`kind` longtext,
	`resolved_at` datetime(3),
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `payment_submissions` (
	`id` varchar(36) NOT NULL,
	`invoice_id` varchar(36),
	`application_id` varchar(36) NOT NULL,
	`submitted_by_id` varchar(36) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`method` enum('CASH','BANK_TRANSFER','MOBILE_MONEY','CARD','LOAN') NOT NULL,
	`reference` longtext NOT NULL,
	`paid_at` datetime(3) NOT NULL,
	`proof_key` longtext,
	`proof_name` longtext,
	`proof_mime` longtext,
	`loan_funded` boolean NOT NULL DEFAULT false,
	`loan_provider` longtext,
	`loan_doc_key` longtext,
	`loan_doc_name` longtext,
	`status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`client_note` longtext,
	`internal_note` longtext,
	`rejection_reason` longtext,
	`reviewed_by_id` varchar(36),
	`reviewed_at` datetime(3),
	`payment_id` varchar(36),
	`original_amount` decimal(14,2),
	`original_currency` longtext,
	`exchange_rate` decimal(18,6),
	`rate_id` varchar(255),
	`rwf_amount` decimal(16,2),
	`invoice_rate` decimal(18,6),
	`invoice_rate_id` varchar(255),
	`rate_locked_at` datetime(3),
	`source` varchar(255) NOT NULL DEFAULT 'CLIENT',
	`submission_ref` varchar(255),
	`instalment_index` int,
	`consultant_note` longtext,
	`correction_note` longtext,
	`rate_note` longtext,
	`history` json NOT NULL DEFAULT ('[]'),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payment_submissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `payment_submissions_submission_ref_unique` UNIQUE(`submission_ref`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` varchar(36) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`method` enum('CASH','BANK_TRANSFER','MOBILE_MONEY','CARD','LOAN') NOT NULL,
	`reference` varchar(255) NOT NULL,
	`receipt_number` varchar(255) NOT NULL,
	`paid_at` datetime(3) NOT NULL,
	`note` longtext,
	`loan_funded` boolean NOT NULL DEFAULT false,
	`loan_provider` longtext,
	`receipt_sent_at` datetime(3),
	`historical` boolean NOT NULL DEFAULT false,
	`original_amount` decimal(14,2),
	`original_currency` longtext,
	`exchange_rate` decimal(18,6),
	`rate_id` varchar(255),
	`rwf_amount` decimal(16,2),
	`invoice_rate` decimal(18,6),
	`rate_applied_at` datetime(3),
	`rate_note` longtext,
	`recorded_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `payments_receipt_number_unique` UNIQUE(`receipt_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `portfolio_entries` (
	`id` varchar(36) NOT NULL,
	`title` longtext NOT NULL,
	`summary` longtext NOT NULL,
	`year` int,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `portfolio_entries_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `programs` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`university_id` varchar(36) NOT NULL,
	`name` longtext NOT NULL,
	`level` enum('FOUNDATION','CERTIFICATE','DIPLOMA','BACHELOR','MASTER','PHD','LANGUAGE') NOT NULL,
	`intakes` json NOT NULL DEFAULT ('[]'),
	`duration` longtext NOT NULL,
	`admission` longtext NOT NULL,
	`language` longtext NOT NULL,
	`tuition_amount` decimal(12,2),
	`tuition_currency` varchar(255) NOT NULL DEFAULT 'USD',
	`billing_period` enum('YEAR','SEMESTER','TERM','MONTH','FULL_PROGRAM') NOT NULL DEFAULT 'YEAR',
	`deadline` datetime(3),
	`availability` enum('OPEN','CLOSING_SOON','CLOSED','FILLED') NOT NULL DEFAULT 'OPEN',
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`featured` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `programs_id` PRIMARY KEY(`id`),
	CONSTRAINT `programs_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `promotions` (
	`id` varchar(36) NOT NULL,
	`title` longtext NOT NULL,
	`body` longtext NOT NULL,
	`cta_label` longtext NOT NULL,
	`cta_url` longtext NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`image_key` longtext,
	`image_name` longtext,
	`image_mime` longtext,
	`sort_order` int NOT NULL DEFAULT 0,
	`updated_by_id` varchar(36),
	`updated_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `promotions_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `reconciliations` (
	`id` varchar(36) NOT NULL,
	`account_id` varchar(36) NOT NULL,
	`currency` longtext NOT NULL,
	`as_of` datetime(3) NOT NULL,
	`statement_balance` decimal(14,2) NOT NULL,
	`system_balance` decimal(14,2) NOT NULL,
	`difference` decimal(14,2) NOT NULL,
	`note` longtext,
	`adjustment_id` varchar(36),
	`created_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `reconciliations_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `refund_requests` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(255) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`invoice_id` varchar(36),
	`client_id` varchar(36) NOT NULL,
	`reason` longtext NOT NULL,
	`status` enum('REQUESTED','FORM_OPEN','FORM_SUBMITTED','PAID','DECLINED') NOT NULL DEFAULT 'REQUESTED',
	`state` varchar(255) NOT NULL DEFAULT 'SUBMITTED',
	`kind` varchar(255) NOT NULL DEFAULT 'REFUND',
	`amount_paid` decimal(12,2),
	`payment_reference` longtext,
	`declaration_name` longtext,
	`source` varchar(255) NOT NULL DEFAULT 'ONLINE',
	`form_key` longtext,
	`form_name` longtext,
	`consultant_note` longtext,
	`consultant_reviewed_by_id` varchar(36),
	`finance_note` longtext,
	`amount_approved` decimal(12,2),
	`finance_reviewed_by_id` varchar(36),
	`admin_note` longtext,
	`admin_decided_by_id` varchar(36),
	`reapply_mode` longtext,
	`created_by_id` varchar(36),
	`decision_note` longtext,
	`decided_by_id` varchar(36),
	`amount_requested` decimal(12,2),
	`currency` longtext,
	`payout_method` enum('CASH','BANK_TRANSFER','MOBILE_MONEY','CARD','LOAN'),
	`account_name` longtext,
	`account_details` longtext,
	`form_submitted_at` datetime(3),
	`paid_amount` decimal(12,2),
	`paid_reference` longtext,
	`paid_at` datetime(3),
	`processed_by_id` varchar(36),
	`hold_stage` longtext,
	`initial_decision_note` longtext,
	`initial_decided_by_id` varchar(36),
	`initial_decided_at` datetime(3),
	`signed_form_key` longtext,
	`signed_form_name` longtext,
	`supporting_docs` json,
	`form_review_note` longtext,
	`form_reviewed_by_id` varchar(36),
	`form_reviewed_at` datetime(3),
	`deductions` json,
	`total_deductions` decimal(12,2),
	`final_amount` decimal(12,2),
	`payment_schedule` json,
	`receipt_number` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `refund_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `refund_requests_reference_unique` UNIQUE(`reference`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `requirement_items` (
	`id` varchar(36) NOT NULL,
	`label` longtext NOT NULL,
	`mandatory` boolean NOT NULL DEFAULT true,
	`note` longtext,
	`sort_order` int NOT NULL DEFAULT 0,
	`job_id` varchar(36),
	`program_id` varchar(36),
	`visa_guidance_id` varchar(36),
	CONSTRAINT `requirement_items_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` varchar(255) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(255) NOT NULL,
	`value` json NOT NULL,
	`updated_by_id` varchar(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `testimonials` (
	`id` varchar(36) NOT NULL,
	`client_name` longtext NOT NULL,
	`service` enum('WORK','STUDY','VISA') NOT NULL,
	`quote` longtext NOT NULL,
	`consent_given` boolean NOT NULL DEFAULT false,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `testimonials_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `universities` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`name` longtext NOT NULL,
	`country_id` varchar(36) NOT NULL,
	`city` longtext NOT NULL,
	`website` longtext,
	`description` longtext NOT NULL,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'PUBLISHED',
	CONSTRAINT `universities_id` PRIMARY KEY(`id`),
	CONSTRAINT `universities_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `users` (
	`id` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` longtext NOT NULL,
	`phone` longtext,
	`password_hash` longtext NOT NULL,
	`role` enum('CLIENT','CONSULTANT','FINANCE','ADMIN','CONTENT_MANAGER') NOT NULL DEFAULT 'CLIENT',
	`active` boolean NOT NULL DEFAULT true,
	`must_change_password` boolean NOT NULL DEFAULT false,
	`activated_at` datetime(3),
	`employee_number` varchar(255),
	`job_title` longtext,
	`department` longtext,
	`joined_on` datetime(3),
	`photo_key` longtext,
	`photo_name` longtext,
	`photo_mime` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`),
	CONSTRAINT `users_employee_number_unique` UNIQUE(`employee_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_cases` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`category_id` varchar(36),
	`category_name` longtext NOT NULL,
	`destination_iso` longtext NOT NULL,
	`destination_name` longtext NOT NULL,
	`appointment_requirement` longtext NOT NULL,
	`biometrics_requirement` longtext NOT NULL,
	`processing_notes` longtext,
	`outcomes` json NOT NULL,
	`appointment_status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`appointment_at` datetime(3),
	`appointment_location` longtext,
	`appointment_instructions` longtext,
	`appointment_completed_at` datetime(3),
	`biometrics_status` varchar(255) NOT NULL DEFAULT 'PENDING',
	`biometrics_completed_at` datetime(3),
	`not_required_reason` longtext,
	`embassy_submitted_at` datetime(3),
	`embassy_name` longtext,
	`embassy_reference` longtext,
	`embassy_note` longtext,
	`decision_outcome` longtext,
	`decision_result` longtext,
	`decision_at` datetime(3),
	`decision_note` longtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `visa_cases_id` PRIMARY KEY(`id`),
	CONSTRAINT `visa_cases_application_id_unique` UNIQUE(`application_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_categories` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`slug` varchar(255) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`description` longtext,
	`appointment_requirement` varchar(255) NOT NULL DEFAULT 'REQUIRED',
	`biometrics_requirement` varchar(255) NOT NULL DEFAULT 'REQUIRED',
	`processing_notes` longtext,
	`outcomes` json NOT NULL DEFAULT ('[{"label":"Approved","result":"APPROVED"},{"label":"Rejected","result":"REJECTED"}]'),
	CONSTRAINT `visa_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `visa_categories_name_unique` UNIQUE(`name`),
	CONSTRAINT `visa_categories_slug_unique` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_estimates` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`expected_date` longtext NOT NULL,
	`expected_time` longtext,
	`note` longtext,
	`set_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `visa_estimates_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_form_responses` (
	`id` varchar(36) NOT NULL,
	`application_id` varchar(36) NOT NULL,
	`form_id` varchar(36) NOT NULL,
	`form_version` int NOT NULL,
	`title` longtext NOT NULL,
	`instructions` longtext,
	`fields` json NOT NULL,
	`template_key` longtext,
	`template_name` longtext,
	`template_mime` longtext,
	`answers` json NOT NULL DEFAULT ('{}'),
	`files` json NOT NULL DEFAULT ('{}'),
	`status` varchar(255) NOT NULL DEFAULT 'ISSUED',
	`correction_note` longtext,
	`issued_by_id` varchar(36),
	`issued_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`submitted_at` datetime(3),
	`reviewed_by_id` varchar(36),
	`reviewed_at` datetime(3),
	CONSTRAINT `visa_form_responses_id` PRIMARY KEY(`id`),
	CONSTRAINT `visa_form_responses_application_id_unique` UNIQUE(`application_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_forms` (
	`id` varchar(36) NOT NULL,
	`category_id` varchar(36) NOT NULL,
	`destination_iso` varchar(255),
	`title` longtext NOT NULL,
	`instructions` longtext,
	`fields` json NOT NULL,
	`template_key` longtext,
	`template_name` longtext,
	`template_mime` longtext,
	`version` int NOT NULL DEFAULT 1,
	`active` boolean NOT NULL DEFAULT true,
	`updated_by_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `visa_forms_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `visa_guidance` (
	`id` varchar(36) NOT NULL,
	`destination_iso` varchar(255) NOT NULL,
	`destination_city` longtext,
	`category_id` varchar(36) NOT NULL,
	`nationality_iso` longtext,
	`residence_iso` longtext,
	`title` longtext NOT NULL,
	`summary` longtext NOT NULL,
	`processing_time` longtext,
	`fee_note` longtext,
	`local_guidance` longtext,
	`source_name` longtext NOT NULL,
	`source_url` longtext NOT NULL,
	`last_checked_at` datetime(3) NOT NULL,
	`review_state` enum('CURRENT','NEEDS_REVIEW') NOT NULL DEFAULT 'CURRENT',
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`updated_by_id` varchar(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `visa_guidance_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `whatsapp_contacts` (
	`id` varchar(36) NOT NULL,
	`name` longtext NOT NULL,
	`department` longtext NOT NULL,
	`number` longtext NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `whatsapp_contacts_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `account_tokens` ADD CONSTRAINT `account_tokens_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_tokens` ADD CONSTRAINT `account_tokens_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounting_adjustments` ADD CONSTRAINT `accounting_adjustments_related_entry_id_journal_entries_id_fk` FOREIGN KEY (`related_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounting_adjustments` ADD CONSTRAINT `accounting_adjustments_initiated_by_id_users_id_fk` FOREIGN KEY (`initiated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounting_adjustments` ADD CONSTRAINT `accounting_adjustments_decided_by_id_users_id_fk` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounting_adjustments` ADD CONSTRAINT `accounting_adjustments_journal_entry_id_journal_entries_id_fk` FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `activities` ADD CONSTRAINT `activities_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `activities` ADD CONSTRAINT `activities_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `amendment_requests` ADD CONSTRAINT `amendment_requests_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `amendment_requests` ADD CONSTRAINT `amendment_requests_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `amendment_requests` ADD CONSTRAINT `amendment_requests_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `amendment_requests` ADD CONSTRAINT `amendment_requests_approved_by_id_users_id_fk` FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `amendment_requests` ADD CONSTRAINT `amendment_requests_decided_by_id_users_id_fk` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `application_updates` ADD CONSTRAINT `application_updates_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `application_updates` ADD CONSTRAINT `application_updates_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_consultant_id_users_id_fk` FOREIGN KEY (`consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_served_by_id_users_id_fk` FOREIGN KEY (`served_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_program_id_programs_id_fk` FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_visa_guidance_id_visa_guidance_id_fk` FOREIGN KEY (`visa_guidance_id`) REFERENCES `visa_guidance`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_consultant_id_users_id_fk` FOREIGN KEY (`consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_history` ADD CONSTRAINT `assignment_history_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_history` ADD CONSTRAINT `assignment_history_from_consultant_id_users_id_fk` FOREIGN KEY (`from_consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_history` ADD CONSTRAINT `assignment_history_to_consultant_id_users_id_fk` FOREIGN KEY (`to_consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_history` ADD CONSTRAINT `assignment_history_changed_by_id_users_id_fk` FOREIGN KEY (`changed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_requests` ADD CONSTRAINT `assignment_requests_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_requests` ADD CONSTRAINT `assignment_requests_consultant_id_users_id_fk` FOREIGN KEY (`consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assignment_requests` ADD CONSTRAINT `assignment_requests_decided_by_id_users_id_fk` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_files` ADD CONSTRAINT `case_files_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_files` ADD CONSTRAINT `case_files_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_requested_by_id_users_id_fk` FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_reviewed_by_id_users_id_fk` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_allocations` ADD CONSTRAINT `commission_allocations_payment_id_commission_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `commission_payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_allocations` ADD CONSTRAINT `commission_allocations_commission_id_commissions_id_fk` FOREIGN KEY (`commission_id`) REFERENCES `commissions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payments` ADD CONSTRAINT `commission_payments_consultant_id_users_id_fk` FOREIGN KEY (`consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payments` ADD CONSTRAINT `commission_payments_recorded_by_id_users_id_fk` FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_consultant_id_users_id_fk` FOREIGN KEY (`consultant_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_verified_by_id_users_id_fk` FOREIGN KEY (`verified_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_approved_by_id_users_id_fk` FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_cancelled_by_id_users_id_fk` FOREIGN KEY (`cancelled_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consultant_services` ADD CONSTRAINT `consultant_services_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consultant_services` ADD CONSTRAINT `consultant_services_granted_by_id_users_id_fk` FOREIGN KEY (`granted_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contract_templates` ADD CONSTRAINT `contract_templates_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_template_id_contract_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `contract_templates`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_signed_by_id_users_id_fk` FOREIGN KEY (`signed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversation_members` ADD CONSTRAINT `conversation_members_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversation_members` ADD CONSTRAINT `conversation_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `countries` ADD CONSTRAINT `countries_continent_id_continents_id_fk` FOREIGN KEY (`continent_id`) REFERENCES `continents`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `currencies` ADD CONSTRAINT `currencies_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `documents` ADD CONSTRAINT `documents_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `documents` ADD CONSTRAINT `documents_checklist_item_id_checklist_items_id_fk` FOREIGN KEY (`checklist_item_id`) REFERENCES `checklist_items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `documents` ADD CONSTRAINT `documents_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_cards` ADD CONSTRAINT `employee_cards_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_cards` ADD CONSTRAINT `employee_cards_issued_by_id_users_id_fk` FOREIGN KEY (`issued_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_assigned_to_id_users_id_fk` FOREIGN KEY (`assigned_to_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `exchange_rates` ADD CONSTRAINT `exchange_rates_currency_currencies_code_fk` FOREIGN KEY (`currency`) REFERENCES `currencies`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `exchange_rates` ADD CONSTRAINT `exchange_rates_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_account_id_ledger_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `ledger_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_paid_from_id_ledger_accounts_id_fk` FOREIGN KEY (`paid_from_id`) REFERENCES `ledger_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_recorded_by_id_users_id_fk` FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_country_id_countries_id_fk` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_university_id_universities_id_fk` FOREIGN KEY (`university_id`) REFERENCES `universities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_program_id_programs_id_fk` FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_visa_category_id_visa_categories_id_fk` FOREIGN KEY (`visa_category_id`) REFERENCES `visa_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_rules` ADD CONSTRAINT `fee_rules_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `historical_payments` ADD CONSTRAINT `historical_payments_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `historical_payments` ADD CONSTRAINT `historical_payments_evidence_file_id_case_files_id_fk` FOREIGN KEY (`evidence_file_id`) REFERENCES `case_files`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `historical_payments` ADD CONSTRAINT `historical_payments_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `historical_payments` ADD CONSTRAINT `historical_payments_validated_by_id_users_id_fk` FOREIGN KEY (`validated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `historical_payments` ADD CONSTRAINT `historical_payments_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `jobs` ADD CONSTRAINT `jobs_country_id_countries_id_fk` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `jobs` ADD CONSTRAINT `jobs_category_id_job_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `job_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_recorded_by_id_users_id_fk` FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_entry_id_journal_entries_id_fk` FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_account_id_ledger_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `ledger_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_requests` ADD CONSTRAINT `loan_requests_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_requests` ADD CONSTRAINT `loan_requests_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_requests` ADD CONSTRAINT `loan_requests_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_requests` ADD CONSTRAINT `loan_requests_decided_by_id_users_id_fk` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_requests` ADD CONSTRAINT `loan_requests_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `messages` ADD CONSTRAINT `messages_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `messages` ADD CONSTRAINT `messages_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_submissions` ADD CONSTRAINT `payment_submissions_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_submissions` ADD CONSTRAINT `payment_submissions_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_submissions` ADD CONSTRAINT `payment_submissions_submitted_by_id_users_id_fk` FOREIGN KEY (`submitted_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_submissions` ADD CONSTRAINT `payment_submissions_reviewed_by_id_users_id_fk` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_submissions` ADD CONSTRAINT `payment_submissions_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_recorded_by_id_users_id_fk` FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `programs` ADD CONSTRAINT `programs_university_id_universities_id_fk` FOREIGN KEY (`university_id`) REFERENCES `universities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `promotions` ADD CONSTRAINT `promotions_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reconciliations` ADD CONSTRAINT `reconciliations_account_id_ledger_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `ledger_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reconciliations` ADD CONSTRAINT `reconciliations_adjustment_id_accounting_adjustments_id_fk` FOREIGN KEY (`adjustment_id`) REFERENCES `accounting_adjustments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reconciliations` ADD CONSTRAINT `reconciliations_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_client_id_users_id_fk` FOREIGN KEY (`client_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_consultant_reviewed_by_id_users_id_fk` FOREIGN KEY (`consultant_reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_finance_reviewed_by_id_users_id_fk` FOREIGN KEY (`finance_reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_admin_decided_by_id_users_id_fk` FOREIGN KEY (`admin_decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_decided_by_id_users_id_fk` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_processed_by_id_users_id_fk` FOREIGN KEY (`processed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_initial_decided_by_id_users_id_fk` FOREIGN KEY (`initial_decided_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_form_reviewed_by_id_users_id_fk` FOREIGN KEY (`form_reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `requirement_items` ADD CONSTRAINT `requirement_items_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `requirement_items` ADD CONSTRAINT `requirement_items_program_id_programs_id_fk` FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `requirement_items` ADD CONSTRAINT `requirement_items_visa_guidance_id_visa_guidance_id_fk` FOREIGN KEY (`visa_guidance_id`) REFERENCES `visa_guidance`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settings` ADD CONSTRAINT `settings_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `universities` ADD CONSTRAINT `universities_country_id_countries_id_fk` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_cases` ADD CONSTRAINT `visa_cases_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_cases` ADD CONSTRAINT `visa_cases_category_id_visa_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `visa_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_estimates` ADD CONSTRAINT `visa_estimates_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_estimates` ADD CONSTRAINT `visa_estimates_set_by_id_users_id_fk` FOREIGN KEY (`set_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_form_responses` ADD CONSTRAINT `visa_form_responses_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_form_responses` ADD CONSTRAINT `visa_form_responses_form_id_visa_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `visa_forms`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_form_responses` ADD CONSTRAINT `visa_form_responses_issued_by_id_users_id_fk` FOREIGN KEY (`issued_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_form_responses` ADD CONSTRAINT `visa_form_responses_reviewed_by_id_users_id_fk` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_forms` ADD CONSTRAINT `visa_forms_category_id_visa_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `visa_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_forms` ADD CONSTRAINT `visa_forms_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_guidance` ADD CONSTRAINT `visa_guidance_category_id_visa_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `visa_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visa_guidance` ADD CONSTRAINT `visa_guidance_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activities_application_idx` ON `activities` (`application_id`);--> statement-breakpoint
CREATE INDEX `activities_created_idx` ON `activities` (`created_at`);--> statement-breakpoint
CREATE INDEX `amendments_application_idx` ON `amendment_requests` (`application_id`);--> statement-breakpoint
CREATE INDEX `updates_application_idx` ON `application_updates` (`application_id`);--> statement-breakpoint
CREATE INDEX `applications_client_idx` ON `applications` (`client_id`);--> statement-breakpoint
CREATE INDEX `applications_consultant_idx` ON `applications` (`consultant_id`);--> statement-breakpoint
CREATE INDEX `applications_status_stage_idx` ON `applications` (`status`,`stage`);--> statement-breakpoint
CREATE INDEX `appointments_application_idx` ON `appointments` (`application_id`);--> statement-breakpoint
CREATE INDEX `assignment_history_app_idx` ON `assignment_history` (`application_id`);--> statement-breakpoint
CREATE INDEX `assignment_requests_app_idx` ON `assignment_requests` (`application_id`);--> statement-breakpoint
CREATE INDEX `assignment_requests_status_idx` ON `assignment_requests` (`status`);--> statement-breakpoint
CREATE INDEX `case_files_app_idx` ON `case_files` (`application_id`,`kind`);--> statement-breakpoint
CREATE INDEX `checklist_application_idx` ON `checklist_items` (`application_id`);--> statement-breakpoint
CREATE INDEX `commission_payments_consultant_idx` ON `commission_payments` (`consultant_id`);--> statement-breakpoint
CREATE INDEX `commissions_consultant_idx` ON `commissions` (`consultant_id`);--> statement-breakpoint
CREATE INDEX `contracts_application_idx` ON `contracts` (`application_id`);--> statement-breakpoint
CREATE INDEX `conversations_application_idx` ON `conversations` (`application_id`);--> statement-breakpoint
CREATE INDEX `documents_application_idx` ON `documents` (`application_id`);--> statement-breakpoint
CREATE INDEX `email_log_created_idx` ON `email_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `enquiries_status_idx` ON `enquiries` (`status`);--> statement-breakpoint
CREATE INDEX `exchange_rates_lookup` ON `exchange_rates` (`currency`,`effective_from`);--> statement-breakpoint
CREATE INDEX `fee_rules_service_idx` ON `fee_rules` (`service`,`active`);--> statement-breakpoint
CREATE INDEX `historical_payments_app_idx` ON `historical_payments` (`application_id`);--> statement-breakpoint
CREATE INDEX `invoices_application_idx` ON `invoices` (`application_id`);--> statement-breakpoint
CREATE INDEX `jobs_country_status_idx` ON `jobs` (`country_id`,`status`);--> statement-breakpoint
CREATE INDEX `jobs_category_idx` ON `jobs` (`category_id`);--> statement-breakpoint
CREATE INDEX `journal_date_idx` ON `journal_entries` (`entry_date`);--> statement-breakpoint
CREATE INDEX `journal_lines_entry_idx` ON `journal_lines` (`entry_id`);--> statement-breakpoint
CREATE INDEX `journal_lines_account_idx` ON `journal_lines` (`account_id`);--> statement-breakpoint
CREATE INDEX `loan_requests_app_idx` ON `loan_requests` (`application_id`);--> statement-breakpoint
CREATE INDEX `loan_requests_status_idx` ON `loan_requests` (`status`);--> statement-breakpoint
CREATE INDEX `messages_conversation_idx` ON `messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_user_idx` ON `notifications` (`user_id`,`read_at`);--> statement-breakpoint
CREATE INDEX `notifications_role_idx` ON `notifications` (`role`,`read_at`);--> statement-breakpoint
CREATE INDEX `payment_submissions_status_idx` ON `payment_submissions` (`status`);--> statement-breakpoint
CREATE INDEX `payment_submissions_invoice_idx` ON `payment_submissions` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `payments_invoice_idx` ON `payments` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `programs_university_status_idx` ON `programs` (`university_id`,`status`);--> statement-breakpoint
CREATE INDEX `refunds_application_idx` ON `refund_requests` (`application_id`);--> statement-breakpoint
CREATE INDEX `refunds_status_idx` ON `refund_requests` (`status`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `universities_country_idx` ON `universities` (`country_id`);--> statement-breakpoint
CREATE INDEX `visa_estimates_app_idx` ON `visa_estimates` (`application_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `visa_forms_lookup` ON `visa_forms` (`category_id`,`destination_iso`);--> statement-breakpoint
CREATE INDEX `visa_guidance_lookup_idx` ON `visa_guidance` (`destination_iso`,`category_id`,`status`);