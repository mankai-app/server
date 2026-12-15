import { createFileRoute } from "@tanstack/react-router";

import db from "#/lib/db.server.ts";
import { apiLogger } from "#/lib/logger.server.ts";
import { apiAuthMiddleware } from "#/middleware/auth.ts";
import { getJwtSecret } from "#/utils/jwt.server.ts";
import { createSyncStore } from "#/utils/sync.server.ts";
import {
  fetchMangaSnapshotsSchema,
  SyncUnauthorizedError,
  updateMangaSnapshotsSchema,
} from "#/utils/syncProtocol.ts";

async function handleSnapshotFn(request: Request, userId: string) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  try {
    const store = createSyncStore(db, getJwtSecret());
    if (request.method === "PUT") {
      const parsed = updateMangaSnapshotsSchema.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { error: "Invalid snapshot update" },
          { status: 400 },
        );
      }

      await store.updateMangaSnapshotsFn(userId, parsed.data);
      return new Response(null, { status: 204 });
    }

    const parsed = fetchMangaSnapshotsSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid snapshot fetch" },
        { status: 400 },
      );
    }

    return Response.json(
      await store.fetchMangaSnapshotsFn(userId, parsed.data),
    );
  } catch (error) {
    if (error instanceof SyncUnauthorizedError) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    apiLogger.error(
      { err: error, method: request.method },
      "failed to handle manga snapshots",
    );
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/snapshot")({
  server: {
    middleware: [apiAuthMiddleware],
    handlers: {
      PUT: ({ request, context }) => handleSnapshotFn(request, context.userId),
      POST: ({ request, context }) => handleSnapshotFn(request, context.userId),
    },
  },
});
