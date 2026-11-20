CREATE TABLE `teams` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` integer NOT NULL,
	`name` text NOT NULL,
	`captain_roll` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT `fk_teams_event_id_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `participants` ADD `team_id` integer REFERENCES teams(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `teams_event_name_unq` ON `teams` (`event_id`,`name`);