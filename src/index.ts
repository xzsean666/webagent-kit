export const WEBAGENT_KIT_VERSION = __WEBAGENT_VERSION__;

export {
  WebAgentClient,
  type WebAgentClientDependencies,
} from "./client/index.js";

export {
  SearchClient,
  joinEndpointUrl,
  parseRetryAfterMs,
  readBodyTextWithLimit,
  rustxngReadyzSchema,
  rustxngSearchResponseSchema,
  searchOptionsSchema,
  type HealthCallOptions,
  type SearchCallOptions,
  type SearchClientOptions,
} from "./api/index.js";

export {
  BinaryManager,
  DEFAULT_RUSTXNG_DOWNLOAD_BASE_URL,
  PINNED_RUSTXNG_VERSION,
  RUSTXNG_RELEASE_MANIFEST,
  downloadAndVerifyBinary,
  validateDownloadUrl,
  type BinaryManagerOptions,
  type EnsureBinaryOptions,
} from "./binary/index.js";

export {
  RuntimeManager,
  findFreePort,
  type RuntimeExitEvent,
  type RuntimeManagerOptions,
  type RuntimeStartOptions,
} from "./runtime/index.js";

export {
  BinaryDownloadError,
  ChecksumMismatchError,
  ClientClosedError,
  DEFAULT_HOST,
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_PORT,
  DEFAULT_PROFILE,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_STARTUP_TIMEOUT_MS,
  InvalidConfigError,
  InvalidSearchInputError,
  RuntimeExitedError,
  RuntimeStartError,
  SearchRedirectError,
  SearchRequestError,
  TimeoutError,
  UnsupportedPlatformError,
  WebAgentError,
  buildLoopbackUrl,
  combineAbortSignals,
  createStderrLogger,
  createTimeoutSignal,
  detectLibc,
  detectPlatformTarget,
  formatHostForUrl,
  isLoopbackHost,
  isWebAgentError,
  noopLogger,
  resolveCacheDir,
  resolveConfig,
  type CacheDirOptions,
  type CombinedAbortSignal,
  type LogLevel,
  type PlatformDetectOptions,
  type WebAgentErrorOptions,
} from "./utils/index.js";

export type {
  BinaryInfo,
  ClientLifecycleState,
  ClientStatus,
  HealthStatus,
  LibcFlavor,
  PlatformTarget,
  ResolvedConfig,
  RustXngProfile,
  RustXngReleaseAsset,
  RustXngReleaseManifest,
  RustXngSearchMode,
  RuntimeInfo,
  SearchOptions,
  SearchResponse,
  SearchResult,
  WebAgentClientOptions,
  WebAgentLogger,
  WebAgentMode,
} from "./types/index.js";
