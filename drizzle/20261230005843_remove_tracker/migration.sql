ALTER TABLE "tracking_chapter" DROP CONSTRAINT "tracking_chapter_KGaFg2vistOH_fkey";--> statement-breakpoint
ALTER TABLE "tracking_chapter_group" DROP CONSTRAINT "tracking_chapter_group_yA55PaVji4xb_fkey";--> statement-breakpoint
ALTER TABLE "tracking_image" DROP CONSTRAINT "tracking_image_8SrLGOs8YcTf_fkey";--> statement-breakpoint
ALTER TABLE "tracking_manga_request" DROP CONSTRAINT "tracking_manga_request_o0fT51hARhX4_fkey";--> statement-breakpoint
DROP TABLE "tracking_chapter";--> statement-breakpoint
DROP TABLE "tracking_chapter_group";--> statement-breakpoint
DROP TABLE "tracking_image";--> statement-breakpoint
DROP TABLE "tracking_manga";--> statement-breakpoint
DROP TABLE "tracking_manga_request";--> statement-breakpoint
DROP TYPE "tracking_status";