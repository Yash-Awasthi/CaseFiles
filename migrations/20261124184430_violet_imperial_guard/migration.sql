CREATE TABLE `submission_flags` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` integer NOT NULL,
	`participant_id` integer NOT NULL,
	`challenge_id` integer NOT NULL,
	`kind` text NOT NULL,
	`detail` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT `fk_submission_flags_event_id_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_submission_flags_participant_id_participants_id_fk` FOREIGN KEY (`participant_id`) REFERENCES `participants`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_submission_flags_challenge_id_challenges_id_fk` FOREIGN KEY (`challenge_id`) REFERENCES `challenges`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `submission_flags_unq` ON `submission_flags` (`event_id`,`participant_id`,`challenge_id`,`kind`);--> statement-breakpoint
CREATE INDEX `submission_flags_kind_idx` ON `submission_flags` (`event_id`,`kind`);