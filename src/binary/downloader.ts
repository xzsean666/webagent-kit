import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { combineAbortSignals, createTimeoutSignal } from "../utils/abort.js";
import { isLoopbackHost } from "../utils/config.js";
import {
  BinaryDownloadError,
  ChecksumMismatchError,
  TimeoutError,
} from "../utils/errors.js";

const MAX_REDIRECTS = 5;

export interface DownloadAndVerifyOptions {
  url: string;
  destPath: string;
  expectedSha256: string;
  fetch?: typeof globalThis.fetch;
  isWindows?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function validateDownloadUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (cause) {
    throw new BinaryDownloadError(`Invalid download URL: "${rawUrl}".`, {
      cause,
      retryable: false,
    });
  }
  if (parsed.protocol === "https:") {
    return parsed;
  }
  if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
    return parsed;
  }
  throw new BinaryDownloadError(
    `Refusing insecure download URL "${rawUrl}". HTTPS is required (except loopback test servers).`,
    { retryable: false },
  );
}

async function fetchWithValidatedRedirects(
  initialUrl: string,
  fetchImpl: typeof globalThis.fetch,
  signal: AbortSignal,
): Promise<Response> {
  let currentUrl = validateDownloadUrl(initialUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(currentUrl, {
      method: "GET",
      redirect: "manual",
      signal,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new BinaryDownloadError(
          `Download redirect (HTTP ${res.status}) missing Location header.`,
          { retryable: false },
        );
      }
      if (hop === MAX_REDIRECTS) {
        throw new BinaryDownloadError(
          `Download exceeded maximum redirect count (${MAX_REDIRECTS}).`,
          { retryable: false },
        );
      }
      await res.body?.cancel().catch(() => {});
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = validateDownloadUrl(nextUrl).toString();
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new BinaryDownloadError(
        `Failed to download RustXNG binary (HTTP ${res.status} ${res.statusText}).`,
        {
          retryable: res.status === 429 || res.status >= 500,
          details: { status: res.status, url: currentUrl },
        },
      );
    }

    return res;
  }

  throw new BinaryDownloadError("Download redirect loop exhausted.", {
    retryable: false,
  });
}

export async function downloadAndVerifyBinary(
  options: DownloadAndVerifyOptions,
): Promise<string> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const destDir = path.dirname(options.destPath);
  await mkdir(destDir, { recursive: true });

  const suffix = `.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  const tmpPath = `${options.destPath}${suffix}`;
  const timeout = createTimeoutSignal(timeoutMs);
  const combined = combineAbortSignals([options.signal, timeout.signal]);

  try {
    const response = await fetchWithValidatedRedirects(
      options.url,
      fetchImpl,
      combined.signal,
    );

    const hash = createHash("sha256");
    const fileStream = createWriteStream(tmpPath, { flags: "wx", mode: 0o700 });

    const streamDone = new Promise<void>((resolve, reject) => {
      fileStream.once("finish", resolve);
      fileStream.once("error", reject);
      fileStream.once("close", resolve);
    });

    const onAbortDestroy = () => {
      fileStream.destroy(
        combined.signal.reason instanceof Error
          ? combined.signal.reason
          : new Error("Download aborted"),
      );
    };
    combined.signal.addEventListener("abort", onAbortDestroy, { once: true });

    try {
      if (response.body) {
        const reader = response.body.getReader();
        let onReaderAbort: (() => void) | undefined;
        const abortPromise = new Promise<never>((_resolve, reject) => {
          if (combined.signal.aborted) {
            reject(combined.signal.reason ?? new Error("Download aborted"));
            return;
          }
          onReaderAbort = () =>
            reject(combined.signal.reason ?? new Error("Download aborted"));
          combined.signal.addEventListener("abort", onReaderAbort, {
            once: true,
          });
        });
        try {
          while (true) {
            const { done, value } = await Promise.race([
              reader.read(),
              abortPromise,
            ]);
            if (done) break;
            if (value && value.byteLength > 0) {
              hash.update(value);
              if (!fileStream.write(value)) {
                await new Promise<void>((resolve, reject) => {
                  const onDrain = () => {
                    fileStream.off("error", onErr);
                    resolve();
                  };
                  const onErr = (err: Error) => {
                    fileStream.off("drain", onDrain);
                    reject(err);
                  };
                  fileStream.once("drain", onDrain);
                  fileStream.once("error", onErr);
                });
              }
            }
          }
        } finally {
          if (onReaderAbort) {
            combined.signal.removeEventListener("abort", onReaderAbort);
          }
          if (combined.signal.aborted) {
            void reader.cancel().catch(() => {});
          }
          reader.releaseLock();
        }
      } else {
        const buf = Buffer.from(await response.arrayBuffer());
        hash.update(buf);
        fileStream.write(buf);
      }
      fileStream.end();
      await streamDone;
    } catch (err) {
      fileStream.destroy();
      await streamDone.catch(() => {});
      throw err;
    } finally {
      combined.signal.removeEventListener("abort", onAbortDestroy);
    }

    const actualSha256 = hash.digest("hex").toLowerCase();
    const expectedSha256 = options.expectedSha256.trim().toLowerCase();
    if (actualSha256 !== expectedSha256) {
      throw new ChecksumMismatchError(
        `SHA256 mismatch for RustXNG binary: expected ${expectedSha256}, got ${actualSha256}.`,
        {
          details: {
            url: options.url,
            expectedSha256,
            actualSha256,
          },
        },
      );
    }

    if (!options.isWindows) {
      await chmod(tmpPath, 0o755);
    }

    try {
      await rename(tmpPath, options.destPath);
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException)?.code;
      const hint =
        options.isWindows && (code === "EPERM" || code === "EBUSY")
          ? " The existing rustxng.exe may be running; stop active processes before updating."
          : "";
      throw new BinaryDownloadError(
        `Failed to finalize downloaded binary at "${options.destPath}".${hint}`,
        { cause, retryable: false },
      );
    }

    return actualSha256;
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    if (err instanceof ChecksumMismatchError || err instanceof BinaryDownloadError) {
      throw err;
    }
    if (timeout.signal.aborted) {
      throw new TimeoutError(
        `RustXNG binary download timed out after ${timeoutMs}ms.`,
        { cause: err },
      );
    }
    if (options.signal?.aborted) {
      throw new BinaryDownloadError("RustXNG binary download was aborted.", {
        cause: err,
        retryable: false,
      });
    }
    throw new BinaryDownloadError(
      `Failed to download RustXNG binary from "${options.url}". If behind a corporate proxy, set NODE_USE_ENV_PROXY=1, provide WEBAGENT_BINARY_PATH, or use mode: "remote".`,
      { cause: err, retryable: true },
    );
  } finally {
    combined.cleanup();
    timeout.cleanup();
  }
}
