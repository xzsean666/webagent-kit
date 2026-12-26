export type WebAgentMode = "local" | "remote";
export type RustXngProfile = "standard" | "full" | "clean";
export type RustXngSearchMode =
  | "hybrid"
  | "local_first"
  | "local_only"
  | "external_only";

export type ClientLifecycleState =
  | "idle"
  | "starting"
  | "ready"
  | "stopping"
  | "closed"
  | "error";

export type LibcFlavor = "glibc" | "musl" | "none";

export interface WebAgentLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface WebAgentClientOptions {
  /** Default: "local" (or WEBAGENT_MODE env). */
  mode?: WebAgentMode;
  /** Required when mode === "remote" (or WEBAGENT_REMOTE_URL env). */
  baseUrl?: string;
  /** Local Mode bind host. Default: "127.0.0.1". */
  host?: string;
  /** Local Mode port. Omit or 0 to pick a free loopback port automatically. */
  port?: number;
  /** RustXNG built-in profile. Default: "full" (free keyless engines active; optional BYOK engines skipped when no key is set). */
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

export interface ResolvedConfig {
  mode: WebAgentMode;
  baseUrl?: string;
  host: string;
  port: number;
  profile: RustXngProfile;
  configPath?: string;
  binaryPath?: string;
  cacheDir?: string;
  autoDownload: boolean;
  downloadBaseUrl?: string;
  idleTimeoutSeconds: number;
  startupTimeoutMs: number;
  shutdownTimeoutMs: number;
  defaultTimeoutMs: number;
  fetch: typeof globalThis.fetch;
  logger: WebAgentLogger;
  headers?: Record<string, string>;
  maxResponseBytes: number;
}

export interface PlatformTarget {
  platform: NodeJS.Platform;
  arch: string;
  libc: LibcFlavor;
  target: string;
  isWindows: boolean;
  executableExtension: "" | ".exe";
  note?: string;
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
  /** Time filter (e.g. "day", "week", "month", "year"). Mapped to `time_range`. */
  timeRange?: string;
  /** Domain allowlist. Mapped to `include_domains`. */
  includeDomains?: string[];
  /** Domain blocklist. Mapped to `exclude_domains`. */
  excludeDomains?: string[];
  /** RustXNG search mode override. Mapped to `mode`. */
  mode?: RustXngSearchMode;
  /** Include RustXNG score breakdown. Mapped to `explain=1`. */
  explain?: boolean;
  /** Request timeout override in ms (also sends `timeout_limit` in seconds). */
  timeoutMs?: number;
  /** Caller cancellation signal. */
  signal?: AbortSignal;
}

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
  searchMode?: RustXngSearchMode;
  fallbackUsed?: boolean;
  elapsedMs: number;
  /** Raw upstream JSON (omitted from Agent Tool / MCP compact output). */
  raw?: unknown;
}

export type FetchFormat = "markdown" | "links" | "records" | "raw" | "chunks";

export interface FetchOptions {
  /** Target absolute http(s) URL to read via RustXNG /scrape. */
  url: string;
  /** Output formats requested from RustXNG. Default: ["markdown"]. */
  formats?: FetchFormat[];
  /** Character limit for markdown/raw content (default 8000; 0 = upstream cap). */
  maxChars?: number;
  /** Request timeout override in ms. */
  timeoutMs?: number;
  /** Caller cancellation signal. */
  signal?: AbortSignal;
}

export interface FetchResponse {
  url: string;
  status: string;
  title?: string;
  description?: string;
  canonical?: string;
  language?: string;
  markdown?: string;
  links?: string[];
  records?: unknown[];
  chunks?: unknown[];
  rawContent?: string;
  digest?: string;
  truncated: boolean;
  fetchedAt?: string;
  elapsedMs: number;
  raw?: unknown;
}
