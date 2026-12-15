ALTER TABLE `tasks` RENAME TO `turns`;--> statement-breakpoint
ALTER TABLE `projects` RENAME COLUMN `current_task_id` TO `current_turn_id`;--> statement-breakpoint
ALTER TABLE `executions` RENAME COLUMN `task_id` TO `turn_id`;--> statement-breakpoint
ALTER TABLE `verification_runs` RENAME COLUMN `task_id` TO `turn_id`;--> statement-breakpoint
ALTER TABLE `interventions` RENAME COLUMN `task_id` TO `turn_id`;--> statement-breakpoint
DROP INDEX `tasks_queue_idx`;--> statement-breakpoint
DROP INDEX `tasks_status_idx`;--> statement-breakpoint
DROP INDEX `executions_task_idx`;--> statement-breakpoint
CREATE INDEX `turns_queue_idx` ON `turns` (`project_id`,`kind`,`status`,`queue_position`);--> statement-breakpoint
CREATE INDEX `turns_status_idx` ON `turns` (`status`);--> statement-breakpoint
CREATE INDEX `executions_turn_idx` ON `executions` (`turn_id`);
