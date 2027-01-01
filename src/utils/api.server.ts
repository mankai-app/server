import {
  CREATE_GENRE_OPTIONS,
  CREATE_STATUS_OPTIONS,
  Genre,
  ReadingDirection,
  Status,
  type CreateGenre,
  type CreateStatus,
} from "#/utils/types.ts";

export const DEFAULT_PAGE = 1;
export const PAGE_SIZE = 25;

const CREATE_GENRE_VALUES = new Set<string>(
  CREATE_GENRE_OPTIONS.map((o) => o.value),
);
const CREATE_STATUS_VALUES = new Set<number>(
  CREATE_STATUS_OPTIONS.map((o) => o.value),
);

export type PluginCapability =
  | "onlineCheck"
  | "suggestions"
  | "list"
  | "search"
  | "mangaDetails"
  | "batchMangas"
  | "mangaUpdates"
  | "chapter"
  | "image";

export interface FilterRangeValue {
  min?: number;
  max?: number;
}

export interface FilterSortValue {
  value: string;
  ascending?: boolean;
}

export type FilterValueType =
  number | boolean | string | string[] | FilterRangeValue | FilterSortValue;

export interface FilterValue {
  key: string;
  value: FilterValueType;
}

export interface Filter {
  key: string;
  name: string;
  description?: string;
  type:
    | "number"
    | "slider"
    | "boolean"
    | "select"
    | "multiSelect"
    | "range"
    | "sort";
  defaultValue?: FilterValueType;
  choices?: { values: string[]; names?: Record<string, string> };
  number?: { min?: number; max?: number; step?: number };
  sort?: { supportsDirection?: boolean };
}

export type ListSortField = "updatedAt" | "createdAt" | "title";
export type SearchSortField = "relevance" | ListSortField;

const LIST_SORT_VALUES = new Set<string>(["updatedAt", "createdAt", "title"]);
const SEARCH_SORT_VALUES = new Set<string>([
  "relevance",
  "updatedAt",
  "createdAt",
  "title",
]);

const GENRES_FILTER: Filter = {
  key: "genres",
  name: "l10n:genre",
  type: "multiSelect",
  choices: {
    values: CREATE_GENRE_OPTIONS.map((o) => o.value),
    names: Object.fromEntries(
      CREATE_GENRE_OPTIONS.map((o) => [o.value, `l10n:${o.value}`]),
    ),
  },
};

const STATUS_FILTER: Filter = {
  key: "status",
  name: "l10n:status",
  type: "select",
  choices: {
    values: CREATE_STATUS_OPTIONS.map((o) => String(o.value)),
    names: {
      [String(Status.OnGoing)]: "l10n:onGoing",
      [String(Status.Completed)]: "l10n:completed",
    },
  },
};

export const LIST_FILTERS: Filter[] = [
  GENRES_FILTER,
  STATUS_FILTER,
  {
    key: "sort",
    name: "l10n:sortBy",
    type: "sort",
    defaultValue: { value: "updatedAt", ascending: false },
    choices: {
      values: ["updatedAt", "createdAt", "title"],
      names: {
        updatedAt: "l10n:sortByUpdateTime",
        createdAt: "l10n:sortByCreatedTime",
        title: "l10n:sortByTitle",
      },
    },
    sort: { supportsDirection: true },
  },
];

export const SEARCH_FILTERS: Filter[] = [
  GENRES_FILTER,
  STATUS_FILTER,
  {
    key: "isAuthor",
    name: "l10n:searchByAuthor",
    type: "boolean",
  },
  {
    key: "sort",
    name: "l10n:sortBy",
    type: "sort",
    defaultValue: { value: "relevance", ascending: false },
    choices: {
      values: ["relevance", "updatedAt", "createdAt", "title"],
      names: {
        relevance: "l10n:sortByRelevance",
        updatedAt: "l10n:sortByUpdateTime",
        createdAt: "l10n:sortByCreatedTime",
        title: "l10n:sortByTitle",
      },
    },
    sort: { supportsDirection: true },
  },
];

export interface APIChapter {
  id: string;
  title?: string;
  locked?: boolean;
}

export interface APIChapterGroup {
  id?: string;
  title: string;
  chapters: APIChapter[];
}

export interface APIManga {
  id: string;
  title?: string;
  cover?: string;
  status?: Status;
  latestChapter?: APIChapter;
  authors?: string[];
  meta?: string;
}

export interface APIDetailedManga extends APIManga {
  readingDirection?: ReadingDirection;
  description?: string;
  updatedAt?: number;
  authors: string[];
  genres: Genre[];
  chapters: APIChapterGroup[];
  remarks?: string;
  editable?: boolean;
}

export type MangaListRow = {
  id: string;
  title: string | null;
  status: number | null;
  authors: string[] | null;
  cover: { id: string } | null;
  chapterGroups: {
    chapters: { id: string; title: string | null; locked: boolean }[];
  }[];
};

export function toAPIManga(row: MangaListRow): APIManga {
  const coverId = row.cover?.id ?? null;
  const latest = row.chapterGroups[0]?.chapters[0];

  const item: APIManga = { id: row.id };
  if (row.title) item.title = row.title;
  if (coverId) item.cover = `/image/manga/${coverId}.webp`;
  if (row.status != null) item.status = row.status as Status;
  if (latest) {
    item.latestChapter = {
      id: latest.id,
      title: latest.title ?? undefined,
      locked: latest.locked,
    };
  }
  if (row.authors?.length) item.authors = row.authors;
  return item;
}

export function parsePage(value: string | null): number {
  const n = Number(value ?? DEFAULT_PAGE);
  if (!Number.isInteger(n) || n < 1) {
    throw new Response("Invalid page", { status: 400 });
  }
  return n;
}

function parseRawFilters(raw: string | null): Map<string, unknown> {
  const map = new Map<string, unknown>();
  if (!raw) return map;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Response("Invalid filters JSON", { status: 400 });
  }

  if (!Array.isArray(parsed)) {
    throw new Response("Invalid filters format", { status: 400 });
  }

  for (const entry of parsed) {
    if (
      !entry ||
      typeof entry !== "object" ||
      typeof (entry as { key?: unknown }).key !== "string" ||
      !("value" in entry)
    ) {
      throw new Response("Invalid filter entry", { status: 400 });
    }
    map.set(
      (entry as { key: string }).key,
      (entry as { value: unknown }).value,
    );
  }

  return map;
}

function parseGenresFilter(value: unknown): CreateGenre[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Response("Invalid genres filter", { status: 400 });
  }
  const genres: CreateGenre[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !CREATE_GENRE_VALUES.has(item)) {
      throw new Response("Invalid genre", { status: 400 });
    }
    genres.push(item as CreateGenre);
  }
  return genres;
}

function parseStatusFilter(value: unknown): CreateStatus | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Response("Invalid status filter", { status: 400 });
  }
  const status = Number(value);
  if (!Number.isInteger(status) || !CREATE_STATUS_VALUES.has(status)) {
    throw new Response("Invalid status", { status: 400 });
  }
  return status as CreateStatus;
}

function parseSortFilter<T extends string>(
  value: unknown,
  allowed: Set<string>,
  fallback: T,
): { field: T; ascending: boolean } {
  if (value === undefined) {
    return { field: fallback, ascending: false };
  }
  if (
    !value ||
    typeof value !== "object" ||
    typeof (value as { value?: unknown }).value !== "string"
  ) {
    throw new Response("Invalid sort filter", { status: 400 });
  }
  const sortValue = value as { value: string; ascending?: unknown };
  if (!allowed.has(sortValue.value)) {
    throw new Response("Invalid sort field", { status: 400 });
  }
  if (
    sortValue.ascending !== undefined &&
    typeof sortValue.ascending !== "boolean"
  ) {
    throw new Response("Invalid sort direction", { status: 400 });
  }
  return {
    field: sortValue.value as T,
    ascending: sortValue.ascending ?? false,
  };
}

export interface ParsedListFilters {
  genres: CreateGenre[];
  status?: CreateStatus;
  sort: { field: ListSortField; ascending: boolean };
}

export function parseListFilters(raw: string | null): ParsedListFilters {
  const map = parseRawFilters(raw);
  return {
    genres: parseGenresFilter(map.get("genres")),
    status: parseStatusFilter(map.get("status")),
    sort: parseSortFilter<ListSortField>(
      map.get("sort"),
      LIST_SORT_VALUES,
      "updatedAt",
    ),
  };
}

export interface ParsedSearchFilters {
  genres: CreateGenre[];
  status?: CreateStatus;
  isAuthor: boolean;
  sort: { field: SearchSortField; ascending: boolean };
}

export function parseSearchFilters(raw: string | null): ParsedSearchFilters {
  const map = parseRawFilters(raw);
  const rawIsAuthor = map.get("isAuthor");
  if (rawIsAuthor !== undefined && typeof rawIsAuthor !== "boolean") {
    throw new Response("Invalid isAuthor filter", { status: 400 });
  }
  return {
    genres: parseGenresFilter(map.get("genres")),
    status: parseStatusFilter(map.get("status")),
    isAuthor: rawIsAuthor ?? false,
    sort: parseSortFilter<SearchSortField>(
      map.get("sort"),
      SEARCH_SORT_VALUES,
      "relevance",
    ),
  };
}

export function buildSortOrder(
  field: ListSortField,
  ascending: boolean,
): Record<string, "asc" | "desc"> {
  const dir = ascending ? "asc" : "desc";
  switch (field) {
    case "createdAt":
      return { createdAt: dir, id: "asc" };
    case "title":
      return { title: dir, id: "asc" };
    case "updatedAt":
    default:
      return { updatedAt: dir, id: "asc" };
  }
}
