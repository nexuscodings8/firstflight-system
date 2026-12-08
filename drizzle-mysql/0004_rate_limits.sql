CREATE TABLE `rate_limits` (
	`k` varchar(64) NOT NULL,
	`n` int NOT NULL,
	`reset_at` datetime(3) NOT NULL,
	CONSTRAINT `rate_limits_k` PRIMARY KEY(`k`)
);
--> statement-breakpoint
CREATE INDEX `rate_limits_reset_idx` ON `rate_limits` (`reset_at`);