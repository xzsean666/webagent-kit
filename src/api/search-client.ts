import type {
  ClientLifecycleState,
  FetchOptions,
  FetchResponse,
  HealthStatus,
  SearchOptions,
  SearchResponse,
  SearchResult,
  WebAgentMode,
} from "../types/index.js";
import { combineAbortSignals, createTimeoutSignal } from "../utils/abort.js";
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_REQUEST_TIMEOUT_MS,
} from "../utils/config.js";
import {
  InvalidSearchInputError,
  SearchRedirectError,
  SearchRequestError,
  TimeoutError,
} from "../utils/errors.js";
import {
  fetchOptionsSchema,
  rustxngReadyzSchema,
  rustxngScrapeResponseSchema,
  rustxngSearchResponseSchema,
  searchOptionsSchema,
} from "./schemas.js";

export interface SearchClientOptions {
  defaultTimeoutMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
  maxResponseBytes?: number;
}

export interface SearchCallOptions {
  signal?: AbortSignal;
}

export interface HealthCallOptions {
  mode?: WebAgentMode;
  state?: ClientLifecycleState;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export function joinEndpointUrl(baseUrl: string, endpointPath: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = endpointPath.startsWith("/")
    ? endpointPath
    : `/${endpointPath}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export async function readBodyTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader && /^\d+$/.test(contentLengthHeader.trim())) {
    const declared = Number(contentLengthHeader.trim());
    if (declared > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new SearchRequestError(
        `RustXNG response exceeded maxResponseBytes (${declared} > ${maxBytes}).`,
        { status: response.status, retryable: false },
      );
    }
  }

  if (!response.body) {
    const text = await response.text();
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > maxBytes) {
      throw new SearchRequestError(
        `RustXNG response exceeded maxResponseBytes (${bytes} > ${maxBytes}).`,
        { status: response.status, retryable: false },
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new SearchRequestError(
            `RustXNG response exceeded maxResponseBytes (> ${maxBytes} bytes).`,
            { status: response.status, retryable: false },
          );
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(combined);
}

export class SearchClient {
  private readonly defaultTimeoutMs: number;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly maxResponseBytes: number;

  constructor(options: SearchClientOptions = {}) {
    this.defaultTimeoutMs =
      options.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.headers = options.headers ? { ...options.headers } : {};
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.maxResponseBytes =
      options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  }

  async search(
    baseUrl: string,
    input: SearchOptions,
    callOptions: SearchCallOptions = {},
  ): Promise<SearchResponse> {
    const startedAt = Date.now();

    const parsedInput = searchOptionsSchema.safeParse(input);
    if (!parsedInput.success) {
      const summary = parsedInput.error.issues
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; ");
      throw new InvalidSearchInputError(`Invalid search input: ${summary}`, {
        details: { issues: parsedInput.error.issues },
      });
    }

    const opts = parsedInput.data;
    const timeoutMs = opts.timeoutMs ?? this.defaultTimeoutMs;
    const url = new URL(joinEndpointUrl(baseUrl, "/search"));
    url.searchParams.set("format", "json");
    url.searchParams.set("q", opts.query);

    if (opts.maxResults !== undefined) {
      url.searchParams.set("max_results", String(opts.maxResults));
    }
    if (opts.page !== undefined) {
      url.searchParams.set("pageno", String(opts.page));
    }
    if (opts.language !== undefined) {
      url.searchParams.set("language", opts.language);
    }
    if (opts.locale !== undefined) {
      url.searchParams.set("locale", opts.locale);
    }
    if (opts.categories && opts.categories.length > 0) {
      url.searchParams.set("categories", opts.categories.join(","));
    }
    if (opts.engines && opts.engines.length > 0) {
      url.searchParams.set("engines", opts.engines.join(","));
    }
    if (opts.safesearch !== undefined) {
      url.searchParams.set("safesearch", String(opts.safesearch));
    }
    if (opts.timeRange !== undefined) {
      url.searchParams.set("time_range", opts.timeRange);
    }
    if (opts.includeDomains && opts.includeDomains.length > 0) {
      url.searchParams.set("include_domains", opts.includeDomains.join(","));
    }
    if (opts.excludeDomains && opts.excludeDomains.length > 0) {
      url.searchParams.set("exclude_domains", opts.excludeDomains.join(","));
    }
    if (opts.mode !== undefined) {
      url.searchParams.set("mode", opts.mode);
    }
    if (opts.explain) {
      url.searchParams.set("explain", "1");
    }
    url.searchParams.set(
      "timeout_limit",
      String(Math.max(1, Math.ceil(timeoutMs / 1000))),
    );

    const timeout = createTimeoutSignal(timeoutMs);
    const combined = combineAbortSignals([
      input.signal,
      callOptions.signal,
      timeout.signal,
    ]);

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "application/json",
          ...this.headers,
        },
        signal: combined.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location") ?? undefined;
        await response.body?.cancel().catch(() => {});
        throw new SearchRedirectError(
          `Blocked redirect (HTTP ${response.status}) from RustXNG /search.`,
          { status: response.status, location },
        );
      }

      if (!response.ok) {
        const bodyPreview = (
          await readBodyTextWithLimit(
            response,
            Math.min(this.maxResponseBytes, 16 * 1024),
          ).catch(() => "")
        ).slice(0, 500);
        const retryAfterMs =
          response.status === 429
            ? parseRetryAfterMs(response.headers.get("retry-after"))
            : undefined;
        const retryable = response.status === 429 || response.status >= 500;
        throw new SearchRequestError(
          `RustXNG /search returned HTTP ${response.status}${bodyPreview ? `: ${bodyPreview}` : ""}`,
          {
            status: response.status,
            retryAfterMs,
            retryable,
          },
        );
      }

      const text = await readBodyTextWithLimit(response, this.maxResponseBytes);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(text);
      } catch (cause) {
        const contentType = response.headers.get("content-type") ?? "unknown";
        throw new SearchRequestError(
          `RustXNG /search returned non-JSON body (content-type: ${contentType}).`,
          { status: response.status, cause, retryable: false },
        );
      }

      const parsedBody = rustxngSearchResponseSchema.safeParse(rawJson);
      if (!parsedBody.success) {
        throw new SearchRequestError(
          `RustXNG /search JSON payload failed schema validation: ${parsedBody.error.message}`,
          { status: response.status, retryable: false },
        );
      }

      const data = parsedBody.data;
      const results: SearchResult[] = data.results.map((item) => {
        const engines =
          item.engines && item.engines.length > 0
            ? item.engines
            : item.engine
              ? [item.engine]
              : [];
        return {
          title: item.title,
          url: item.url,
          content: item.content ?? "",
          ...(item.engine !== undefined ? { engine: item.engine } : {}),
          engines,
          ...(item.score !== undefined ? { score: item.score } : {}),
          ...(item.relevance_score !== undefined
            ? { relevanceScore: item.relevance_score }
            : {}),
          ...(item.category !== undefined ? { category: item.category } : {}),
          ...(item.source_family !== undefined
            ? { sourceFamily: item.source_family }
            : {}),
        };
      });

      const unresponsiveEngines: Array<[string, string]> = (
        data.unresponsive_engines ?? []
      ).map((entry) => [entry[0] ?? "unknown", entry[1] ?? ""]);

      return {
        query: data.query ?? opts.query,
        results,
        ...(data.number_of_results !== undefined
          ? { numberOfResults: data.number_of_results }
          : {}),
        suggestions: data.suggestions ?? [],
        unresponsiveEngines,
        ...(data.search_mode !== undefined
          ? { searchMode: data.search_mode }
          : {}),
        ...(data.fallback_used !== undefined
          ? { fallbackUsed: data.fallback_used }
          : {}),
        elapsedMs: Date.now() - startedAt,
        raw: rawJson,
      };
    } catch (err) {
      if (
        err instanceof SearchRedirectError ||
        err instanceof SearchRequestError ||
        err instanceof InvalidSearchInputError ||
        err instanceof TimeoutError
      ) {
        throw err;
      }
      if (timeout.signal.aborted) {
        throw new TimeoutError(
          `RustXNG /search request timed out after ${timeoutMs}ms.`,
          { cause: err },
        );
      }
      if (input.signal?.aborted || callOptions.signal?.aborted) {
        throw new SearchRequestError("RustXNG /search request was aborted.", {
          cause: err,
          retryable: false,
        });
      }
      throw new SearchRequestError(
        `Failed to reach RustXNG at "${baseUrl}": ${(err as Error)?.message ?? String(err)}`,
        { cause: err, retryable: true },
      );
    } finally {
      combined.cleanup();
      timeout.cleanup();
    }
  }

  async fetch(
    baseUrl: string,
    input: FetchOptions,
    callOptions: SearchCallOptions = {},
  ): Promise<FetchResponse> {
    const startedAt = Date.now();
    const parsedInput = fetchOptionsSchema.safeParse(input);
    if (!parsedInput.success) {
      const summary = parsedInput.error.issues
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; ");
      throw new InvalidSearchInputError(`Invalid fetch input: ${summary}`, {
        details: { issues: parsedInput.error.issues },
      });
    }

    const opts = parsedInput.data;
    const timeoutMs = opts.timeoutMs ?? this.defaultTimeoutMs;
    const url = new URL(joinEndpointUrl(baseUrl, "/scrape"));
    url.searchParams.set("url", opts.url);
    url.searchParams.set("formats", (opts.formats ?? ["markdown"]).join(","));
    url.searchParams.set("max_chars", String(opts.maxChars ?? 8_000));

    const timeout = createTimeoutSignal(timeoutMs);
    const combined = combineAbortSignals([
      input.signal,
      callOptions.signal,
      timeout.signal,
    ]);

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "application/json",
          ...this.headers,
        },
        signal: combined.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location") ?? undefined;
        await response.body?.cancel().catch(() => {});
        throw new SearchRedirectError(
          `Blocked redirect (HTTP ${response.status}) from RustXNG /scrape.`,
          { status: response.status, location },
        );
      }

      if (!response.ok) {
        const bodyPreview = (
          await readBodyTextWithLimit(
            response,
            Math.min(this.maxResponseBytes, 16 * 1024),
          ).catch(() => "")
        ).slice(0, 500);

        let errorKind: string | undefined;
        let errorMessage = bodyPreview;
        try {
          const parsedErr = JSON.parse(bodyPreview) as {
            error?: string;
            error_kind?: string;
          };
          if (typeof parsedErr.error === "string") {
            errorMessage = parsedErr.error;
          }
          if (typeof parsedErr.error_kind === "string") {
            errorKind = parsedErr.error_kind;
          }
        } catch {
          // non-JSON error body
        }

        if (errorKind === "timeout") {
          throw new TimeoutError(
            `RustXNG /scrape timed out fetching "${opts.url}": ${errorMessage}`,
            { details: { status: response.status, url: opts.url } },
          );
        }

        if (/configured proxies/i.test(errorMessage)) {
          throw new SearchRequestError(
            `RustXNG /scrape is unavailable with HTTP/HTTPS proxy env vars configured (direct connections required for destination IP verification). Run without proxy env vars or configure [fetch] provider = "deepseek" in RustXNG settings. Upstream: ${errorMessage}`,
            { status: response.status, retryable: false },
          );
        }

        const retryAfterMs =
          response.status === 429
            ? parseRetryAfterMs(response.headers.get("retry-after"))
            : undefined;
        const retryable = response.status === 429 || response.status >= 500;
        throw new SearchRequestError(
          `RustXNG /scrape returned HTTP ${response.status}${errorMessage ? `: ${errorMessage}` : ""}`,
          {
            status: response.status,
            retryAfterMs,
            retryable,
            details: errorKind ? { errorKind } : undefined,
          },
        );
      }

      const text = await readBodyTextWithLimit(response, this.maxResponseBytes);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(text);
      } catch (cause) {
        const contentType = response.headers.get("content-type") ?? "unknown";
        throw new SearchRequestError(
          `RustXNG /scrape returned non-JSON body (content-type: ${contentType}).`,
          { status: response.status, cause, retryable: false },
        );
      }

      const parsedBody = rustxngScrapeResponseSchema.safeParse(rawJson);
      if (!parsedBody.success) {
        throw new SearchRequestError(
          `RustXNG /scrape JSON payload failed schema validation: ${parsedBody.error.message}`,
          { status: response.status, retryable: false },
        );
      }

      const data = parsedBody.data;
      return {
        url: data.url,
        status: data.status,
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.canonical !== undefined ? { canonical: data.canonical } : {}),
        ...(data.language !== undefined ? { language: data.language } : {}),
        ...(data.markdown !== undefined ? { markdown: data.markdown } : {}),
        ...(data.links !== undefined ? { links: data.links } : {}),
        ...(data.records !== undefined ? { records: data.records } : {}),
        ...(data.chunks !== undefined ? { chunks: data.chunks } : {}),
        ...(data.raw !== undefined ? { rawContent: data.raw } : {}),
        ...(data.digest !== undefined ? { digest: data.digest } : {}),
        truncated: data.truncated ?? false,
        ...(data.fetched_at !== undefined ? { fetchedAt: data.fetched_at } : {}),
        elapsedMs: data.elapsed_ms ?? Date.now() - startedAt,
        raw: rawJson,
      };
    } catch (err) {
      if (
        err instanceof SearchRedirectError ||
        err instanceof SearchRequestError ||
        err instanceof InvalidSearchInputError ||
        err instanceof TimeoutError
      ) {
        throw err;
      }
      if (timeout.signal.aborted) {
        throw new TimeoutError(
          `RustXNG /scrape request timed out after ${timeoutMs}ms.`,
          { cause: err },
        );
      }
      if (input.signal?.aborted || callOptions.signal?.aborted) {
        throw new SearchRequestError("RustXNG /scrape request was aborted.", {
          cause: err,
          retryable: false,
        });
      }
      throw new SearchRequestError(
        `Failed to reach RustXNG /scrape at "${baseUrl}": ${(err as Error)?.message ?? String(err)}`,
        { cause: err, retryable: true },
      );
    } finally {
      combined.cleanup();
      timeout.cleanup();
    }
  }

  async health(
    baseUrl: string,
    options: HealthCallOptions = {},
  ): Promise<HealthStatus> {
    const mode = options.mode ?? "remote";
    const state = options.state ?? "ready";
    const timeoutMs = options.timeoutMs ?? Math.min(this.defaultTimeoutMs, 5_000);
    const timeout = createTimeoutSignal(timeoutMs);
    const combined = combineAbortSignals([options.signal, timeout.signal]);

    try {
      const [liveRes, readyRes] = await Promise.all([
        this.fetchImpl(joinEndpointUrl(baseUrl, "/healthz"), {
          method: "GET",
          redirect: "manual",
          headers: this.headers,
          signal: combined.signal,
        }),
        this.fetchImpl(joinEndpointUrl(baseUrl, "/readyz"), {
          method: "GET",
          redirect: "manual",
          headers: this.headers,
          signal: combined.signal,
        }),
      ]);

      const live = liveRes.status === 200;
      await liveRes.body?.cancel().catch(() => {});

      let ready = false;
      let engines: number | undefined;
      let localIndex: boolean | undefined;
      let reasons: string[] | undefined;

      const readyText = await readBodyTextWithLimit(
        readyRes,
        Math.min(this.maxResponseBytes, 256 * 1024),
      ).catch(() => "");

      if (readyText) {
        try {
          const parsed = rustxngReadyzSchema.safeParse(JSON.parse(readyText));
          if (parsed.success) {
            ready = readyRes.status === 200 && parsed.data.ready !== false;
            engines = parsed.data.engines;
            localIndex = parsed.data.local_index;
            reasons = parsed.data.reasons;
          }
        } catch {
          ready = readyRes.status === 200;
        }
      } else {
        ready = readyRes.status === 200;
      }

      return {
        ok: live && ready,
        state,
        mode,
        baseUrl,
        live,
        ready,
        ...(engines !== undefined ? { engines } : {}),
        ...(localIndex !== undefined ? { localIndex } : {}),
        ...(reasons !== undefined ? { reasons } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        state,
        mode,
        baseUrl,
        live: false,
        ready: false,
        error: (err as Error)?.message ?? String(err),
      };
    } finally {
      combined.cleanup();
      timeout.cleanup();
    }
  }
}
