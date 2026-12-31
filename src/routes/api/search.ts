import { createFileRoute } from "@tanstack/react-router";
import { cosineDistance, sql } from "drizzle-orm";

import { apiAuthMiddleware } from "#/middleware/auth.ts";
import db from "#/lib/db.server";
import { apiLogger } from "#/lib/logger.server.ts";
import { embed } from "#/utils/embedding.server";
import { Genre, Status } from "#/utils/types.ts";
import {
  PAGE_SIZE,
  parseGenre,
  parsePage,
  parseStatus,
  toAPIManga,
} from "#/utils/api.server.ts";

export const Route = createFileRoute("/api/search")({
  server: {
    middleware: [apiAuthMiddleware],
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;

        const search = params.get("query")?.trim();
        if (!search) {
          throw new Response("Missing search query", { status: 400 });
        }
        const page = parsePage(params.get("page"));
        const genre = parseGenre(params.get("genre"));
        const status = parseStatus(params.get("status"));
        const isAuthor = params.get("isAuthor") === "true";
        const sortByUpdateTime = params.get("sortBy") === "updateTime";
        const searchPattern = `%${search}%`;

        // Embedding search ranks the catalog. Date sorting needs title matches.
        let searchEmbedding: number[] | null = null;
        if (!isAuthor && !sortByUpdateTime) {
          try {
            searchEmbedding = await embed(search);
          } catch (err) {
            apiLogger.warn({ err }, "failed to embed search query");
          }
        }

        const rows = await db.query.manga.findMany({
          columns: { id: true, title: true, status: true, authors: true },
          where: {
            status: status !== Status.Any ? status : undefined,
            genres:
              genre !== Genre.All ? { arrayContains: [genre] } : undefined,
            title:
              sortByUpdateTime && !isAuthor
                ? { ilike: searchPattern }
                : undefined,
            RAW: isAuthor
              ? (manga) =>
                  sql`EXISTS (
                    SELECT 1
                    FROM unnest(${manga.authors}) AS author
                    WHERE author ILIKE ${searchPattern}
                  )`
              : undefined,
          },
          with: {
            cover: { columns: { id: true } },
            chapterGroups: {
              orderBy: { sequence: "asc" },
              limit: 1,
              with: {
                chapters: {
                  columns: { id: true, title: true, locked: true },
                  orderBy: { sequence: "desc" },
                  limit: 1,
                },
              },
            },
          },
          orderBy: searchEmbedding
            ? (t, { asc }) => asc(cosineDistance(t.embedding, searchEmbedding!))
            : { updatedAt: "desc", id: "asc" },
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        });

        return Response.json(rows.map(toAPIManga));
      },
    },
  },
});
