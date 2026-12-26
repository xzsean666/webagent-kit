import { type ChildProcess, spawn } from "node:child_process";
import type { BinaryManager } from "../binary/manager.js";
import type {
  RustXngProfile,
  RuntimeInfo,
  WebAgentLogger,
} from "../types/index.js";
import { combineAbortSignals, createTimeoutSignal } from "../utils/abort.js";
import {
  DEFAULT_HOST,
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  DEFAULT_PORT,
  DEFAULT_PROFILE,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_STARTUP_TIMEOUT_MS,
  buildLoopbackUrl,
  isLoopbackHost,
} from "../utils/config.js";
import { InvalidConfigError, RuntimeStartError } from "../utils/errors.js";
import { emitLog } from "../utils/logger.js";
import { findFreePort } from "./port.js";

const MAX_STDERR_TAIL_BYTES = 8 * 1024; // 8 KiB
const MAX_EPHEMERAL_PORT_RETRIES = 3;
const READINESS_POLL_INTERVAL_MS = 100;

class BoundedTailBuffer {
  private buffer: Buffer = Buffer.alloc(0);

  constructor(private readonly maxBytes: number) {}

  append(chunk: Buffer | string): void {
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
    const combined =
      this.buffer.length === 0 ? incoming : Buffer.concat([this.buffer, incoming]);
    this.buffer =
      combined.length > this.maxBytes
        ? combined.subarray(combined.length - this.maxBytes)
        : combined;
  }

  toString(): string {
    return this.buffer.toString("utf8").trim();
  }

  clear(): void {
    this.buffer = Buffer.alloc(0);
  }
}

export interface RuntimeExitEvent {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderrTail: string;
}

export interface RuntimeManagerOptions {
  host?: string;
  port?: number;
  profile?: RustXngProfile;
  configPath?: string;
  idleTimeoutSeconds?: number;
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  binaryManager: BinaryManager;
  fetch?: typeof globalThis.fetch;
  logger?: WebAgentLogger;
  onUnexpectedExit?: (event: RuntimeExitEvent) => void;
}

export interface RuntimeStartOptions {
  signal?: AbortSignal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isBindConflict(stderr: string): boolean {
  return /address already in use|addrinuse|eaddrinuse|failed to bind|already in use/i.test(
    stderr,
  );
}

export class RuntimeManager {
  private readonly host: string;
  private readonly configuredPort: number;
  private readonly profile: RustXngProfile;
  private readonly configPath?: string;
  private readonly idleTimeoutSeconds: number;
  private readonly startupTimeoutMs: number;
  private readonly shutdownTimeoutMs: number;
  private readonly binaryManager: BinaryManager;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly logger?: WebAgentLogger;
  private readonly onUnexpectedExit?: (event: RuntimeExitEvent) => void;

  private child?: ChildProcess;
  private info?: RuntimeInfo;
  private lastExit?: RuntimeExitEvent;
  private stderrTail = new BoundedTailBuffer(MAX_STDERR_TAIL_BYTES);
  private startPromise?: Promise<RuntimeInfo>;
  private stopPromise?: Promise<void>;
  private stopRequested = false;
  private exitHandler?: () => void;

  constructor(options: RuntimeManagerOptions) {
    this.host = (options.host ?? DEFAULT_HOST).trim();
    if (!isLoopbackHost(this.host)) {
      throw new InvalidConfigError(
        `Local Mode refuses non-loopback host "${this.host}". Bind strictly to 127.0.0.1, localhost, or ::1.`,
      );
    }
    this.configuredPort = options.port ?? DEFAULT_PORT;
    this.profile = options.profile ?? DEFAULT_PROFILE;
    this.configPath = options.configPath;
    this.idleTimeoutSeconds =
      options.idleTimeoutSeconds ?? DEFAULT_IDLE_TIMEOUT_SECONDS;
    this.startupTimeoutMs =
      options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
    this.shutdownTimeoutMs =
      options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
    this.binaryManager = options.binaryManager;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.logger = options.logger;
    this.onUnexpectedExit = options.onUnexpectedExit;
  }

  getInfo(): RuntimeInfo | undefined {
    return this.info ? { ...this.info } : undefined;
  }

  getLastExit(): RuntimeExitEvent | undefined {
    return this.lastExit ? { ...this.lastExit } : undefined;
  }

  isRunning(): boolean {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  private detachProcessExitHook(): void {
    if (this.exitHandler) {
      process.off("exit", this.exitHandler);
      this.exitHandler = undefined;
    }
  }

  private attachProcessExitHook(child: ChildProcess): void {
    this.detachProcessExitHook();
    // Library layer registers ONLY synchronous process.on("exit") cleanup.
    // SIGINT/SIGTERM belong strictly to standalone CLI entrypoints.
    this.exitHandler = () => {
      if (child.exitCode === null) {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
    };
    process.on("exit", this.exitHandler);
  }

  private async terminateChild(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (killTimer) clearTimeout(killTimer);
        child.off("exit", finish);
        child.off("error", finish);
        resolve();
      };

      child.once("exit", finish);
      child.once("error", finish);

      try {
        if (process.platform === "win32") {
          child.kill();
        } else {
          child.kill("SIGTERM");
        }
      } catch {
        finish();
        return;
      }

      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          emitLog(this.logger, "warn", "RustXNG did not exit gracefully; sending SIGKILL", {
            pid: child.pid,
          });
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
        // Guarantee resolution even if OS delays exit notification.
        setTimeout(finish, 250).unref?.();
      }, this.shutdownTimeoutMs);
      killTimer.unref?.();
    });
  }

  private async waitForReadiness(
    baseUrl: string,
    child: ChildProcess,
    signal?: AbortSignal,
  ): Promise<void> {
    const deadline = Date.now() + this.startupTimeoutMs;
    let lastReasons: string[] | undefined;
    let lastProbeError: string | undefined;

    while (Date.now() < deadline) {
      if (this.stopRequested) {
        throw new RuntimeStartError("Runtime startup aborted because stop() was called.", {
          retryable: false,
          stderrTail: this.stderrTail.toString(),
        });
      }
      if (signal?.aborted) {
        throw new RuntimeStartError("Runtime startup aborted by caller signal.", {
          retryable: false,
          cause: signal.reason,
          stderrTail: this.stderrTail.toString(),
        });
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new RuntimeStartError(
          `RustXNG exited prematurely during startup (code=${child.exitCode}, signal=${child.signalCode}).`,
          {
            stderrTail: this.stderrTail.toString(),
            details: { exitCode: child.exitCode, signal: child.signalCode },
          },
        );
      }

      const probeTimeout = createTimeoutSignal(
        Math.min(1000, Math.max(150, deadline - Date.now())),
      );
      const combined = combineAbortSignals([signal, probeTimeout.signal]);
      try {
        const liveRes = await this.fetchImpl(`${baseUrl}/healthz`, {
          method: "GET",
          redirect: "manual",
          signal: combined.signal,
        });
        const liveOk = liveRes.status === 200;
        await liveRes.body?.cancel().catch(() => {});

        if (liveOk) {
          const readyRes = await this.fetchImpl(`${baseUrl}/readyz`, {
            method: "GET",
            redirect: "manual",
            signal: combined.signal,
          });
          const readyText = await readyRes.text().catch(() => "");
          if (readyRes.status === 200) {
            try {
              const payload = JSON.parse(readyText) as {
                ready?: boolean;
                reasons?: string[];
              };
              if (payload.ready !== false) {
                return;
              }
              lastReasons = payload.reasons;
            } catch {
              return;
            }
          } else {
            try {
              const payload = JSON.parse(readyText) as { reasons?: string[] };
              lastReasons = payload.reasons;
            } catch {
              lastProbeError = `HTTP ${readyRes.status}`;
            }
          }
        }
      } catch (err) {
        lastProbeError = (err as Error)?.message ?? String(err);
      } finally {
        combined.cleanup();
        probeTimeout.cleanup();
      }

      await sleep(READINESS_POLL_INTERVAL_MS, signal);
    }

    const reasonText =
      lastReasons && lastReasons.length > 0
        ? ` Reasons: ${lastReasons.join(", ")}.`
        : lastProbeError
          ? ` Last probe error: ${lastProbeError}.`
          : "";
    throw new RuntimeStartError(
      `RustXNG failed to become ready at ${baseUrl} within ${this.startupTimeoutMs}ms.${reasonText}`,
      {
        stderrTail: this.stderrTail.toString(),
        details: { reasons: lastReasons, baseUrl },
      },
    );
  }

  private async doStart(options: RuntimeStartOptions): Promise<RuntimeInfo> {
    this.stopRequested = false;
    const binaryInfo = await this.binaryManager.ensureBinary({
      signal: options.signal,
    });

    if (this.stopRequested) {
      throw new RuntimeStartError("Runtime startup cancelled by stop().", {
        retryable: false,
      });
    }

    const maxAttempts =
      this.configuredPort === 0 ? MAX_EPHEMERAL_PORT_RETRIES : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const port =
        this.configuredPort === 0
          ? await findFreePort(this.host)
          : this.configuredPort;
      const baseUrl = buildLoopbackUrl(this.host, port);
      const args = [
        "--bind",
        this.host.replace(/^\[|\]$/g, ""),
        "--port",
        String(port),
        "--profile",
        this.profile,
      ];
      if (this.configPath) {
        args.push("--config", this.configPath);
      }

      this.stderrTail.clear();
      this.lastExit = undefined;

      emitLog(this.logger, "info", "Starting RustXNG process", {
        binaryPath: binaryInfo.path,
        baseUrl,
        profile: this.profile,
        attempt,
      });

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        RUSTXNG_IDLE_TIMEOUT: String(this.idleTimeoutSeconds),
      };

      const child = spawn(binaryInfo.path, args, {
        env,
        stdio: ["ignore", "ignore", "pipe"],
        shell: false,
      });

      this.child = child;
      this.attachProcessExitHook(child);

      let spawnError: Error | undefined;
      child.once("error", (err) => {
        spawnError = err;
        this.stderrTail.append(err.message);
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        this.stderrTail.append(chunk);
      });

      let startupFinished = false;
      child.once("exit", (code, signal) => {
        const event: RuntimeExitEvent = {
          code,
          signal,
          stderrTail: this.stderrTail.toString(),
        };
        if (this.child === child) {
          this.child = undefined;
          this.info = undefined;
          this.lastExit = event;
          this.detachProcessExitHook();
        }
        if (startupFinished && !this.stopRequested) {
          emitLog(this.logger, "info", "RustXNG process exited", {
            code,
            signal,
          });
          this.onUnexpectedExit?.(event);
        }
      });

      try {
        if (spawnError) {
          throw new RuntimeStartError(
            `Failed to spawn RustXNG binary "${binaryInfo.path}": ${spawnError.message}`,
            { cause: spawnError, stderrTail: this.stderrTail.toString() },
          );
        }

        await this.waitForReadiness(baseUrl, child, options.signal);

        if (this.stopRequested) {
          await this.terminateChild(child);
          throw new RuntimeStartError("Runtime startup cancelled by stop().", {
            retryable: false,
          });
        }

        startupFinished = true;
        const runtimeInfo: RuntimeInfo = {
          mode: "local",
          baseUrl,
          host: this.host,
          port,
          pid: child.pid,
          binaryPath: binaryInfo.path,
          profile: this.profile,
          rustxngVersion: binaryInfo.version,
          startedAt: new Date().toISOString(),
        };
        this.info = runtimeInfo;
        return { ...runtimeInfo };
      } catch (err) {
        lastError = err;
        await this.terminateChild(child);
        if (this.child === child) {
          this.child = undefined;
          this.info = undefined;
          this.detachProcessExitHook();
        }

        const shouldRetry =
          !this.stopRequested &&
          this.configuredPort === 0 &&
          attempt < maxAttempts &&
          isBindConflict(this.stderrTail.toString());

        if (shouldRetry) {
          emitLog(this.logger, "warn", "Ephemeral port conflict; retrying", {
            attempt,
            port,
          });
          continue;
        }
        throw err;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new RuntimeStartError("Failed to start RustXNG runtime.");
  }

  async start(options: RuntimeStartOptions = {}): Promise<RuntimeInfo> {
    if (this.stopPromise) {
      await this.stopPromise;
    }
    if (this.info && this.isRunning()) {
      return { ...this.info };
    }
    if (!this.startPromise) {
      this.startPromise = this.doStart(options).finally(() => {
        this.startPromise = undefined;
      });
    }
    return this.startPromise;
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.stopRequested = true;
    this.stopPromise = (async () => {
      if (this.startPromise) {
        await this.startPromise.catch(() => {});
      }
      const activeChild = this.child;
      if (activeChild) {
        await this.terminateChild(activeChild);
      }
      this.child = undefined;
      this.info = undefined;
      this.detachProcessExitHook();
    })().finally(() => {
      this.stopPromise = undefined;
    });

    return this.stopPromise;
  }
}
