import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  access,
  mkdir,
  open,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type {
  BinaryInfo,
  LibcFlavor,
  PlatformTarget,
  RustXngReleaseAsset,
  RustXngReleaseManifest,
  WebAgentLogger,
} from "../types/index.js";
import {
  BinaryDownloadError,
  InvalidConfigError,
  UnsupportedPlatformError,
} from "../utils/errors.js";
import { emitLog } from "../utils/logger.js";
import { detectPlatformTarget, resolveCacheDir } from "../utils/platform.js";
import { downloadAndVerifyBinary } from "./downloader.js";
import {
  DEFAULT_RUSTXNG_DOWNLOAD_BASE_URL,
  RUSTXNG_RELEASE_MANIFEST,
} from "./manifest.js";

const DEFAULT_LOCK_TIMEOUT_MS = 180_000;
const DEFAULT_STALE_LOCK_MS = 120_000;
const LOCK_POLL_MS = 100;

interface VerificationMetadata {
  version: string;
  target: string;
  filename: string;
  sha256: string;
  verifiedAt: string;
}

interface LockPayload {
  pid: number;
  createdAt: number;
}

export interface BinaryManagerOptions {
  binaryPath?: string;
  cacheDir?: string;
  autoDownload?: boolean;
  downloadBaseUrl?: string;
  fetch?: typeof globalThis.fetch;
  logger?: WebAgentLogger;
  platform?: NodeJS.Platform;
  arch?: string;
  libc?: LibcFlavor;
  requestTimeoutMs?: number;
  lockTimeoutMs?: number;
  staleLockMs?: number;
  /**
   * Internal code-only testability hook. Never exposed via env vars or CLI.
   * Defaults to the pinned production RUSTXNG_RELEASE_MANIFEST.
   */
  manifest?: RustXngReleaseManifest;
}

export interface EnsureBinaryOptions {
  force?: boolean;
  signal?: AbortSignal;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === "EPERM";
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex").toLowerCase()));
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class BinaryManager {
  private readonly binaryPath?: string;
  private readonly cacheRoot: string;
  private readonly autoDownload: boolean;
  private readonly downloadBaseUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly logger?: WebAgentLogger;
  private readonly manifest: RustXngReleaseManifest;
  private readonly platformDetectOpts: {
    platform?: NodeJS.Platform;
    arch?: string;
    libc?: LibcFlavor;
  };
  private readonly requestTimeoutMs: number;
  private readonly lockTimeoutMs: number;
  private readonly staleLockMs: number;

  constructor(options: BinaryManagerOptions = {}) {
    this.binaryPath = options.binaryPath?.trim() || undefined;
    this.cacheRoot = resolveCacheDir({ cacheDir: options.cacheDir });
    this.autoDownload = options.autoDownload ?? true;
    this.downloadBaseUrl = (
      options.downloadBaseUrl ?? DEFAULT_RUSTXNG_DOWNLOAD_BASE_URL
    ).replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.logger = options.logger;
    this.manifest = options.manifest ?? RUSTXNG_RELEASE_MANIFEST;
    this.platformDetectOpts = {
      platform: options.platform,
      arch: options.arch,
      libc: options.libc,
    };
    this.requestTimeoutMs = options.requestTimeoutMs ?? 120_000;
    this.lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
    this.staleLockMs = options.staleLockMs ?? DEFAULT_STALE_LOCK_MS;
  }

  private resolveTargetAndAsset(): {
    platformTarget: PlatformTarget;
    asset: RustXngReleaseAsset;
  } {
    const platformTarget = detectPlatformTarget(this.platformDetectOpts);
    const asset = this.manifest.assets[platformTarget.target];
    if (!asset) {
      throw new UnsupportedPlatformError(
        `Release manifest ${this.manifest.version} does not contain an asset for target "${platformTarget.target}".`,
        { details: { target: platformTarget.target, version: this.manifest.version } },
      );
    }
    return { platformTarget, asset };
  }

  getCachePath(): string {
    const { platformTarget, asset } = this.resolveTargetAndAsset();
    return path.join(
      this.cacheRoot,
      "rustxng",
      this.manifest.version,
      platformTarget.target,
      asset.filename,
    );
  }

  private getMetaPath(binaryFilePath: string): string {
    return `${binaryFilePath}.verified.json`;
  }

  private getLockPath(binaryFilePath: string): string {
    return path.join(path.dirname(binaryFilePath), ".download.lock");
  }

  private async validateOverride(overridePath: string): Promise<BinaryInfo> {
    const resolved = path.resolve(overridePath);
    let info;
    try {
      info = await stat(resolved);
    } catch (cause) {
      throw new InvalidConfigError(
        `Configured rustxng binary path does not exist: "${resolved}".`,
        { cause },
      );
    }
    if (!info.isFile()) {
      throw new InvalidConfigError(
        `Configured rustxng binary path is not a file: "${resolved}".`,
      );
    }
    if (process.platform !== "win32") {
      try {
        await access(resolved, constants.X_OK);
      } catch (cause) {
        throw new InvalidConfigError(
          `Configured rustxng binary is not executable: "${resolved}".`,
          { cause },
        );
      }
    }
    const sha256 = await computeFileSha256(resolved);
    let target = `${process.platform}-${process.arch}`;
    try {
      target = detectPlatformTarget(this.platformDetectOpts).target;
    } catch {
      // Override explicitly allows unsupported platforms (e.g., locally built binaries).
    }
    return {
      version: "override",
      target,
      path: resolved,
      sha256,
      source: "override",
    };
  }

  private async checkCachedBinary(
    filePath: string,
    platformTarget: PlatformTarget,
    asset: RustXngReleaseAsset,
  ): Promise<BinaryInfo | null> {
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return null;
      if (!platformTarget.isWindows) {
        await access(filePath, constants.X_OK);
      }

      const rawMeta = await readFile(this.getMetaPath(filePath), "utf8");
      const meta = JSON.parse(rawMeta) as Partial<VerificationMetadata>;
      const expectedSha = asset.sha256.trim().toLowerCase();
      if (
        meta.version !== this.manifest.version ||
        meta.target !== platformTarget.target ||
        meta.filename !== asset.filename ||
        meta.sha256?.toLowerCase() !== expectedSha
      ) {
        return null;
      }

      const actualSha = await computeFileSha256(filePath);
      if (actualSha !== expectedSha) {
        emitLog(this.logger, "warn", "Cached RustXNG binary checksum mismatch; will re-download", {
          path: filePath,
        });
        return null;
      }

      return {
        version: this.manifest.version,
        target: platformTarget.target,
        path: filePath,
        sha256: actualSha,
        source: "cache",
      };
    } catch {
      return null;
    }
  }

  private async acquireLock(
    lockPath: string,
    signal?: AbortSignal,
  ): Promise<() => Promise<void>> {
    await mkdir(path.dirname(lockPath), { recursive: true });
    const deadline = Date.now() + this.lockTimeoutMs;

    while (true) {
      if (signal?.aborted) {
        throw new BinaryDownloadError("Aborted while waiting for binary cache lock.", {
          cause: signal.reason,
          retryable: false,
        });
      }

      try {
        const handle = await open(lockPath, "wx", 0o600);
        const payload: LockPayload = { pid: process.pid, createdAt: Date.now() };
        await handle.writeFile(JSON.stringify(payload), "utf8");
        await handle.close();
        return async () => {
          await rm(lockPath, { force: true }).catch(() => {});
        };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "EEXIST") {
          throw new BinaryDownloadError(
            `Failed to acquire binary cache lock at "${lockPath}".`,
            { cause: err, retryable: true },
          );
        }

        // Check for stale lock left by a crashed process.
        try {
          const raw = await readFile(lockPath, "utf8");
          const payload = JSON.parse(raw) as Partial<LockPayload>;
          const ageMs =
            typeof payload.createdAt === "number"
              ? Date.now() - payload.createdAt
              : Infinity;
          const deadOwner =
            typeof payload.pid === "number" && !isPidAlive(payload.pid);
          if (deadOwner || ageMs > this.staleLockMs) {
            await rm(lockPath, { force: true }).catch(() => {});
            continue;
          }
        } catch {
          try {
            const info = await stat(lockPath);
            if (Date.now() - info.mtimeMs > this.staleLockMs) {
              await rm(lockPath, { force: true }).catch(() => {});
              continue;
            }
          } catch {
            continue;
          }
        }

        if (Date.now() >= deadline) {
          throw new BinaryDownloadError(
            `Timed out waiting for binary cache lock at "${lockPath}".`,
            { retryable: true },
          );
        }

        await sleep(LOCK_POLL_MS, signal).catch((abortErr) => {
          throw new BinaryDownloadError(
            "Aborted while waiting for binary cache lock.",
            { cause: abortErr, retryable: false },
          );
        });
      }
    }
  }

  async resolveInstalled(): Promise<BinaryInfo | null> {
    if (this.binaryPath) {
      return this.validateOverride(this.binaryPath);
    }
    const { platformTarget, asset } = this.resolveTargetAndAsset();
    const cachePath = path.join(
      this.cacheRoot,
      "rustxng",
      this.manifest.version,
      platformTarget.target,
      asset.filename,
    );
    return this.checkCachedBinary(cachePath, platformTarget, asset);
  }

  async ensureBinary(options: EnsureBinaryOptions = {}): Promise<BinaryInfo> {
    if (this.binaryPath) {
      return this.validateOverride(this.binaryPath);
    }

    const { platformTarget, asset } = this.resolveTargetAndAsset();
    const cachePath = path.join(
      this.cacheRoot,
      "rustxng",
      this.manifest.version,
      platformTarget.target,
      asset.filename,
    );

    if (!options.force) {
      const cached = await this.checkCachedBinary(cachePath, platformTarget, asset);
      if (cached) {
        return cached;
      }
    }

    if (!this.autoDownload && !options.force) {
      throw new BinaryDownloadError(
        `RustXNG binary (${this.manifest.version} / ${platformTarget.target}) is not installed and autoDownload is disabled. Run "webagent-kit install" or set WEBAGENT_BINARY_PATH.`,
        { retryable: false },
      );
    }

    const releaseLock = await this.acquireLock(
      this.getLockPath(cachePath),
      options.signal,
    );
    try {
      if (!options.force) {
        const cachedAfterLock = await this.checkCachedBinary(
          cachePath,
          platformTarget,
          asset,
        );
        if (cachedAfterLock) {
          return cachedAfterLock;
        }
      }

      const url = `${this.downloadBaseUrl}/${asset.filename}`;
      emitLog(this.logger, "info", "Downloading RustXNG binary", {
        version: this.manifest.version,
        target: platformTarget.target,
        url,
      });

      const sha256 = await downloadAndVerifyBinary({
        url,
        destPath: cachePath,
        expectedSha256: asset.sha256,
        fetch: this.fetchImpl,
        isWindows: platformTarget.isWindows,
        signal: options.signal,
        timeoutMs: this.requestTimeoutMs,
      });

      const metadata: VerificationMetadata = {
        version: this.manifest.version,
        target: platformTarget.target,
        filename: asset.filename,
        sha256,
        verifiedAt: new Date().toISOString(),
      };
      await writeFile(
        this.getMetaPath(cachePath),
        JSON.stringify(metadata, null, 2),
        "utf8",
      );

      return {
        version: this.manifest.version,
        target: platformTarget.target,
        path: cachePath,
        sha256,
        source: "downloaded",
      };
    } finally {
      await releaseLock();
    }
  }
}
