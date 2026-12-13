CREATE TABLE `request_details` (
	`log_id` integer PRIMARY KEY NOT NULL,
	`request_headers` text NOT NULL,
	`request_body` text,
	`request_body_size` integer DEFAULT 0 NOT NULL,
	`request_body_truncated` integer DEFAULT false NOT NULL,
	`response_headers` text NOT NULL,
	`response_body` text,
	`response_body_size` integer DEFAULT 0 NOT NULL,
	`response_body_truncated` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`log_id`) REFERENCES `traffic_logs`(`id`) ON UPDATE no action ON DELETE cascade
);
