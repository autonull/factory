CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` text,
	`execution_id` text,
	`type` text NOT NULL,
	`level` text DEFAULT 'info' NOT NULL,
	`payload` text,
	`ts` integer DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE INDEX `events_project_idx` ON `events` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `events_execution_idx` ON `events` (`execution_id`,`id`);--> statement-breakpoint
CREATE INDEX `events_type_idx` ON `events` (`type`,`id`);--> statement-breakpoint
CREATE TABLE `executions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`task_id` text,
	`model_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`template` text NOT NULL,
	`review_of_execution_id` text,
	`status` text DEFAULT 'starting' NOT NULL,
	`opencode_session_id` text,
	`pid` integer,
	`slot_released` integer DEFAULT false NOT NULL,
	`streaming_enabled` integer DEFAULT true NOT NULL,
	`base_sha` text,
	`head_sha` text,
	`prompt_digest` text,
	`exit_code` integer,
	`error` text,
	`output_ref` text,
	`meta` text DEFAULT '{}' NOT NULL,
	`started_at` integer DEFAULT (unixepoch() * 1000),
	`ended_at` integer,
	`duration_ms` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`model_id`) REFERENCES `models`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `executions_project_idx` ON `executions` (`project_id`);--> statement-breakpoint
CREATE INDEX `executions_task_idx` ON `executions` (`task_id`);--> statement-breakpoint
CREATE INDEX `executions_status_idx` ON `executions` (`status`);--> statement-breakpoint
CREATE TABLE `interventions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`task_id` text,
	`execution_id` text,
	`reason` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`details` text,
	`resolution` text,
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`resolved_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `interventions_open_idx` ON `interventions` (`project_id`,`status`,`reason`);--> statement-breakpoint
CREATE TABLE `maintenance_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`prompt` text NOT NULL,
	`schedule` text DEFAULT 'on_idle' NOT NULL,
	`cooldown_minutes` integer DEFAULT 1440 NOT NULL,
	`max_executions` integer,
	`execution_count` integer DEFAULT 0 NOT NULL,
	`last_run_at` integer,
	`enabled` integer DEFAULT true NOT NULL,
	`meta` text DEFAULT '{}',
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`updated_at` integer DEFAULT (unixepoch() * 1000),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `maintenance_jobs_project_idx` ON `maintenance_jobs` (`project_id`,`enabled`);--> statement-breakpoint
CREATE TABLE `models` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`identifier` text NOT NULL,
	`display_name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`availability` text DEFAULT 'unknown' NOT NULL,
	`cooldown_until` integer,
	`meta` text DEFAULT '{}',
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`updated_at` integer DEFAULT (unixepoch() * 1000),
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `models_ident_idx` ON `models` (`provider_id`,`identifier`);--> statement-breakpoint
CREATE INDEX `models_enabled_priority_idx` ON `models` (`enabled`,`priority`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`repo_path` text NOT NULL,
	`remote_url` text,
	`default_branch` text DEFAULT 'main' NOT NULL,
	`language` text,
	`package_manager` text,
	`config` text NOT NULL,
	`meta` text DEFAULT '{}' NOT NULL,
	`state` text DEFAULT 'idle' NOT NULL,
	`current_task_id` text,
	`current_execution_id` text,
	`current_verification_run_id` text,
	`last_error` text,
	`state_entered_at` integer DEFAULT (unixepoch() * 1000),
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`updated_at` integer DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `projects_repo_idx` ON `projects` (`repo_path`);--> statement-breakpoint
CREATE INDEX `projects_state_idx` ON `projects` (`state`);--> statement-breakpoint
CREATE TABLE `providers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`connection` text DEFAULT 'default' NOT NULL,
	`type` text DEFAULT 'api' NOT NULL,
	`max_concurrency` integer DEFAULT 1 NOT NULL,
	`current_concurrency` integer DEFAULT 0 NOT NULL,
	`health` text DEFAULT 'unknown' NOT NULL,
	`meta` text DEFAULT '{}',
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`updated_at` integer DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `providers_name_conn_idx` ON `providers` (`name`,`connection`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text DEFAULT 'todo' NOT NULL,
	`path` text NOT NULL,
	`maintenance_job_id` text,
	`queue_position` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`continuation_count` integer DEFAULT 0 NOT NULL,
	`review_count` integer DEFAULT 0 NOT NULL,
	`failure_count` integer DEFAULT 0 NOT NULL,
	`execution_count` integer DEFAULT 0 NOT NULL,
	`current_execution_id` text,
	`meta` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000),
	`updated_at` integer DEFAULT (unixepoch() * 1000),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tasks_queue_idx` ON `tasks` (`project_id`,`kind`,`status`,`queue_position`);--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);--> statement-breakpoint
CREATE TABLE `verification_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`task_id` text,
	`trigger` text DEFAULT 'gate' NOT NULL,
	`base_sha` text,
	`input_hash` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`summary` text,
	`started_at` integer DEFAULT (unixepoch() * 1000),
	`ended_at` integer,
	`duration_ms` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `verification_runs_hash_idx` ON `verification_runs` (`project_id`,`input_hash`,`status`);