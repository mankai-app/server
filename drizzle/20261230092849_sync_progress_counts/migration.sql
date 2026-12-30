ALTER TABLE "sync_progress" ADD COLUMN "chapter_index" bigint;--> statement-breakpoint
ALTER TABLE "sync_progress" ADD COLUMN "chapter_count" bigint;--> statement-breakpoint
ALTER TABLE "sync_progress" ADD COLUMN "page_count" bigint;--> statement-breakpoint
ALTER TABLE "sync_progress" DROP COLUMN "percentage";