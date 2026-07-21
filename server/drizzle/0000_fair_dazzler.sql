CREATE TABLE `traffic_log_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tunnel_id` text NOT NULL,
	`timestamp` integer NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`status_code` integer NOT NULL,
	`response_time_ms` real NOT NULL,
	`visitor_ip` text,
	`visitor_country` text,
	`snapshot_at` integer NOT NULL,
	FOREIGN KEY (`tunnel_id`) REFERENCES `tunnels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `traffic_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tunnel_id` text NOT NULL,
	`timestamp` integer NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`status_code` integer NOT NULL,
	`response_time_ms` real NOT NULL,
	`visitor_ip` text,
	`visitor_country` text,
	`bytes_transferred` integer DEFAULT 0,
	FOREIGN KEY (`tunnel_id`) REFERENCES `tunnels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `traffic_rollups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tunnel_id` text NOT NULL,
	`bucket_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`avg_response_time_ms` real DEFAULT 0 NOT NULL,
	`count_2xx` integer DEFAULT 0 NOT NULL,
	`count_3xx` integer DEFAULT 0 NOT NULL,
	`count_4xx` integer DEFAULT 0 NOT NULL,
	`count_5xx` integer DEFAULT 0 NOT NULL,
	`bytes_transferred` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`tunnel_id`) REFERENCES `tunnels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `tunnels` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`local_port` integer NOT NULL,
	`protocol` text DEFAULT 'http' NOT NULL,
	`custom_hostname` text,
	`public_url` text,
	`status` text DEFAULT 'starting' NOT NULL,
	`cloudflared_pid` integer,
	`created_at` integer NOT NULL,
	`stopped_at` integer
);
