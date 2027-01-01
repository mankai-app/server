import { createFileRoute } from "@tanstack/react-router";
import { cosineDistance, sql } from "drizzle-orm";

import { apiAuthMiddleware } from "#/middleware/auth.ts";
import db from "#/lib/db.server";
import { apiLogger } from "#/lib/logger.server.ts";
import { embed } from "#/utils/embedding.server";
import {
  PAGE_SIZE,
  buildSortOrder,
  parsePage,
  parseSearchFilters,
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
        const { genres, status, isAuthor, sort } = parseSearchFilters(
          params.get("filters"),
        );
        const useEmbedding = !isAuthor && sort.field === "relevance";
        const searchPattern = `%${search}%`;

        // Embedding search ranks the catalog. Explicit sorting needs title matches.
        let searchEmbedding: number[] | null = null;
        if (useEmbedding) {
          try {
            searchEmbedding = await embed(search);
          } catch (err) {
            apiLogger.warn({ err }, "failed to embed search query");
          }
        }

        const rows = await db.query.manga.findMany({
          columns: { id: true, title: true, status: true, authors: true },
          where: {
            status,
            genres: genres.length > 0 ? { arrayContains: genres } : undefined,
            title:
              !useEmbedding && !isAuthor ? { ilike: searchPattern } : undefined,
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
            : buildSortOrder(
                sort.field === "relevance" ? "updatedAt" : sort.field,
                sort.ascending,
              ),
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        });

        return Response.json(rows.map(toAPIManga));
      },
    },
  },
});
