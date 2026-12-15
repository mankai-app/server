CREATE TABLE "sync_collection" (
	"user_id" text,
	"revision" bigint NOT NULL,
	"datetime" bigint NOT NULL,
	"deleted" boolean NOT NULL,
	"id" text,
	"name" text,
	"icon" text,
	CONSTRAINT "sync_collection_pkey" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "sync_manga_snapshot" (
	"plugin_id" text,
	"manga_id" text,
	"data" jsonb NOT NULL,
	CONSTRAINT "sync_manga_snapshot_pkey" PRIMARY KEY("plugin_id","manga_id")
);
--> statement-breakpoint
ALTER TABLE "sync_library" RENAME TO "sync_saved_manga";--> statement-breakpoint
ALTER TABLE "sync_browsable_plugin" RENAME COLUMN "source_id" TO "plugin_id";--> statement-breakpoint
ALTER TABLE "sync_browsable_plugin" RENAME COLUMN "url" TO "data";--> statement-breakpoint
ALTER TABLE "sync_plugin" RENAME COLUMN "source_id" TO "plugin_id";--> statement-breakpoint
ALTER TABLE "sync_progress" RENAME COLUMN "source_id" TO "plugin_id";--> statement-breakpoint
ALTER TABLE "sync_saved_manga" RENAME COLUMN "source_id" TO "plugin_id";--> statement-breakpoint
ALTER INDEX "sync_library_revision_idx" RENAME TO "sync_saved_manga_revision_idx";--> statement-breakpoint
ALTER TABLE "sync_saved_manga" ADD COLUMN "collection_id" text;--> statement-breakpoint
CREATE INDEX "sync_collection_revision_idx" ON "sync_collection" ("user_id","revision");--> statement-breakpoint
ALTER TABLE "sync_collection" ADD CONSTRAINT "sync_collection_user_id_sync_account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sync_account"("user_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sync_saved_manga" RENAME CONSTRAINT "sync_library_pkey" TO "sync_saved_manga_pkey";--> statement-breakpoint
ALTER TABLE "sync_saved_manga" RENAME CONSTRAINT "sync_library_user_id_sync_account_user_id_fkey" TO "sync_saved_manga_user_id_sync_account_user_id_fkey";