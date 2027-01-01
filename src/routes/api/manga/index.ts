import { createFileRoute } from "@tanstack/react-router";

import { apiAuthMiddleware } from "#/middleware/auth.ts";
import db from "#/lib/db.server";
import {
  PAGE_SIZE,
  buildSortOrder,
  parseListFilters,
  parsePage,
  toAPIManga,
  type APIManga,
} from "#/utils/api.server.ts";

export const Route = createFileRoute("/api/manga/")({
  server: {
    middleware: [apiAuthMiddleware],
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;

        const page = parsePage(params.get("page"));
        const { genres, status, sort } = parseListFilters(
          params.get("filters"),
        );

        const rows = await db.query.manga.findMany({
          columns: { id: true, title: true, status: true, authors: true },
          where: {
            status,
            genres: genres.length > 0 ? { arrayContains: genres } : undefined,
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
          orderBy: buildSortOrder(sort.field, sort.ascending),
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        });

        return Response.json(rows.map(toAPIManga));
      },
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

        if (!Array.isArray(body) || body.some((id) => typeof id !== "string")) {
          return Response.json(
            { message: "Expected a list of manga IDs" },
            { status: 400 },
          );
        }

        // Dedupe while preserving input order.
        const ids: string[] = [];
        const seen = new Set<string>();
        for (const id of body) {
          if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
          }
        }

        if (ids.length === 0) return Response.json([]);

        const rows = await db.query.manga.findMany({
          columns: { id: true, title: true, status: true, authors: true },
          where: { id: { in: ids } },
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
        });

        const byId = new Map(rows.map((row) => [row.id, toAPIManga(row)]));

        const items: APIManga[] = [];
        for (const id of ids) {
          const manga = byId.get(id);
          if (manga) items.push(manga);
        }

        return Response.json(items);
      },
    },
  },
});
