CREATE TABLE `daily_bars` (
	`stock_id` integer NOT NULL,
	`date` text NOT NULL,
	`open` real NOT NULL,
	`high` real NOT NULL,
	`low` real NOT NULL,
	`close` real NOT NULL,
	`adj_close` real NOT NULL,
	`volume` integer NOT NULL,
	PRIMARY KEY(`stock_id`, `date`),
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `label_snapshots` (
	`stock_id` integer NOT NULL,
	`trade_date` text NOT NULL,
	`label` text NOT NULL,
	`score` integer NOT NULL,
	`signals` text NOT NULL,
	PRIMARY KEY(`stock_id`, `trade_date`),
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `reason_cache` (
	`stock_id` integer PRIMARY KEY NOT NULL,
	`trade_date` text NOT NULL,
	`text` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `recommendations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`suggestion_line_id` integer,
	`stock_id` integer NOT NULL,
	`action` text NOT NULL,
	`price_at_rec` real NOT NULL,
	`rec_date` text NOT NULL,
	`deadline_date` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`trade_id` integer,
	FOREIGN KEY (`suggestion_line_id`) REFERENCES `suggestion_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `recommendations_stock_status_idx` ON `recommendations` (`stock_id`,`status`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticker` text NOT NULL,
	`market` text NOT NULL,
	`name` text NOT NULL,
	`sector` text NOT NULL,
	`on_list` integer DEFAULT true NOT NULL,
	`is_index` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stocks_ticker_unique` ON `stocks` (`ticker`);--> statement-breakpoint
CREATE TABLE `suggestion_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`suggestion_id` integer NOT NULL,
	`stock_id` integer NOT NULL,
	`weight_bp` integer NOT NULL,
	`qty_micro` integer NOT NULL,
	`price` real NOT NULL,
	`cost_minor` integer NOT NULL,
	`fee_minor` integer NOT NULL,
	`tracked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`suggestion_id`) REFERENCES `suggestions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `suggestions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`trade_date` text NOT NULL,
	`market` text NOT NULL,
	`budget_minor` integer NOT NULL,
	`risk` text NOT NULL,
	`fee_rule` text NOT NULL,
	`cash_minor` integer NOT NULL,
	`summary` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `trades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`stock_id` integer NOT NULL,
	`side` text NOT NULL,
	`qty_micro` integer NOT NULL,
	`price` real NOT NULL,
	`fee_minor` integer DEFAULT 0 NOT NULL,
	`recommendation_id` integer,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`stock_id`) REFERENCES `stocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trades_stock_idx` ON `trades` (`stock_id`,`date`);