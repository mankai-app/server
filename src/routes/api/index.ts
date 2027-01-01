import { createFileRoute } from "@tanstack/react-router";
import {
  LIST_FILTERS,
  SEARCH_FILTERS,
  type PluginCapability,
} from "#/utils/api.server.ts";

const CAPABILITIES: PluginCapability[] = [
  "onlineCheck",
  "suggestions",
  "list",
  "search",
  "mangaDetails",
  "batchMangas",
  "mangaUpdates",
  "chapter",
  "image",
];

export const Route = createFileRoute("/api/")({
  server: {
    handlers: {
      GET: () => {
        const response = {
          id: process.env.SERVER_ID?.trim() || "mankai-server",
          authentication: { method: "basic", useEmail: true },
          editorEnabled: true,
          name: "Mankai Server",
          description:
            "A self-hosted manga server compatible with the Mankai HTTP API",
          authors: ["Travis XU"],
          repository: "https://github.com/nohackjustnoobb/mankai-server",
          icon: "https://mankai.app/icon.png",
          homePage: "https://mankai.app/api/http-api",
          listFilters: LIST_FILTERS,
          searchFilters: SEARCH_FILTERS,
          capabilities: CAPABILITIES,
        };

        return Response.json(response);
      },
    },
  },
});
