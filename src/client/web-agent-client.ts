import { SearchClient } from "../api/search-client.js";
import { BinaryManager } from "../binary/manager.js";
import { RuntimeManager } from "../runtime/manager.js";
import type {
  ClientLifecycleState,
  ClientStatus,
  FetchOptions,
  FetchResponse,
  HealthStatus,
  ResolvedConfig,
  RuntimeInfo,
  SearchOptions,
  SearchResponse,
  WebAgentClientOptions,
} from "../types/index.js";
import { resolveConfig } from "../utils/config.js";
import {
  ClientClosedError,
  InvalidConfigError,
  SearchRequestError,
  isWebAgentError,
} from "../utils/errors.js";

export interface WebAgentClientDependencies {
  binaryManager?: BinaryManager;
  runtimeManager?: RuntimeManager;
  searchClient?: SearchClient;
}

export class WebAgentClient {
  private readonly config: ResolvedConfig;
  private readonly binaryManager?: BinaryManager;
  private readonly runtimeManager?: RuntimeManager;
  private readonly searchClient: SearchClient;

  private state: ClientLifecycleState = "idle";
  private runtimeInfo?: RuntimeInfo;
  private lastError?: string;
  private readyPromise?: Promise<RuntimeInfo>;
  private closePromise?: Promise<void>;
  private readonly closeController = new AbortController();

  constructor(
    options: WebAgentClientOptions = {},
    deps: WebAgentClientDependencies = {},
  ) {
    this.config = resolveConfig(options);
    this.searchClient =
      deps.searchClient ??
      new SearchClient({
        defaultTimeoutMs: this.config.defaultTimeoutMs,
        headers: this.config.headers,
        fetch: this.config.fetch,
        maxResponseBytes: this.config.maxResponseBytes,
      });

    if (this.config.mode === "local") {
      this.binaryManager =
        deps.binaryManager ??
        new BinaryManager({
          binaryPath: this.config.binaryPath,
          cacheDir: this.config.cacheDir,
          autoDownload: this.config.autoDownload,
          downloadBaseUrl: this.config.downloadBaseUrl,
          fetch: this.config.fetch,
          logger: this.config.logger,
        });

      this.runtimeManager =
        deps.runtimeManager ??
        new RuntimeManager({
          host: this.config.host,
          port: this.config.port,
          profile: this.config.profile,
          configPath: this.config.configPath,
          idleTimeoutSeconds: this.config.idleTimeoutSeconds,
          startupTimeoutMs: this.config.startupTimeoutMs,
          shutdownTimeoutMs: this.config.shutdownTimeoutMs,
          binaryManager: this.binaryManager,
          fetch: this.config.fetch,
          logger: this.config.logger,
          onUnexpectedExit: () => {
            if (this.state !== "closed" && this.state !== "stopping") {
              this.state = "idle";
              this.runtimeInfo = undefined;
            }
          },
        });
    }
  }

  private assertNotClosed(): void {
    if (this.state === "closed" || this.state === "stopping") {
      throw new ClientClosedError();
    }
  }

  private async raceWithSignal<T>(
    promise: Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (!signal) return promise;
    if (signal.aborted) {
      throw new SearchRequestError("Operation aborted before completion.", {
        cause: signal.reason,
        retryable: false,
      });
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(
          new SearchRequestError("Operation aborted while waiting for runtime.", {
            cause: signal.reason,
            retryable: false,
          }),
        );
      };
      signal.addEventListener("abort", onAbort, { once: true });
      promise.then(
        (value) => {
          signal.removeEventListener("abort", onAbort);
          resolve(value);
        },
        (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
      );
    });
  }

  async ensureReady(options: { signal?: AbortSignal } = {}): Promise<RuntimeInfo> {
    this.assertNotClosed();

    if (this.config.mode === "remote") {
      if (!this.config.baseUrl) {
        throw new InvalidConfigError('mode "remote" requires baseUrl.');
      }
      if (!this.runtimeInfo) {
        this.runtimeInfo = {
          mode: "remote",
          baseUrl: this.config.baseUrl,
        };
      }
      this.state = "ready";
      return { ...this.runtimeInfo };
    }

    if (
      this.state === "ready" &&
      this.runtimeInfo &&
      this.runtimeManager?.isRunning()
    ) {
      return { ...this.runtimeInfo };
    }

    if (!this.readyPromise) {
      this.state = "starting";
      this.lastError = undefined;
      const runtime = this.runtimeManager!;
      this.readyPromise = runtime
        .start()
        .then((info) => {
          if (this.state === "closed" || this.state === "stopping") {
            throw new ClientClosedError();
          }
          this.runtimeInfo = info;
          this.state = "ready";
          return info;
        })
        .catch((err) => {
          if (this.state !== "closed" && this.state !== "stopping") {
            this.state = "error";
            this.lastError = (err as Error)?.message ?? String(err);
          }
          throw err;
        })
        .finally(() => {
          this.readyPromise = undefined;
        });
    }

    const info = await this.raceWithSignal(this.readyPromise, options.signal);
    this.assertNotClosed();
    return { ...info };
  }

  async search(input: SearchOptions): Promise<SearchResponse> {
    this.assertNotClosed();
    const maxAttempts = this.config.mode === "local" ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const info = await this.ensureReady({ signal: input.signal });
      this.assertNotClosed();

      try {
        return await this.searchClient.search(info.baseUrl, input, {
          signal: this.closeController.signal,
        });
      } catch (err) {
        if (this.state === "closed" || this.state === "stopping") {
          throw new ClientClosedError(undefined, { cause: err });
        }

        const shouldRestartOnce =
          this.config.mode === "local" &&
          attempt < maxAttempts &&
          isWebAgentError(err) &&
          err.code === "SEARCH_REQUEST_FAILED" &&
          err.retryable &&
          !this.runtimeManager?.isRunning() &&
          !input.signal?.aborted;

        if (shouldRestartOnce) {
          this.state = "idle";
          this.runtimeInfo = undefined;
          continue;
        }
        throw err;
      }
    }

    throw new SearchRequestError("Search failed after restart retry.");
  }

  async fetch(input: FetchOptions): Promise<FetchResponse> {
    this.assertNotClosed();
    const maxAttempts = this.config.mode === "local" ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const info = await this.ensureReady({ signal: input.signal });
      this.assertNotClosed();

      try {
        return await this.searchClient.fetch(info.baseUrl, input, {
          signal: this.closeController.signal,
        });
      } catch (err) {
        if (this.state === "closed" || this.state === "stopping") {
          throw new ClientClosedError(undefined, { cause: err });
        }

        const shouldRestartOnce =
          this.config.mode === "local" &&
          attempt < maxAttempts &&
          isWebAgentError(err) &&
          err.code === "SEARCH_REQUEST_FAILED" &&
          err.retryable &&
          !this.runtimeManager?.isRunning() &&
          !input.signal?.aborted;

        if (shouldRestartOnce) {
          this.state = "idle";
          this.runtimeInfo = undefined;
          continue;
        }
        throw err;
      }
    }

    throw new SearchRequestError("Fetch failed after restart retry.");
  }

  async health(options: { signal?: AbortSignal } = {}): Promise<HealthStatus> {
    if (this.state === "closed") {
      return {
        ok: false,
        state: "closed",
        mode: this.config.mode,
      };
    }

    if (this.config.mode === "local") {
      const running = Boolean(this.runtimeManager?.isRunning());
      if (!running || !this.runtimeInfo?.baseUrl) {
        return {
          ok: false,
          state: this.state,
          mode: "local",
        };
      }
      return this.searchClient.health(this.runtimeInfo.baseUrl, {
        mode: "local",
        state: this.state,
        signal: options.signal,
      });
    }

    return this.searchClient.health(this.config.baseUrl!, {
      mode: "remote",
      state: this.state,
      signal: options.signal,
    });
  }

  getStatus(): ClientStatus {
    return {
      mode: this.config.mode,
      state: this.state,
      ...(this.runtimeInfo?.baseUrl ?? this.config.baseUrl
        ? { baseUrl: this.runtimeInfo?.baseUrl ?? this.config.baseUrl }
        : {}),
      ...(this.runtimeInfo?.pid !== undefined
        ? { pid: this.runtimeInfo.pid }
        : {}),
      ...(this.runtimeInfo?.binaryPath !== undefined
        ? { binaryPath: this.runtimeInfo.binaryPath }
        : {}),
      ...(this.runtimeInfo?.rustxngVersion !== undefined
        ? { rustxngVersion: this.runtimeInfo.rustxngVersion }
        : {}),
      ...(this.lastError !== undefined ? { lastError: this.lastError } : {}),
    };
  }

  async close(): Promise<void> {
    if (this.state === "closed") {
      return;
    }
    if (this.closePromise) {
      return this.closePromise;
    }

    this.state = "stopping";
    this.closeController.abort(new ClientClosedError());

    this.closePromise = (async () => {
      if (this.readyPromise) {
        await this.readyPromise.catch(() => {});
      }
      if (this.runtimeManager) {
        await this.runtimeManager.stop();
      }
      this.runtimeInfo = undefined;
      this.state = "closed";
    })().finally(() => {
      this.closePromise = undefined;
    });

    return this.closePromise;
  }
}
