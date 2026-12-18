TRUNCATE TABLE "sync_manga_snapshot";
--> statement-breakpoint
ALTER TABLE "sync_manga_snapshot" ADD COLUMN "user_id" text NOT NULL;
--> statement-breakpoint
ALTER TABLE "sync_manga_snapshot" DROP CONSTRAINT "sync_manga_snapshot_pkey";
--> statement-breakpoint
ALTER TABLE "sync_manga_snapshot" ADD CONSTRAINT "sync_manga_snapshot_pkey" PRIMARY KEY ("user_id","plugin_id","manga_id");
--> statement-breakpoint
ALTER TABLE "sync_manga_snapshot" ADD CONSTRAINT "sync_manga_snapshot_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
