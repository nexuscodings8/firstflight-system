-- One current stage and status per application.
-- 1) Review existing applications and list the ones whose stage and status contradict each other.
-- 2) Correct them, writing one history entry per correction (the earlier values stay in that entry; nothing is deleted).
-- 3) Add the database rules so no contradictory combination can be saved again.
CREATE TABLE `_status_repair` (
  `id` varchar(36) NOT NULL PRIMARY KEY,
  `reference` varchar(255) NOT NULL,
  `old_stage` varchar(40) NOT NULL,
  `old_status` varchar(40) NOT NULL,
  `old_completed_at` datetime(3) NULL,
  `new_stage` varchar(40) NOT NULL,
  `new_completed_at` datetime(3) NULL,
  `why` varchar(255) NOT NULL
);
--> statement-breakpoint
-- (a) At the Completed stage but not completed (active, on hold, not eligible, unsuccessful or withdrawn): the status
--     is kept; the stage goes back to where it was before it was set to Completed (from the history), else Final collection.
INSERT INTO `_status_repair` (`id`, `reference`, `old_stage`, `old_status`, `old_completed_at`, `new_stage`, `new_completed_at`, `why`)
SELECT a.`id`, a.`reference`, a.`stage`, a.`status`, a.`completed_at`,
  COALESCE((SELECT JSON_VALUE(ac.`changes`, '$.stage[0]') FROM `activities` ac
            WHERE ac.`application_id` = a.`id` AND JSON_VALUE(ac.`changes`, '$.stage[1]') = 'COMPLETED'
              AND JSON_VALUE(ac.`changes`, '$.stage[0]') IN ('SUBMITTED', 'ELIGIBILITY_REVIEW', 'INITIAL_PAYMENT', 'DOCUMENT_SIGNING', 'PROCESSING', 'GETTING_OFFER', 'VISA_PROCESSING', 'FINAL_COLLECTION')
            ORDER BY ac.`created_at` DESC LIMIT 1), 'FINAL_COLLECTION'),
  NULL, CONCAT('stage Completed while the status was ', a.`status`)
FROM `applications` a WHERE a.`stage` = 'COMPLETED' AND a.`status` <> 'COMPLETED';
--> statement-breakpoint
-- (b) Completed status at another stage: completed is the recorded outcome, so the stage becomes Completed.
--     The completion date is kept, or taken from the history (else the time of this correction).
INSERT INTO `_status_repair` (`id`, `reference`, `old_stage`, `old_status`, `old_completed_at`, `new_stage`, `new_completed_at`, `why`)
SELECT a.`id`, a.`reference`, a.`stage`, a.`status`, a.`completed_at`, 'COMPLETED',
  COALESCE(a.`completed_at`, (SELECT ac.`created_at` FROM `activities` ac WHERE ac.`application_id` = a.`id` AND JSON_VALUE(ac.`changes`, '$.status[1]') = 'COMPLETED' ORDER BY ac.`created_at` DESC LIMIT 1), NOW(3)),
  CONCAT('status Completed while the stage was ', a.`stage`)
FROM `applications` a WHERE a.`status` = 'COMPLETED' AND a.`stage` <> 'COMPLETED';
--> statement-breakpoint
-- (c) Completed without a completion date: the date is taken from the history (else the time of this correction).
INSERT INTO `_status_repair` (`id`, `reference`, `old_stage`, `old_status`, `old_completed_at`, `new_stage`, `new_completed_at`, `why`)
SELECT a.`id`, a.`reference`, a.`stage`, a.`status`, NULL, 'COMPLETED',
  COALESCE((SELECT ac.`created_at` FROM `activities` ac WHERE ac.`application_id` = a.`id` AND JSON_VALUE(ac.`changes`, '$.status[1]') = 'COMPLETED' ORDER BY ac.`created_at` DESC LIMIT 1), NOW(3)),
  'completed without a completion date'
FROM `applications` a WHERE a.`status` = 'COMPLETED' AND a.`stage` = 'COMPLETED' AND a.`completed_at` IS NULL;
--> statement-breakpoint
-- (d) A completion date on an application that is not completed (and not already listed): the date is cleared.
INSERT INTO `_status_repair` (`id`, `reference`, `old_stage`, `old_status`, `old_completed_at`, `new_stage`, `new_completed_at`, `why`)
SELECT a.`id`, a.`reference`, a.`stage`, a.`status`, a.`completed_at`, a.`stage`, NULL, CONCAT('completion date while the status was ', a.`status`)
FROM `applications` a WHERE a.`status` <> 'COMPLETED' AND a.`stage` <> 'COMPLETED' AND a.`completed_at` IS NOT NULL;
--> statement-breakpoint
UPDATE `applications` a JOIN `_status_repair` r ON BINARY r.`id` = BINARY a.`id` SET a.`stage` = r.`new_stage`, a.`completed_at` = r.`new_completed_at`;
--> statement-breakpoint
INSERT INTO `activities` (`id`, `actor_id`, `action`, `entity_type`, `entity_id`, `application_id`, `summary`, `changes`, `created_at`)
SELECT UUID(), NULL, 'application.status_corrected', 'application', r.`id`, r.`id`,
  CONCAT(r.`reference`, ': corrected automatically to keep one current stage and status (', LOWER(REPLACE(r.`why`, '_', ' ')), '). Now ',
         IF(r.`new_stage` = 'COMPLETED', 'completed', CONCAT(LOWER(REPLACE(r.`old_status`, '_', ' ')), ' at ', LOWER(REPLACE(r.`new_stage`, '_', ' ')))),
         IF(r.`new_completed_at` <=> r.`old_completed_at`, '', CONCAT('; completion date changed from ', IFNULL(DATE_FORMAT(r.`old_completed_at`, '%d %b %Y'), 'none'), ' to ', IFNULL(DATE_FORMAT(r.`new_completed_at`, '%d %b %Y'), 'none'))), '.'),
  JSON_OBJECT('stage', JSON_ARRAY(r.`old_stage`, r.`new_stage`), 'status', JSON_ARRAY(r.`old_status`, r.`old_status`),
              'completedAt', JSON_ARRAY(DATE_FORMAT(r.`old_completed_at`, '%Y-%m-%dT%H:%i:%s.%fZ'), DATE_FORMAT(r.`new_completed_at`, '%Y-%m-%dT%H:%i:%s.%fZ'))),
  NOW(3)
FROM `_status_repair` r;
--> statement-breakpoint
DROP TABLE `_status_repair`;
--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_completed_stage_status` CHECK ((`stage` = 'COMPLETED') = (`status` = 'COMPLETED'));--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_completed_date` CHECK ((`status` = 'COMPLETED') = (`completed_at` IS NOT NULL));
