import { defineRelations } from "drizzle-orm";
import * as schema from "./schema";

const relations = defineRelations(schema, (r) => ({
  syncAccount: {
    plugins: r.many.syncPlugin({
      from: r.syncAccount.account,
      to: r.syncPlugin.account,
    }),
    browsablePlugins: r.many.syncBrowsablePlugin({
      from: r.syncAccount.account,
      to: r.syncBrowsablePlugin.account,
    }),
    savedManga: r.many.syncSavedManga({
      from: r.syncAccount.account,
      to: r.syncSavedManga.account,
    }),
    collections: r.many.syncCollection({
      from: r.syncAccount.account,
      to: r.syncCollection.account,
    }),
    progress: r.many.syncProgress({
      from: r.syncAccount.account,
      to: r.syncProgress.account,
    }),
    readingTime: r.many.syncReadingTime({
      from: r.syncAccount.account,
      to: r.syncReadingTime.account,
    }),
  },
  user: {
    createdManga: r.many.manga(),
  },
  manga: {
    creator: r.one.user({
      from: r.manga.createdBy,
      to: r.user.id,
    }),
    chapterGroups: r.many.chapterGroup(),
    cover: r.one.image({
      from: r.manga.id,
      to: r.image.mangaId,
    }),
  },
  chapterGroup: {
    manga: r.one.manga({
      from: r.chapterGroup.mangaId,
      to: r.manga.id,
    }),
    chapters: r.many.chapter(),
  },
  chapter: {
    chapterGroup: r.one.chapterGroup({
      from: r.chapter.chapterGroupId,
      to: r.chapterGroup.id,
    }),
    images: r.many.image(),
  },
  image: {
    chapter: r.one.chapter({
      from: r.image.chapterId,
      to: r.chapter.id,
    }),
    manga: r.one.manga({
      from: r.image.mangaId,
      to: r.manga.id,
    }),
  },
}));

export default relations;
