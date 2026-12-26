# API & Protocol Contract

This document defines the target public contract for `webagent-kit` MVP (`TASK-002` ~ `TASK-010`).

## 1. Public Exports (`package.json` `exports`)

| Subpath | Primary Exports |
|---|---|
| `webagent-kit` | `WebAgentClient`, `SearchClient`, `BinaryManager`, `RuntimeManager`, `PINNED_RUSTXNG_VERSION`, `RUSTXNG_RELEASE_MANIFEST`, `resolveConfig`, `isWebAgentError`, `WebAgentError` subclasses, all TypeScript types |
| `webagent-kit/adapters/agent` | `createWebSearchTool`, `toOpenAIFunctionTool`, `toAnthropicTool`, `AgentToolDefinition`, `WebSearchToolOptions`, `WebSearchToolOutput` |
| `webagent-kit/adapters/mcp` | `createMcpServer`, `runMcpStdioServer`, `McpServerOptions` |

## 2. Core Client Contract (`WebAgentClient`)

### `WebAgentClientOptions`
```ts
export type WebAgentMode = "local" | "remote";
export type RustXngProfile = "standard" | "full" | "clean";

export interface WebAgentClientOptions {
  /** Default: "local" (or WEBAGENT_MODE env). */
  mode?: WebAgentMode;
  /** Required when mode === "remote" (or WEBAGENT_REMOTE_URL env). */
  baseUrl?: string;
  /** Local Mode bind host. Default: "127.0.0.1". */
  host?: string;
  /** Local Mode port. Omit or 0 to pick a free loopback port automatically. */
  port?: number;
  /** RustXNG built-in profile. Default: "full" (keyless engines active; optional BYOK skipped when no key is set). */
  profile?: RustXngProfile;
  /** Optional RustXNG TOML config file path (-c / --config). */
  configPath?: string;
  /** Explicit rustxng binary path (bypasses download). */
  binaryPath?: string;
  /** Override binary cache directory. */
  cacheDir?: string;
  /** Auto-download missing binary in Local Mode. Default: true. */
  autoDownload?: boolean;
  /** Optional custom download base URL (mirrors / local test servers). */
  downloadBaseUrl?: string;
  /** RustXNG idle auto-exit timeout in seconds (Local Mode). Default: 300; 0 disables. */
  idleTimeoutSeconds?: number;
  /** Runtime startup readiness timeout in ms. Default: 15000. */
  startupTimeoutMs?: number;
  /** Graceful shutdown wait before SIGKILL in ms. Default: 5000. */
  shutdownTimeoutMs?: number;
  /** Default HTTP search timeout in ms. Default: 15000. */
  defaultTimeoutMs?: number;
  /** Optional custom fetch implementation (useful for tests/proxies). */
  fetch?: typeof globalThis.fetch;
  /** Optional stderr-safe logger callback. */
  logger?: WebAgentLogger;
  /** Optional HTTP headers sent in Remote Mode (e.g. reverse-proxy auth). */
  headers?: Record<string, string>;
  /** Max allowed HTTP response body size in bytes from RustXNG. Default: 10 MiB. */
  maxResponseBytes?: number;
}

export type ClientLifecycleState =
  | "idle"
  | "starting"
  | "ready"
  | "stopping"
  | "closed"
  | "error";

export interface WebAgentLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface BinaryInfo {
  version: string;
  target: string;
  path: string;
  sha256: string;
  source: "override" | "cache" | "downloaded";
}

export interface RustXngReleaseAsset {
  target: string;
  filename: string;
  sha256: string;
}

export interface RustXngReleaseManifest {
  version: string;
  assets: Record<string, RustXngReleaseAsset>;
}

export interface RuntimeInfo {
  mode: WebAgentMode;
  baseUrl: string;
  host?: string;
  port?: number;
  pid?: number;
  binaryPath?: string;
  profile?: RustXngProfile;
  rustxngVersion?: string;
  startedAt?: string;
}

export interface HealthStatus {
  ok: boolean;
  state: ClientLifecycleState;
  mode: WebAgentMode;
  baseUrl?: string;
  live?: boolean;
  ready?: boolean;
  engines?: number;
  localIndex?: boolean;
  reasons?: string[];
  error?: string;
}

export interface ClientStatus {
  mode: WebAgentMode;
  state: ClientLifecycleState;
  baseUrl?: string;
  pid?: number;
  binaryPath?: string;
  rustxngVersion?: string;
  lastError?: string;
}
```

### Methods
- `ensureReady(options?: { signal?: AbortSignal }): Promise<RuntimeInfo>`
  - Idempotent, single-flight. In Local Mode: ensures binary, spawns `rustxng`, waits for `/healthz` + `/readyz`. In Remote Mode: validates `baseUrl` and returns remote metadata (does not fail offline construction).
- `search(input: SearchOptions): Promise<SearchResponse>`
  - Calls `ensureReady()` automatically on first use, validates `input` via Zod, queries `GET /search?format=json&...`, returns normalized `SearchResponse`.
- `health(options?: { signal?: AbortSignal }): Promise<HealthStatus>`
  - Checks `/healthz` and `/readyz` on active local or remote endpoint. In Local Mode when state is `"idle"`, returns `{ ok: false, state: "idle", mode: "local" }` without downloading the binary or spawning a process.
- `getStatus(): ClientStatus`
  - Synchronous snapshot (`mode`, `state`, `baseUrl?`, `pid?`, `binaryPath?`, `rustxngVersion?`, `lastError?`).
- `close(): Promise<void>`
  - Idempotent. Aborts in-flight `search()` / `fetch()` requests via an internal client `AbortController`, waits for in-flight startup if active, stops managed child process in Local Mode, and detaches exit hooks. Subsequent calls throw `ClientClosedError`.
- `fetch(input: FetchOptions): Promise<FetchResponse>`
  - Calls `GET /scrape?url=...&formats=markdown&max_chars=...` to extract clean Markdown/PDF content (with `redirect: "manual"`, byte cap, actionable proxy `502` and timeout error mapping).
  - Paired with `createWebFetchTool()` (`webagent-kit/adapters/agent`), MCP `web_fetch` tool (`webagent-kit/adapters/mcp`, supporting `restrictFetchToSearchResults`), and CLI `webagent-kit fetch <url>`.
  - `createWebSearchTool()` also supports optional `engines`, `categories`, `defaultEngines`, `defaultCategories`, `enrichTopResults`, `enrichMaxChars`, and `onResultUrls`.

## 3. Search Request & Response Contract

### `SearchOptions` (Zod-validated)
```ts
export interface SearchOptions {
  /** Required non-empty search query (trimmed; length limit validated). */
  query: string;
  /** 1..=200. Mapped to `max_results`. */
  maxResults?: number;
  /** 1..=1000. Mapped to `pageno`. */
  page?: number;
  /** Language tag/code (e.g. "en", "zh-CN", "ja"). Mapped to `language`. */
  language?: string;
  /** Locale tag. Mapped to `locale`. */
  locale?: string;
  /** Comma-joined categories (e.g. ["general"]). Mapped to `categories`. */
  categories?: string[];
  /** Explicit engine names. Mapped to `engines`. */
  engines?: string[];
  /** Safe search level (0 = off, 1 = moderate, 2 = strict). */
  safesearch?: 0 | 1 | 2;
  /** Time filter (e.g. "day", "month", "year"). Mapped to `time_range`. */
  timeRange?: string;
  /** Domain allowlist. Mapped to `include_domains`. */
  includeDomains?: string[];
  /** Domain blocklist. Mapped to `exclude_domains`. */
  excludeDomains?: string[];
  /** RustXNG search mode override. Mapped to `mode`. */
  mode?: "hybrid" | "local_first" | "local_only" | "external_only";
  /** Include RustXNG score breakdown. Mapped to `explain=1`. */
  explain?: boolean;
  /** Request timeout override in ms (also sends `timeout_limit` in seconds). */
  timeoutMs?: number;
  /** Caller cancellation signal. */
  signal?: AbortSignal;
}
```

### `SearchResponse` & `SearchResult`
```ts
export interface SearchResult {
  title: string;
  url: string;
  content: string;
  engine?: string;
  engines: string[];
  score?: number;
  relevanceScore?: number;
  category?: string;
  sourceFamily?: "local" | "hybrid" | "external";
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  numberOfResults?: number;
  suggestions: string[];
  unresponsiveEngines: Array<[string, string]>;
  searchMode?: "hybrid" | "local_first" | "local_only" | "external_only";
  fallbackUsed?: boolean;
  elapsedMs: number;
  /** Raw upstream JSON (omitted from Agent Tool / MCP compact output). */
  raw?: unknown;
}
```

## 4. Upstream RustXNG HTTP Mapping (`v1.5.0`)

Verified against `RustXNG/RustXNG` `docs/openapi.yaml`:

| SDK Operation | RustXNG Endpoint | Important Behavior |
|---|---|---|
| `search()` | `GET /search?format=json&q=...` | Must always send `format=json` (upstream default is `html`), join paths safely without dropping `baseUrl` subpath prefixes, cap response body at `maxResponseBytes` (default 10 MiB), and use `redirect: "manual"`. Handle `302`, `400`, `429` (`Retry-After`), `5xx` explicitly as typed errors. |
| Liveness probe | `GET /healthz` | `200 text/plain` (`"OK"`). Process alive only. |
| Readiness probe | `GET /readyz` | `200` or `503 application/json` (`{ ready, engines, local_index, reasons, degraded?, engine_status }`). Note: `clean` profile returns `503` without an open local index. |
| Config inspection (optional/CLI) | `GET /config` | `200 application/json`. |

## 5. Typed Error Hierarchy (`WebAgentError`)

All SDK errors extend `WebAgentError` with `{ code, retryable, cause?, details? }` and carry a `Symbol.for("webagent-kit.WebAgentError")` brand. Prefer `isWebAgentError(err)` over bare `instanceof` when catching errors across subpath imports (`webagent-kit`, `webagent-kit/adapters/agent`, `webagent-kit/adapters/mcp`):
- `InvalidConfigError` (`INVALID_CONFIG`, non-retryable)
- `InvalidSearchInputError` (`INVALID_SEARCH_INPUT`, non-retryable)
- `UnsupportedPlatformError` (`UNSUPPORTED_PLATFORM`, non-retryable)
- `BinaryDownloadError` (`BINARY_DOWNLOAD_FAILED`, retryable)
- `ChecksumMismatchError` (`CHECKSUM_MISMATCH`, non-retryable)
- `RuntimeStartError` (`RUNTIME_START_FAILED`, includes bounded stderr tail)
- `RuntimeExitedError` (`RUNTIME_EXITED`, retryable)
- `SearchRequestError` (`SEARCH_REQUEST_FAILED`, includes HTTP `status` and optional `retryAfterMs`)
- `SearchRedirectError` (`SEARCH_REDIRECT_BLOCKED`, non-retryable)
- `ClientClosedError` (`CLIENT_CLOSED`, non-retryable)
- `TimeoutError` (`TIMEOUT`, retryable)

## 6. Agent Tool Adapter Contract (`webagent-kit/adapters/agent`)

### `AgentToolDefinition` (Framework-Agnostic, Structurally Compatible with `ai-session` `ToolSpec`)
```ts
export interface AgentToolExecutionContext {
  callId?: string;
  toolName?: string;
  signal?: AbortSignal;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema object
  execute: (
    args: Record<string, unknown>,
    context?: AgentToolExecutionContext,
  ) => Promise<WebSearchToolOutput>;
}
```

### `web_search` Input JSON Schema
- `query` (`string`, required, non-empty)
- `maxResults` (`integer`, optional, `1..maxAllowedResults`, default `5`)
- `language` (`string`, optional)
- `timeRange` (`string`, optional, enum: `"day" | "week" | "month" | "year"`)
- `includeDomains` (`string[]`, optional)
- `excludeDomains` (`string[]`, optional)
- `page` (`integer`, optional, `1..10`)

### `WebSearchToolOutput`
```ts
export interface WebSearchToolOutput {
  ok: boolean;
  query: string;
  untrustedExternalData: true;
  results: Array<{
    title: string;
    url: string;
    snippet: string; // capped by maxSnippetChars (default 500)
    engines: string[];
    score?: number;
  }>;
  suggestions?: string[];
  unresponsiveEngines?: string[];
  elapsedMs: number;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}
```

- When `execute()` encounters validation/search/runtime errors, it returns `{ ok: false, error: ... }` by default (safe for LLM tool loops) unless caller sets `throwOnError: true`.
- **Consumer tool-cache warning**: If a host framework treats non-throwing returns as successes and caches tool outputs, configure its cache predicate to check `result?.ok === true` (or pass `throwOnError: true`) so failures are never cached.
- `toOpenAIFunctionTool(tool)` outputs `{ type: "function", function: { name, description, parameters } }`.
- `toAnthropicTool(tool)` outputs `{ name, description, input_schema }`.

## 7. MCP Server Contract (`webagent-kit/adapters/mcp`)

- Transport: `stdio` via optional peer dependency `@modelcontextprotocol/sdk` (lazily imported; throws an explicit `InvalidConfigError` with install command if missing).
- `createMcpServer(client, options?)` is **async** (returns `Promise<McpServerLike>`) because `@modelcontextprotocol/sdk` is loaded dynamically at runtime.
- MVP Tool: **`web_search`** (same normalized schema & truncation caps as Agent Tool Adapter).
- Error mapping: returns MCP tool result with `isError: true` and structured text/JSON error payload.
- **Stdout Purity Rule**: Zero `console.log` / stdout writes outside MCP transport; all operational logs go strictly to `stderr`.
- Graceful shutdown: `runMcpStdioServer()` is intended for dedicated stdio server processes (e.g. `webagent-kit mcp`); stops managed RustXNG child process on stdin EOF / `SIGINT` / `SIGTERM`. Library callers embedding `createMcpServer()` directly manage `client.close()` themselves.

## 8. CLI Contract (`webagent-kit`)

| Command | Behavior |
|---|---|
| `webagent-kit install [--force]` | Downloads (or re-downloads) and SHA256-verifies the pinned RustXNG binary into cache; prints summary JSON or text. |
| `webagent-kit status [--json]` | Reports platform/target, cache path, binary availability & version, mode, and optional remote health. |
| `webagent-kit search <query> [--max N] [--lang CODE] [--json]` | Runs one search via `WebAgentClient` and closes cleanly. |
| `webagent-kit mcp [--profile NAME] [--remote URL]` | Starts MCP stdio server exposing `web_search`. |
| `webagent-kit --version` / `--help` | Prints version / usage. |

Exit codes: `0` success, `1` runtime/network/verification error, `2` CLI usage error.

## 9. Environment Variables

| Variable | Effect | Default |
|---|---|---|
| `WEBAGENT_MODE` | `"local"` or `"remote"` | `"local"` |
| `WEBAGENT_REMOTE_URL` | RustXNG base URL for Remote Mode | — |
| `WEBAGENT_BINARY_PATH` | Override local `rustxng` binary path | — |
| `WEBAGENT_CACHE_DIR` | Override binary cache directory | OS user cache |
| `WEBAGENT_PROFILE` | `standard`, `full`, or `clean` | `"full"` |
| `WEBAGENT_HOST` | Local Mode bind host | `"127.0.0.1"` |
| `WEBAGENT_PORT` | Local Mode bind port (`0` = ephemeral) | `0` |
| `WEBAGENT_IDLE_TIMEOUT` | RustXNG idle exit seconds (`0` = never) | `300` |
| `WEBAGENT_AUTO_DOWNLOAD` | `"0"`/`"false"` disables auto download | `"true"` |
| `WEBAGENT_SKIP_DOWNLOAD` | `"1"` skips optional postinstall hook | unset |
| `WEBAGENT_DOWNLOAD_BASE_URL` | Custom release download mirror base URL | GitHub Releases |
| `WEBAGENT_DOWNLOAD_ON_INSTALL` | `"1"` opts into optional non-fatal postinstall download (`TASK-014`) | unset |

## 10. Internal Testability Hook (Code-Only)

- `BinaryManager` accepts an optional constructor parameter `manifest?: RustXngReleaseManifest` (default: pinned `RUSTXNG_RELEASE_MANIFEST`). This parameter is **never** exposed through environment variables or CLI flags, allowing offline integration tests (`TASK-011`) to verify real download -> SHA256 -> cache -> spawn flows against a local test server without modifying the pinned production manifest.
