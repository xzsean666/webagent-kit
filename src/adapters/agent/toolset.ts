import {
  createWebFetchTool,
  type WebFetchToolDefinition,
  type WebFetchToolOptions,
} from "./web-fetch-tool.js";
import {
  createWebSearchTool,
  type AgentToolDefinition,
  type SearchCapableClient,
  type WebSearchToolOptions,
} from "./web-search-tool.js";

export const DEFAULT_MAX_SEEN_URLS = 2_000;

export interface WebAgentToolsetOptions {
  /** Options forwarded to `createWebSearchTool`. */
  toolOptions?: WebSearchToolOptions;
  /** Options forwarded to `createWebFetchTool`. */
  fetchToolOptions?: WebFetchToolOptions;
  /** Include `web_fetch` when `client.fetch` is implemented. Default: `true`. */
  includeFetch?: boolean;
  /**
   * When `true`, `web_fetch` only reads URLs returned by `web_search`
   * (recorded in the toolset's bounded `seenUrls` set, or explicitly via `recordUrls()`).
   * Default: `false`.
   */
  restrictFetchToSearchResults?: boolean;
  /** Maximum number of URLs retained in `seenUrls` (FIFO/LRU eviction). Default: `2000`. */
  maxSeenUrls?: number;
}

export interface WebAgentToolset {
  searchTool: AgentToolDefinition;
  fetchTool?: WebFetchToolDefinition;
  tools: Array<AgentToolDefinition | WebFetchToolDefinition>;
  /** Bounded set of URLs observed from `web_search` (or recorded via `recordUrls`). */
  seenUrls: Set<string>;
  /** Record URLs into the bounded `seenUrls` set (e.g. from cached search results). */
  recordUrls(urls: Iterable<string>): void;
}

function recordBoundedUrls(
  seenUrls: Set<string>,
  urls: Iterable<string>,
  maxSeenUrls: number,
): void {
  for (const rawUrl of urls) {
    if (typeof rawUrl !== "string" || !rawUrl) continue;
    // Refresh insertion order for basic LRU eviction
    if (seenUrls.has(rawUrl)) {
      seenUrls.delete(rawUrl);
    }
    seenUrls.add(rawUrl);
    while (seenUrls.size > maxSeenUrls) {
      const oldest = seenUrls.values().next().value;
      if (oldest === undefined) break;
      seenUrls.delete(oldest);
    }
  }
}

/**
 * Builds `web_search` (and optional `web_fetch`) together with a bounded URL allowlist
 * so long-running processes can safely enable `restrictFetchToSearchResults` without leaking memory.
 */
export function createWebAgentToolset(
  client: SearchCapableClient,
  options: WebAgentToolsetOptions = {},
): WebAgentToolset {
  const maxSeenUrls = Math.max(1, Math.floor(options.maxSeenUrls ?? DEFAULT_MAX_SEEN_URLS));
  const seenUrls = new Set<string>();
  const recordUrls = (urls: Iterable<string>) => {
    recordBoundedUrls(seenUrls, urls, maxSeenUrls);
  };

  const callerOnResultUrls = options.toolOptions?.onResultUrls;
  const searchTool = createWebSearchTool(client, {
    ...options.toolOptions,
    onResultUrls: (urls) => {
      recordUrls(urls);
      callerOnResultUrls?.(urls);
    },
  });

  const shouldIncludeFetch =
    (options.includeFetch ?? true) && typeof client.fetch === "function";

  let fetchTool: WebFetchToolDefinition | undefined;
  if (shouldIncludeFetch) {
    const callerAllowedUrls = options.fetchToolOptions?.allowedUrls;
    const callerUrlValidator = options.fetchToolOptions?.urlValidator;
    const restrict = Boolean(options.restrictFetchToSearchResults);

    const fetchOptions: WebFetchToolOptions = {
      ...options.fetchToolOptions,
      ...(restrict
        ? {
            allowedUrls: seenUrls,
            ...(callerAllowedUrls || callerUrlValidator
              ? {
                  urlValidator: (url: string) => {
                    if (callerAllowedUrls && !callerAllowedUrls.has(url)) {
                      return false;
                    }
                    return callerUrlValidator ? callerUrlValidator(url) : true;
                  },
                }
              : {}),
          }
        : {}),
    };

    fetchTool = createWebFetchTool(
      { fetch: (input) => client.fetch!(input) },
      fetchOptions,
    );
  }

  return {
    searchTool,
    ...(fetchTool ? { fetchTool } : {}),
    tools: fetchTool ? [searchTool, fetchTool] : [searchTool],
    seenUrls,
    recordUrls,
  };
}
