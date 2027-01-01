import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiAuthMiddleware } from "#/middleware/auth.ts";
import db from "#/lib/db.server";
import { Status } from "#/utils/types.ts";
import type { APIManga } from "#/utils/api.server.ts";

const mangaUpdateProgressSchema = z.object({
  chapterId: z.string().min(1),
  chapterTitle: z.string().optional(),
  chapterIndex: z.number().int().min(0),
  chapterCount: z.number().int().min(0),
});

const mangaUpdateRequestSchema = z.object({
  id: z.string().min(1),
  latestChapter: z.object({
    id: z.string().min(1),
    title: z.string().optional(),
    locked: z.boolean().optional(),
  }),
  progress: mangaUpdateProgressSchema.optional(),
});

const mangaUpdatesRequestSchema = z.array(mangaUpdateRequestSchema);

interface MangaUpdateProgressResponse {
  chapterIndex?: number;
  chapterCount?: number;
}

interface MangaUpdateResponse {
  id: string;
  updates: boolean;
  manga?: APIManga;
  progress?: MangaUpdateProgressResponse;
}

export const Route = createFileRoute("/api/manga/updates")({
  server: {
    middleware: [apiAuthMiddleware],
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json(
            { message: "Invalid JSON body" },
            { status: 400 },
          );
        }

        const parsed = mangaUpdatesRequestSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { message: "Invalid manga updates request" },
            { status: 400 },
          );
        }

        const entries = parsed.data;
        if (entries.length === 0) {
          return Response.json([]);
        }

        const ids = Array.from(new Set(entries.map((entry) => entry.id)));

        const rows = await db.query.manga.findMany({
          columns: { id: true, title: true, status: true, authors: true },
          where: { id: { in: ids } },
          with: {
            cover: { columns: { id: true } },
            chapterGroups: {
              orderBy: { sequence: "asc" },
              with: {
                chapters: {
                  columns: { id: true, title: true, locked: true },
                  orderBy: { sequence: "asc" },
                },
              },
            },
          },
        });

        const byId = new Map(rows.map((row) => [row.id, row]));
        const seen = new Set<string>();
        const results: MangaUpdateResponse[] = [];

        for (const entry of entries) {
          if (seen.has(entry.id)) continue;
          seen.add(entry.id);

          const row = byId.get(entry.id);
          if (!row) continue;

          let latest:
            { id: string; title: string | null; locked: boolean } | undefined;
          for (const group of row.chapterGroups) {
            if (group.chapters.length > 0) {
              latest = group.chapters[group.chapters.length - 1];
              break;
            }
          }

          const mangaItem: APIManga = { id: row.id };
          if (row.title) mangaItem.title = row.title;
          if (row.cover?.id) {
            mangaItem.cover = `/image/manga/${row.cover.id}.webp`;
          }
          if (row.status != null) mangaItem.status = row.status as Status;
          if (latest) {
            mangaItem.latestChapter = {
              id: latest.id,
              title: latest.title ?? undefined,
              locked: latest.locked,
            };
          }
          if (row.authors?.length) mangaItem.authors = row.authors;

          const updates =
            latest != null && latest.id !== entry.latestChapter.id;

          let progress: MangaUpdateProgressResponse | undefined;
          if (entry.progress) {
            for (const group of row.chapterGroups) {
              const chapterIndex = group.chapters.findIndex(
                (ch) => ch.id === entry.progress!.chapterId,
              );
              if (chapterIndex !== -1) {
                progress = {
                  chapterIndex,
                  chapterCount: group.chapters.length,
                };
                break;
              }
            }
          }

          const item: MangaUpdateResponse = {
            id: row.id,
            updates,
            manga: mangaItem,
          };
          if (progress) item.progress = progress;
          results.push(item);
        }

        return Response.json(results);
      },
    },
  },
});
