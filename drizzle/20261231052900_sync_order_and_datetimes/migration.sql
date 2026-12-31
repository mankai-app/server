ALTER TABLE "sync_collection" ADD COLUMN "order" bigint;--> statement-breakpoint
ALTER TABLE "sync_progress" ADD COLUMN "recorded_datetime" bigint;--> statement-breakpoint
ALTER TABLE "sync_saved_manga" ADD COLUMN "updates_datetime" bigint;