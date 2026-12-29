CREATE TABLE "sync_reading_time" (
	"user_id" text,
	"revision" bigint NOT NULL,
	"datetime" bigint NOT NULL,
	"deleted" boolean NOT NULL,
	"plugin_id" text,
	"manga_id" text,
	"hour" bigint,
	"duration" bigint,
	CONSTRAINT "sync_reading_time_pkey" PRIMARY KEY("user_id","plugin_id","manga_id","hour")
);
--> statement-breakpoint
ALTER TABLE "sync_account" ADD COLUMN "reading_time_clear_datetime" bigint;--> statement-breakpoint
ALTER TABLE "sync_account" ADD COLUMN "reading_time_clear_revision" bigint;--> statement-breakpoint
ALTER TABLE "sync_collection" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "sync_collection" ADD COLUMN "is_private" boolean;--> statement-breakpoint
ALTER TABLE "sync_progress" ADD COLUMN "percentage" double precision;--> statement-breakpoint
CREATE INDEX "sync_reading_time_revision_idx" ON "sync_reading_time" ("user_id","revision");--> statement-breakpoint
ALTER TABLE "sync_reading_time" ADD CONSTRAINT "sync_reading_time_user_id_sync_account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sync_account"("user_id") ON DELETE CASCADE;