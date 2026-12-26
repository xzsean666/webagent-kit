import type {
  ResolvedConfig,
  RustXngProfile,
  WebAgentClientOptions,
  WebAgentMode,
} from "../types/index.js";
import { InvalidConfigError } from "./errors.js";
import { noopLogger } from "./logger.js";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 0;
export const DEFAULT_PROFILE: RustXngProfile = "standard";
export const DEFAULT_IDLE_TIMEOUT_SECONDS = 300;
export const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MiB

const VALID_MODES = new Set<string>(["local", "remote"]);
const VALID_PROFILES = new Set<string>(["standard", "full", "clean"]);

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function parseHttpUrl(value: string, fieldName: string): string {
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (cause) {
    throw new InvalidConfigError(`${fieldName} must be a valid URL.`, { cause });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidConfigError(
      `${fieldName} must use http: or https: protocol (got "${parsed.protocol}").`,
    );
  }
  return stripTrailingSlashes(trimmed);
}

function parseBooleanEnv(raw: string | undefined, name: string): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "1" || normalized === "true" || normalized === "yes") {
    return true;
  }
  if (normalized === "0" || normalized === "false" || normalized === "no") {
    return false;
  }
  throw new InvalidConfigError(
    `${name} must be a boolean string ("true"/"false"/"1"/"0"), got "${raw}".`,
  );
}

function parseIntegerEnv(
  raw: string | undefined,
  name: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new InvalidConfigError(`${name} must be an integer, got "${raw}".`);
  }
  const num = Number(raw.trim());
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new InvalidConfigError(
      `${name} must be an integer between ${min} and ${max}, got "${raw}".`,
    );
  }
  return num;
}

function validateInteger(
  value: number,
  name: string,
  min: number,
  max: number,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new InvalidConfigError(
      `${name} must be an integer between ${min} and ${max}, got ${value}.`,
    );
  }
  return value;
}

function validatePositiveNumber(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new InvalidConfigError(
      `${name} must be a positive finite number, got ${value}.`,
    );
  }
  return value;
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "localhost" || normalized === "::1") {
    return true;
  }
  const ipv4Parts = normalized.split(".");
  if (ipv4Parts.length === 4 && ipv4Parts[0] === "127") {
    return ipv4Parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) return false;
      const n = Number(part);
      return n >= 0 && n <= 255;
    });
  }
  return false;
}

export function formatHostForUrl(host: string): string {
  const trimmed = host.trim();
  if (trimmed.includes(":") && !trimmed.startsWith("[")) {
    return `[${trimmed}]`;
  }
  return trimmed;
}

export function buildLoopbackUrl(host: string, port: number): string {
  return `http://${formatHostForUrl(host)}:${port}`;
}

export function resolveConfig(
  options: WebAgentClientOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): ResolvedConfig {
  const rawMode = options.mode ?? env.WEBAGENT_MODE?.trim() ?? "local";
  if (!VALID_MODES.has(rawMode)) {
    throw new InvalidConfigError(
      `Invalid mode "${rawMode}". Expected "local" or "remote".`,
    );
  }
  const mode = rawMode as WebAgentMode;

  const rawProfile =
    options.profile ?? env.WEBAGENT_PROFILE?.trim() ?? DEFAULT_PROFILE;
  if (!VALID_PROFILES.has(rawProfile)) {
    throw new InvalidConfigError(
      `Invalid profile "${rawProfile}". Expected "standard", "full", or "clean".`,
    );
  }
  const profile = rawProfile as RustXngProfile;

  const rawBaseUrl = options.baseUrl ?? env.WEBAGENT_REMOTE_URL?.trim();
  let baseUrl: string | undefined;
  if (mode === "remote") {
    if (!rawBaseUrl) {
      throw new InvalidConfigError(
        'mode "remote" requires baseUrl (or WEBAGENT_REMOTE_URL environment variable).',
      );
    }
    baseUrl = parseHttpUrl(rawBaseUrl, "baseUrl");
  } else if (rawBaseUrl) {
    baseUrl = parseHttpUrl(rawBaseUrl, "baseUrl");
  }

  const host = (options.host ?? env.WEBAGENT_HOST?.trim() ?? DEFAULT_HOST).trim();
  if (!host) {
    throw new InvalidConfigError("host must not be empty.");
  }

  const port =
    options.port !== undefined
      ? validateInteger(options.port, "port", 0, 65535)
      : (parseIntegerEnv(env.WEBAGENT_PORT, "WEBAGENT_PORT", 0, 65535) ??
        DEFAULT_PORT);

  const idleTimeoutSeconds =
    options.idleTimeoutSeconds !== undefined
      ? validateInteger(
          options.idleTimeoutSeconds,
          "idleTimeoutSeconds",
          0,
          Number.MAX_SAFE_INTEGER,
        )
      : (parseIntegerEnv(
          env.WEBAGENT_IDLE_TIMEOUT,
          "WEBAGENT_IDLE_TIMEOUT",
          0,
          Number.MAX_SAFE_INTEGER,
        ) ?? DEFAULT_IDLE_TIMEOUT_SECONDS);

  const autoDownload =
    options.autoDownload ??
    parseBooleanEnv(env.WEBAGENT_AUTO_DOWNLOAD, "WEBAGENT_AUTO_DOWNLOAD") ??
    true;

  const rawDownloadBaseUrl =
    options.downloadBaseUrl ?? env.WEBAGENT_DOWNLOAD_BASE_URL?.trim();
  const downloadBaseUrl = rawDownloadBaseUrl
    ? parseHttpUrl(rawDownloadBaseUrl, "downloadBaseUrl")
    : undefined;

  const startupTimeoutMs = validatePositiveNumber(
    options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS,
    "startupTimeoutMs",
  );
  const shutdownTimeoutMs = validatePositiveNumber(
    options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS,
    "shutdownTimeoutMs",
  );
  const defaultTimeoutMs = validatePositiveNumber(
    options.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    "defaultTimeoutMs",
  );
  const maxResponseBytes = validateInteger(
    options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    "maxResponseBytes",
    1024,
    256 * 1024 * 1024,
  );

  const binaryPath =
    options.binaryPath?.trim() || env.WEBAGENT_BINARY_PATH?.trim() || undefined;
  const cacheDir =
    options.cacheDir?.trim() || env.WEBAGENT_CACHE_DIR?.trim() || undefined;
  const configPath = options.configPath?.trim() || undefined;

  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new InvalidConfigError(
      "No fetch implementation available. Node.js >= 20.0.0 or options.fetch is required.",
    );
  }

  return {
    mode,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    host,
    port,
    profile,
    ...(configPath !== undefined ? { configPath } : {}),
    ...(binaryPath !== undefined ? { binaryPath } : {}),
    ...(cacheDir !== undefined ? { cacheDir } : {}),
    autoDownload,
    ...(downloadBaseUrl !== undefined ? { downloadBaseUrl } : {}),
    idleTimeoutSeconds,
    startupTimeoutMs,
    shutdownTimeoutMs,
    defaultTimeoutMs,
    fetch: fetchImpl,
    logger: options.logger ?? noopLogger,
    ...(options.headers !== undefined ? { headers: { ...options.headers } } : {}),
    maxResponseBytes,
  };
}
