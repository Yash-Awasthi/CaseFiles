ALTER TABLE `events` ADD `keep_data` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `ended_at` integer;--> statement-breakpoint
ALTER TABLE `events` ADD `purged_at` integer;