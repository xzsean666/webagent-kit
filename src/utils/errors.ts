const WEBAGENT_ERROR_BRAND = Symbol.for("webagent-kit.WebAgentError");

export interface WebAgentErrorOptions {
  retryable?: boolean;
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class WebAgentError extends Error {
  readonly [WEBAGENT_ERROR_BRAND] = true;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    options: WebAgentErrorOptions = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = code;
    this.retryable = options.retryable ?? false;
    if (options.details !== undefined) {
      this.details = options.details;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isWebAgentError(err: unknown): err is WebAgentError {
  return (
    typeof err === "object" &&
    err !== null &&
    WEBAGENT_ERROR_BRAND in err &&
    (err as Record<symbol, unknown>)[WEBAGENT_ERROR_BRAND] === true
  );
}

export class InvalidConfigError extends WebAgentError {
  constructor(message: string, options: Omit<WebAgentErrorOptions, "retryable"> = {}) {
    super("INVALID_CONFIG", message, { ...options, retryable: false });
  }
}

export class InvalidSearchInputError extends WebAgentError {
  constructor(message: string, options: Omit<WebAgentErrorOptions, "retryable"> = {}) {
    super("INVALID_SEARCH_INPUT", message, { ...options, retryable: false });
  }
}

export class UnsupportedPlatformError extends WebAgentError {
  constructor(message: string, options: Omit<WebAgentErrorOptions, "retryable"> = {}) {
    super("UNSUPPORTED_PLATFORM", message, { ...options, retryable: false });
  }
}

export class BinaryDownloadError extends WebAgentError {
  constructor(message: string, options: WebAgentErrorOptions = {}) {
    super("BINARY_DOWNLOAD_FAILED", message, {
      ...options,
      retryable: options.retryable ?? true,
    });
  }
}

export class ChecksumMismatchError extends WebAgentError {
  constructor(message: string, options: Omit<WebAgentErrorOptions, "retryable"> = {}) {
    super("CHECKSUM_MISMATCH", message, { ...options, retryable: false });
  }
}

export class RuntimeStartError extends WebAgentError {
  readonly stderrTail?: string;

  constructor(
    message: string,
    options: WebAgentErrorOptions & { stderrTail?: string } = {},
  ) {
    const { stderrTail, ...rest } = options;
    super("RUNTIME_START_FAILED", message, {
      ...rest,
      retryable: rest.retryable ?? true,
      details:
        stderrTail !== undefined
          ? { ...(rest.details ?? {}), stderrTail }
          : rest.details,
    });
    if (stderrTail !== undefined) {
      this.stderrTail = stderrTail;
    }
  }
}

export class RuntimeExitedError extends WebAgentError {
  readonly exitCode?: number | null;
  readonly signal?: NodeJS.Signals | null;

  constructor(
    message: string,
    options: WebAgentErrorOptions & {
      exitCode?: number | null;
      signal?: NodeJS.Signals | null;
    } = {},
  ) {
    const { exitCode, signal, ...rest } = options;
    super("RUNTIME_EXITED", message, {
      ...rest,
      retryable: rest.retryable ?? true,
    });
    if (exitCode !== undefined) {
      this.exitCode = exitCode;
    }
    if (signal !== undefined) {
      this.signal = signal;
    }
  }
}

export class SearchRequestError extends WebAgentError {
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    options: WebAgentErrorOptions & {
      status?: number;
      retryAfterMs?: number;
    } = {},
  ) {
    const { status, retryAfterMs, ...rest } = options;
    super("SEARCH_REQUEST_FAILED", message, {
      ...rest,
      retryable: rest.retryable ?? false,
      details: {
        ...(rest.details ?? {}),
        ...(status !== undefined ? { status } : {}),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
    });
    if (status !== undefined) {
      this.status = status;
    }
    if (retryAfterMs !== undefined) {
      this.retryAfterMs = retryAfterMs;
    }
  }
}

export class SearchRedirectError extends WebAgentError {
  readonly status?: number;
  readonly location?: string;

  constructor(
    message: string,
    options: Omit<WebAgentErrorOptions, "retryable"> & {
      status?: number;
      location?: string;
    } = {},
  ) {
    const { status, location, ...rest } = options;
    super("SEARCH_REDIRECT_BLOCKED", message, {
      ...rest,
      retryable: false,
      details: {
        ...(rest.details ?? {}),
        ...(status !== undefined ? { status } : {}),
        ...(location !== undefined ? { location } : {}),
      },
    });
    if (status !== undefined) {
      this.status = status;
    }
    if (location !== undefined) {
      this.location = location;
    }
  }
}

export class ClientClosedError extends WebAgentError {
  constructor(
    message = "WebAgentClient is closed.",
    options: Omit<WebAgentErrorOptions, "retryable"> = {},
  ) {
    super("CLIENT_CLOSED", message, { ...options, retryable: false });
  }
}

export class TimeoutError extends WebAgentError {
  constructor(message: string, options: WebAgentErrorOptions = {}) {
    super("TIMEOUT", message, {
      ...options,
      retryable: options.retryable ?? true,
    });
  }
}
