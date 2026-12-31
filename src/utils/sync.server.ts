import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, lte, sql, type SQL } from "drizzle-orm";
import type db from "#/lib/db.server.ts";
import {
  user,
  syncAccount as accounts,
  syncPlugin as plugins,
  syncBrowsablePlugin as browsablePlugins,
  syncCollection as collections,
  syncMangaSnapshot as mangaSnapshots,
  syncSavedManga as savedManga,
  syncProgress as progress,
  syncReadingTime as readingTime,
} from "#/db/schema.ts";
import {
  mutationSchema,
  SYNC_PAGE_SIZE,
  SyncError,
  SyncUnauthorizedError,
  type Change,
  type MangaKey,
  type MangaSnapshotEntry,
  type Mutation,
  type Result,
  type SyncRequest,
  type SyncResponse,
  type Target,
} from "#/utils/syncProtocol.ts";

type Cursor = { account: string; after: number };
type SyncTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function requireActiveUserFn(
  tx: SyncTransaction,
  account: string,
  lock: "share" | "update",
) {
  const [activeUser] = await tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, account), eq(user.isActive, true)))
    .for(lock);

  if (!activeUser) throw new SyncUnauthorizedError("Unauthorized");
}

const targetKey = (target: Target) =>
  JSON.stringify([
    target.type,
    "id" in target.key ? target.key.id : target.key.pluginId,
    "mangaId" in target.key ? target.key.mangaId : null,
    "hour" in target.key ? target.key.hour : null,
  ]);

const snapshotKey = ({ pluginId, mangaId }: MangaKey) =>
  JSON.stringify([pluginId, mangaId]);

type Metadata = { revision: number; datetime: number };

const metadata = (row: Metadata) => ({
  revision: String(row.revision),
  datetime: row.datetime,
});

function pluginChange(row: typeof plugins.$inferSelect): Change {
  const base = {
    ...metadata(row),
    type: "plugin" as const,
    key: { pluginId: row.pluginId },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: { url: row.url!, type: row.type! },
      };
}

function browsablePluginChange(
  row: typeof browsablePlugins.$inferSelect,
): Change {
  const base = {
    ...metadata(row),
    type: "browsableplugin" as const,
    key: { pluginId: row.pluginId },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: { data: row.data!, type: row.type! },
      };
}

function collectionChange(row: typeof collections.$inferSelect): Change {
  const base = {
    ...metadata(row),
    type: "collection" as const,
    key: { id: row.id },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: {
          name: row.name,
          icon: row.icon,
          color: row.color,
          isPrivate: row.isPrivate,
          order: row.order ?? 0,
        },
      };
}

function savedMangaChange(row: typeof savedManga.$inferSelect): Change {
  const base = {
    ...metadata(row),
    type: "savedManga" as const,
    key: { pluginId: row.pluginId, mangaId: row.mangaId },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: {
          updates: row.updates!,
          updatesDatetime: row.updatesDatetime ?? row.datetime,
          latestChapter: row.latestChapter!,
          collectionId: row.collectionId,
        },
      };
}

function progressChange(row: typeof progress.$inferSelect): Change {
  const base = {
    ...metadata(row),
    type: "progress" as const,
    key: { pluginId: row.pluginId, mangaId: row.mangaId },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: {
          chapterId: row.chapterId!,
          chapterTitle: row.chapterTitle,
          chapterIndex: row.chapterIndex ?? 0,
          chapterCount: row.chapterCount ?? 0,
          page: row.page!,
          pageCount: row.pageCount ?? 0,
          recordedDatetime: row.recordedDatetime ?? row.datetime,
        },
      };
}

function readingTimeChange(row: typeof readingTime.$inferSelect): Change {
  const base = {
    ...metadata(row),
    type: "readingTime" as const,
    key: { pluginId: row.pluginId, mangaId: row.mangaId, hour: row.hour },
  };

  return row.deleted
    ? { ...base, action: "delete" }
    : {
        ...base,
        action: "upsert",
        payload: {
          duration: row.duration!,
        },
      };
}

function clearChange(
  state: typeof accounts.$inferSelect,
  type: "progress" | "readingTime",
): Change | undefined {
  const revision =
    type === "progress"
      ? state.progressClearRevision
      : state.readingTimeClearRevision;
  if (revision === null) return;

  const datetime =
    type === "progress"
      ? state.progressClearDatetime!
      : state.readingTimeClearDatetime!;

  return {
    revision: String(revision),
    datetime,
    type,
    action: "clear",
  };
}

export function createSyncStore(
  database: Pick<typeof db, "transaction">,
  secret: string,
) {
  // Signing ties the cursor to its account and prevents clients from changing the revision.
  const signature = (value: string) =>
    createHmac("sha256", secret).update(`cursor:${value}`).digest();

  const encodeCursor = (account: string, after: number) => {
    const value = Buffer.from(
      JSON.stringify({ account, after } satisfies Cursor),
    ).toString("base64url");

    return `${value}.${signature(value).toString("base64url")}`;
  };

  const decodeCursor = (token: string, account: string): Cursor => {
    try {
      const parts = token.split(".");
      const [value, mac] = parts;

      if (parts.length !== 2 || !value || !mac) throw new Error();

      const expected = signature(value);
      const actual = Buffer.from(mac, "base64url");

      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        throw new Error();

      const cursor = JSON.parse(Buffer.from(value, "base64url").toString());

      if (
        !cursor ||
        cursor.account !== account ||
        !Number.isSafeInteger(cursor.after) ||
        cursor.after < 0
      )
        throw new Error();

      return cursor;
    } catch {
      throw new SyncError("Invalid cursor, bootstrap with cursor: null");
    }
  };

  async function sync(
    account: string,
    request: SyncRequest,
  ): Promise<SyncResponse> {
    return database.transaction(async (tx) => {
      // Serialize syncs for this user, including the first write to an empty account.
      await requireActiveUserFn(tx, account, "update");
      const after =
        request.cursor === null
          ? 0
          : decodeCursor(request.cursor, account).after;

      // Clients send epoch milliseconds; validate the integer without altering it.
      const mutations = request.mutations.map(
        (input): Mutation | undefined => mutationSchema.safeParse(input).data,
      );

      const keys = {
        plugin: [] as string[],
        browsableplugin: [] as string[],
        collection: [] as string[],
        savedManga: [] as SQL[],
        progress: [] as SQL[],
        readingTime: [] as SQL[],
      };

      for (const mutation of mutations) {
        if (!mutation || mutation.action === "clear") continue;

        if (mutation.type === "collection") {
          keys.collection.push(mutation.key.id);
        } else if (
          mutation.type === "plugin" ||
          mutation.type === "browsableplugin"
        ) {
          keys[mutation.type].push(mutation.key.pluginId);
        } else if (mutation.type === "readingTime") {
          keys.readingTime.push(
            sql`(${mutation.key.pluginId}, ${mutation.key.mangaId}, ${mutation.key.hour})`,
          );
        } else {
          keys[mutation.type].push(
            sql`(${mutation.key.pluginId}, ${mutation.key.mangaId})`,
          );
        }
      }

      // Match each plugin and manga ID as a pair.
      const matchKeys = (
        table: typeof savedManga | typeof progress,
        pairs: SQL[],
      ) =>
        pairs.length
          ? sql`(${table.pluginId}, ${table.mangaId}) in (${sql.join(pairs, sql`, `)})`
          : sql`false`;

      const matchReadingTimeKeys = (
        table: typeof readingTime,
        triples: SQL[],
      ) =>
        triples.length
          ? sql`(${table.pluginId}, ${table.mangaId}, ${table.hour}) in (${sql.join(triples, sql`, `)})`
          : sql`false`;

      // First read: account metadata and all mutation targets in one SQL statement.
      const loaded = await tx.query.syncAccount.findFirst({
        where: { account },
        with: {
          plugins: { where: { pluginId: { in: keys.plugin } } },
          browsablePlugins: {
            where: { pluginId: { in: keys.browsableplugin } },
          },
          collections: { where: { id: { in: keys.collection } } },
          savedManga: {
            where: { RAW: (table) => matchKeys(table, keys.savedManga) },
          },
          progress: {
            where: { RAW: (table) => matchKeys(table, keys.progress) },
          },
          readingTime: {
            where: {
              RAW: (table) => matchReadingTimeKeys(table, keys.readingTime),
            },
          },
        },
      });

      const state: typeof accounts.$inferSelect = loaded ?? {
        account,
        revision: 0,
        progressClearDatetime: null,
        progressClearRevision: null,
        readingTimeClearDatetime: null,
        readingTimeClearRevision: null,
      };

      if (after > state.revision)
        throw new SyncError("Invalid cursor, bootstrap with cursor: null");

      // This map lives only for this sync and tracks earlier writes in the same batch.
      const currentRows = new Map<string, Change>();

      for (const change of [
        ...(loaded?.plugins ?? []).map(pluginChange),
        ...(loaded?.browsablePlugins ?? []).map(browsablePluginChange),
        ...(loaded?.collections ?? []).map(collectionChange),
        ...(loaded?.savedManga ?? []).map(savedMangaChange),
        ...(loaded?.progress ?? []).map(progressChange),
        ...(loaded?.readingTime ?? []).map(readingTimeChange),
      ]) {
        if (change.action !== "clear")
          currentRows.set(targetKey(change), change);
      }

      const current = (target: Target): Change | undefined => {
        const row = currentRows.get(targetKey(target));

        if (target.type === "progress") {
          const clear = clearChange(state, "progress");

          // A clear also rejects late items whose keys were absent when it ran.
          if (clear && (!row || row.datetime <= clear.datetime)) {
            return {
              revision: clear.revision,
              datetime: clear.datetime,
              type: "progress",
              action: "delete",
              key: target.key,
            };
          }
        } else if (target.type === "readingTime") {
          const clear = clearChange(state, "readingTime");

          if (clear && (!row || row.datetime <= clear.datetime)) {
            return {
              revision: clear.revision,
              datetime: clear.datetime,
              type: "readingTime",
              action: "delete",
              key: target.key,
            };
          }
        }

        return row;
      };

      const nextRevision = async () => {
        state.revision += 1;

        await tx
          .insert(accounts)
          .values({ account, revision: state.revision })
          .onConflictDoUpdate({
            target: accounts.account,
            set: { revision: state.revision },
          });

        return state.revision;
      };

      const applyMutation = async (
        input: unknown,
        index: number,
      ): Promise<Result> => {
        const operationId =
          input &&
          typeof input === "object" &&
          "operationId" in input &&
          typeof input.operationId === "string" &&
          input.operationId.length > 0 &&
          input.operationId.length <= 128
            ? input.operationId
            : null;

        const mutation = mutations[index];

        if (!mutation) return { operationId, status: "invalid" };

        const target = mutation.action === "clear" ? undefined : mutation;

        const existing =
          mutation.action === "clear"
            ? clearChange(state, mutation.type)
            : current(mutation);
        const clearedAt =
          mutation.type === "readingTime"
            ? state.readingTimeClearDatetime
            : null;
        // Delta adds must be newer than any readingTime clear,
        // otherwise they always apply to live rows and must be newer than tombstones.
        // Normal mutations use datetime LWW, and ties favor deletes. Identical retries remain ignored.
        const wins =
          mutation.action === "add"
            ? (clearedAt === null || mutation.datetime > clearedAt) &&
              (!existing ||
                existing.action === "upsert" ||
                mutation.datetime > existing.datetime)
            : !existing ||
              mutation.datetime > existing.datetime ||
              (mutation.datetime === existing.datetime &&
                mutation.action === "delete" &&
                existing.action === "upsert");

        if (!wins)
          return {
            operationId,
            status: "ignored",
            revision: existing!.revision,
            ...(target ? { current: existing } : {}),
          };

        const revision = await nextRevision();

        if (mutation.action === "clear") {
          if (mutation.type === "progress") {
            state.progressClearDatetime = mutation.datetime;
            state.progressClearRevision = revision;

            await tx
              .update(accounts)
              .set({
                progressClearDatetime: state.progressClearDatetime,
                progressClearRevision: state.progressClearRevision,
              })
              .where(eq(accounts.account, account));

            // The retained clear marker covers these keys, so old progress rows can be removed.
            await tx
              .delete(progress)
              .where(
                and(
                  eq(progress.account, account),
                  lte(progress.datetime, mutation.datetime),
                ),
              );
          } else {
            state.readingTimeClearDatetime = mutation.datetime;
            state.readingTimeClearRevision = revision;

            await tx
              .update(accounts)
              .set({
                readingTimeClearDatetime: state.readingTimeClearDatetime,
                readingTimeClearRevision: state.readingTimeClearRevision,
              })
              .where(eq(accounts.account, account));

            // The retained clear marker covers these keys, so old readingTime rows can be removed.
            await tx
              .delete(readingTime)
              .where(
                and(
                  eq(readingTime.account, account),
                  lte(readingTime.datetime, mutation.datetime),
                ),
              );
          }
        } else {
          const base = {
            account,
            revision,
            datetime: mutation.datetime,
            deleted: mutation.action === "delete",
          };

          if (mutation.type === "plugin") {
            const row = {
              ...base,
              ...mutation.key,
              ...(mutation.action === "upsert"
                ? mutation.payload
                : { url: null, type: null }),
            };

            await tx
              .insert(plugins)
              .values(row)
              .onConflictDoUpdate({
                target: [plugins.account, plugins.pluginId],
                set: row,
              });
          } else if (mutation.type === "browsableplugin") {
            const row = {
              ...base,
              ...mutation.key,
              ...(mutation.action === "upsert"
                ? mutation.payload
                : { data: null, type: null }),
            };

            await tx
              .insert(browsablePlugins)
              .values(row)
              .onConflictDoUpdate({
                target: [browsablePlugins.account, browsablePlugins.pluginId],
                set: row,
              });
          } else if (mutation.type === "collection") {
            const row = {
              ...base,
              ...mutation.key,
              ...(mutation.action === "upsert"
                ? mutation.payload
                : {
                    name: null,
                    icon: null,
                    color: null,
                    isPrivate: null,
                    order: null,
                  }),
            };

            await tx
              .insert(collections)
              .values(row)
              .onConflictDoUpdate({
                target: [collections.account, collections.id],
                set: row,
              });
          } else if (mutation.type === "savedManga") {
            const row = {
              ...base,
              ...mutation.key,
              ...(mutation.action === "upsert"
                ? mutation.payload
                : {
                    updates: null,
                    updatesDatetime: null,
                    latestChapter: null,
                    collectionId: null,
                  }),
            };

            await tx
              .insert(savedManga)
              .values(row)
              .onConflictDoUpdate({
                target: [
                  savedManga.account,
                  savedManga.pluginId,
                  savedManga.mangaId,
                ],
                set: row,
              });
          } else if (mutation.type === "readingTime") {
            const effectiveDatetime =
              mutation.action === "add" &&
              existing?.type === "readingTime" &&
              existing.action === "upsert"
                ? Math.max(existing.datetime, mutation.datetime)
                : mutation.datetime;
            const duration =
              mutation.action === "delete"
                ? null
                : mutation.action === "add" &&
                    existing?.type === "readingTime" &&
                    existing.action === "upsert"
                  ? Math.min(
                      Number.MAX_SAFE_INTEGER,
                      existing.payload.duration + mutation.payload.duration,
                    )
                  : mutation.payload.duration;

            const row = {
              ...base,
              datetime: effectiveDatetime,
              ...mutation.key,
              duration,
            };

            await tx
              .insert(readingTime)
              .values(row)
              .onConflictDoUpdate({
                target: [
                  readingTime.account,
                  readingTime.pluginId,
                  readingTime.mangaId,
                  readingTime.hour,
                ],
                set: row,
              });

            currentRows.set(
              targetKey(mutation),
              mutation.action === "delete"
                ? {
                    revision: String(revision),
                    datetime: effectiveDatetime,
                    type: "readingTime",
                    action: "delete",
                    key: mutation.key,
                  }
                : {
                    revision: String(revision),
                    datetime: effectiveDatetime,
                    type: "readingTime",
                    action: "upsert",
                    key: mutation.key,
                    payload: { duration: duration! },
                  },
            );
          } else {
            const row = {
              ...base,
              ...mutation.key,
              ...(mutation.action === "upsert"
                ? mutation.payload
                : {
                    chapterId: null,
                    chapterTitle: null,
                    chapterIndex: null,
                    chapterCount: null,
                    page: null,
                    pageCount: null,
                    recordedDatetime: null,
                  }),
            };

            await tx
              .insert(progress)
              .values(row)
              .onConflictDoUpdate({
                target: [progress.account, progress.pluginId, progress.mangaId],
                set: row,
              });
          }

          if (mutation.type !== "readingTime") {
            const { operationId: _operationId, ...change } = mutation;
            currentRows.set(targetKey(mutation), {
              ...change,
              revision: String(revision),
            });
          }
        }

        return { operationId, status: "applied", revision: String(revision) };
      };

      const results: Result[] = [];
      for (const [index, input] of request.mutations.entries()) {
        results.push(await applyMutation(input, index));
      }

      const limit = request.limit ?? SYNC_PAGE_SIZE;

      // Second read: fetch current rows after uploads have been merged.
      // limit+1 per table is enough to find the next global page and detect hasMore.
      const pageState =
        state.revision === 0
          ? undefined
          : await tx.query.syncAccount.findFirst({
              columns: { account: true },
              where: { account },
              with: {
                plugins: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
                browsablePlugins: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
                collections: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
                savedManga: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
                progress: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
                readingTime: {
                  where: { revision: { gt: after } },
                  orderBy: { revision: "asc" },
                  limit: limit + 1,
                },
              },
            });

      const pending = [
        ...(pageState?.plugins ?? []).map(pluginChange),
        ...(pageState?.browsablePlugins ?? []).map(browsablePluginChange),
        ...(pageState?.collections ?? []).map(collectionChange),
        ...(pageState?.savedManga ?? []).map(savedMangaChange),
        ...(pageState?.progress ?? []).map(progressChange),
        ...(pageState?.readingTime ?? []).map(readingTimeChange),
      ];

      for (const type of ["progress", "readingTime"] as const) {
        const clear = clearChange(state, type);
        if (clear && Number(clear.revision) > after) pending.push(clear);
      }

      pending.sort((a, b) => Number(a.revision) - Number(b.revision));
      const page = pending.slice(0, limit);

      return {
        results,
        changes: page,
        // Upload results never advance the cursor past rows that have not been delivered.
        nextCursor: encodeCursor(
          account,
          page.length
            ? Number(page[page.length - 1]!.revision)
            : state.revision,
        ),
        hasMore: pending.length > limit,
      };
    });
  }

  async function updateMangaSnapshotsFn(
    account: string,
    snapshots: MangaSnapshotEntry[],
  ) {
    await database.transaction(async (tx) => {
      await requireActiveUserFn(tx, account, "share");
      if (!snapshots.length) return;

      // Keep the last entry for each key and lock overlapping rows in the same order.
      const rows = new Map<string, typeof mangaSnapshots.$inferInsert>();
      for (const { pluginId, manga } of snapshots) {
        const key = { pluginId, mangaId: manga.id };
        rows.set(snapshotKey(key), { account, ...key, data: manga });
      }
      const orderedRows = [...rows.keys()].sort().map((key) => rows.get(key)!);

      await tx
        .insert(mangaSnapshots)
        .values(orderedRows)
        .onConflictDoUpdate({
          target: [
            mangaSnapshots.account,
            mangaSnapshots.pluginId,
            mangaSnapshots.mangaId,
          ],
          set: { data: sql`excluded.data` },
        });
    });
  }

  async function fetchMangaSnapshotsFn(
    account: string,
    keys: MangaKey[],
  ): Promise<MangaSnapshotEntry[]> {
    return database.transaction(async (tx) => {
      await requireActiveUserFn(tx, account, "share");
      if (!keys.length) return [];

      const pairs = keys.map(
        ({ pluginId, mangaId }) => sql`(${pluginId}, ${mangaId})`,
      );
      const rows = await tx
        .select()
        .from(mangaSnapshots)
        .where(
          and(
            eq(mangaSnapshots.account, account),
            sql`(${mangaSnapshots.pluginId}, ${mangaSnapshots.mangaId}) in (${sql.join(pairs, sql`, `)})`,
          ),
        );
      const snapshots = new Map(
        rows.map(({ pluginId, mangaId, data }) => [
          snapshotKey({ pluginId, mangaId }),
          { pluginId, manga: data },
        ]),
      );

      return keys.flatMap((key) => snapshots.get(snapshotKey(key)) ?? []);
    });
  }

  return { sync, updateMangaSnapshotsFn, fetchMangaSnapshotsFn };
}
