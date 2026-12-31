import {
  pgTable,
  bigint,
  jsonb,
  pgEnum,
  text,
  timestamp,
  integer,
  boolean,
  index,
  check,
  vector,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { LatestChapter, MangaSnapshot } from "#/utils/syncProtocol.ts";
import { Genre } from "#/utils/types.ts";

// User

export const roleEnum = pgEnum("role", ["admin", "member"]);

/** Generates a 256-bit random API key as a 64-char hex string. */
export function generateApiKey(bytes = 32): string {
  const array = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(array, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const user = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: roleEnum("role").notNull().default("member"),
  apiKey: text("api_key")
    .notNull()
    .$defaultFn(() => generateApiKey()),
  isActive: boolean("is_active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// Manga

export const manga = pgTable(
  "manga",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title"),
    status: integer("status"),
    readingDirection: integer("reading_direction"),
    description: text("description"),
    authors: text("authors").array(),
    genres: text("genres").array().$type<Genre>(),
    remarks: text("remarks"),

    embedding: vector("embedding", { dimensions: 1024 }),

    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("manga_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export const chapterGroup = pgTable(
  "chapter_group",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title"),

    mangaId: text("manga_id")
      .notNull()
      .references(() => manga.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
  },
  (t) => [index("chapter_group_manga_id_idx").on(t.mangaId)],
);

export const chapter = pgTable(
  "chapter",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title"),
    locked: boolean("locked").notNull().default(false),

    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),

    chapterGroupId: text("chapter_group_id")
      .notNull()
      .references(() => chapterGroup.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
  },
  (t) => [index("chapter_chapter_group_id_idx").on(t.chapterGroupId)],
);

export const image = pgTable(
  "image",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),

    // as content
    chapterId: text("chapter_id").references(() => chapter.id, {
      onDelete: "set null",
    }),
    sequence: integer("sequence"),

    // as cover
    mangaId: text("manga_id")
      .references(() => manga.id, { onDelete: "set null" })
      .unique(),
  },
  (t) => [
    index("image_chapter_id_idx").on(t.chapterId),
    check(
      "image_exactly_one_of_chapter_or_manga",
      sql`(chapter_id IS NULL) <> (manga_id IS NULL)`,
    ),
  ],
);

// Sync state is independent of the manga catalog so it can contain any source.

export const syncAccount = pgTable("sync_account", {
  account: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  revision: bigint("revision", { mode: "number" }).notNull().default(0),
  progressClearDatetime: bigint("progress_clear_datetime", { mode: "number" }),
  progressClearRevision: bigint("progress_clear_revision", { mode: "number" }),
  readingTimeClearDatetime: bigint("reading_time_clear_datetime", {
    mode: "number",
  }),
  readingTimeClearRevision: bigint("reading_time_clear_revision", {
    mode: "number",
  }),
});

const syncChangeColumns = () => ({
  account: text("user_id")
    .notNull()
    .references(() => syncAccount.account, { onDelete: "cascade" }),
  revision: bigint("revision", { mode: "number" }).notNull(),
  datetime: bigint("datetime", { mode: "number" }).notNull(),
  deleted: boolean("deleted").notNull(),
});

const syncItemColumns = () => ({
  ...syncChangeColumns(),
  pluginId: text("plugin_id").notNull(),
});

export const syncPlugin = pgTable(
  "sync_plugin",
  {
    ...syncItemColumns(),
    url: text("url"),
    type: text("type"),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.pluginId] }),
    index("sync_plugin_revision_idx").on(t.account, t.revision),
  ],
);

export const syncBrowsablePlugin = pgTable(
  "sync_browsable_plugin",
  {
    ...syncItemColumns(),
    data: text("data"),
    type: text("type"),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.pluginId] }),
    index("sync_browsable_plugin_revision_idx").on(t.account, t.revision),
  ],
);

export const syncSavedManga = pgTable(
  "sync_saved_manga",
  {
    ...syncItemColumns(),
    mangaId: text("manga_id").notNull(),
    updates: boolean("updates"),
    updatesDatetime: bigint("updates_datetime", { mode: "number" }),
    latestChapter: jsonb("latest_chapter").$type<LatestChapter>(),
    collectionId: text("collection_id"),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.pluginId, t.mangaId] }),
    index("sync_saved_manga_revision_idx").on(t.account, t.revision),
  ],
);

export const syncCollection = pgTable(
  "sync_collection",
  {
    ...syncChangeColumns(),
    id: text("id").notNull(),
    name: text("name"),
    icon: text("icon"),
    color: text("color"),
    isPrivate: boolean("is_private"),
    order: bigint("order", { mode: "number" }),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.id] }),
    index("sync_collection_revision_idx").on(t.account, t.revision),
  ],
);

export const syncMangaSnapshot = pgTable(
  "sync_manga_snapshot",
  {
    account: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    mangaId: text("manga_id").notNull(),
    data: jsonb("data").$type<MangaSnapshot>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.account, t.pluginId, t.mangaId] })],
);

export const syncProgress = pgTable(
  "sync_progress",
  {
    ...syncItemColumns(),
    mangaId: text("manga_id").notNull(),
    chapterId: text("chapter_id"),
    chapterTitle: text("chapter_title"),
    chapterIndex: bigint("chapter_index", { mode: "number" }),
    chapterCount: bigint("chapter_count", { mode: "number" }),
    page: bigint("page", { mode: "number" }),
    pageCount: bigint("page_count", { mode: "number" }),
    recordedDatetime: bigint("recorded_datetime", { mode: "number" }),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.pluginId, t.mangaId] }),
    index("sync_progress_revision_idx").on(t.account, t.revision),
  ],
);

export const syncReadingTime = pgTable(
  "sync_reading_time",
  {
    ...syncItemColumns(),
    mangaId: text("manga_id").notNull(),
    hour: bigint("hour", { mode: "number" }).notNull(),
    duration: bigint("duration", { mode: "number" }),
  },
  (t) => [
    primaryKey({ columns: [t.account, t.pluginId, t.mangaId, t.hour] }),
    index("sync_reading_time_revision_idx").on(t.account, t.revision),
  ],
);
