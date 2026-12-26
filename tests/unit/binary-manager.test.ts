import { createHash } from "node:crypto";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BinaryManager } from "../../src/binary/manager.js";
import {
  PINNED_RUSTXNG_VERSION,
  RUSTXNG_RELEASE_MANIFEST,
} from "../../src/binary/manifest.js";
import type { RustXngReleaseManifest } from "../../src/types/index.js";
import {
  BinaryDownloadError,
  ChecksumMismatchError,
  InvalidConfigError,
  TimeoutError,
} from "../../src/utils/errors.js";
import { detectPlatformTarget } from "../../src/utils/platform.js";

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

describe("RUSTXNG_RELEASE_MANIFEST", () => {
  it("pins v1.5.0 with all 6 verified upstream SHA256 digests", () => {
    expect(PINNED_RUSTXNG_VERSION).toBe("v1.5.0");
    expect(Object.keys(RUSTXNG_RELEASE_MANIFEST.assets)).toHaveLength(6);
    expect(RUSTXNG_RELEASE_MANIFEST.assets["x86_64-unknown-linux-gnu"]?.sha256).toBe(
      "1a4a97fe7474c39a3ec64855e2892ff933e73a1eb324e7e77d71bfd1e1300036",
    );
    expect(RUSTXNG_RELEASE_MANIFEST.assets["aarch64-unknown-linux-gnu"]?.sha256).toBe(
      "81dd2504d4ed579d9264fb7bb1e66ece364385631c34787856e507d6d543933a",
    );
    expect(RUSTXNG_RELEASE_MANIFEST.assets["x86_64-unknown-linux-musl"]?.sha256).toBe(
      "0f01f720a2e5abe4ab3b2441d6d9d7a432e5cde8134c0d8bf239a66ee34fcbc3",
    );
    expect(RUSTXNG_RELEASE_MANIFEST.assets["aarch64-apple-darwin"]?.sha256).toBe(
      "d64fdac33052f46430b6622bf07ab7e163b562a63c715811d025e8b45fac8873",
    );
    expect(RUSTXNG_RELEASE_MANIFEST.assets["x86_64-apple-darwin"]?.sha256).toBe(
      "8d338410c0f40287cd36fae2318c06fa2b2ddf68197c4617fae8a1735f0575c5",
    );
    expect(RUSTXNG_RELEASE_MANIFEST.assets["x86_64-pc-windows-msvc"]?.sha256).toBe(
      "dc7e0bed6814b358511eab65e883cd8f51a058cc52eaf2e3d697c1832d19c27a",
    );
  });
});

describe("BinaryManager", () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let servedPayload: Buffer;
  let requestCount: number;
  let manifest: RustXngReleaseManifest;
  const target = detectPlatformTarget();

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "webagent-bin-test-"));
    servedPayload = Buffer.from("#!/bin/sh\necho fake-rustxng\n", "utf8");
    requestCount = 0;

    manifest = {
      version: "v1.5.0-test",
      assets: {
        [target.target]: {
          target: target.target,
          filename: `rustxng-test-${target.target}${target.executableExtension}`,
          sha256: sha256(servedPayload),
        },
      },
    };

    server = http.createServer((req, res) => {
      requestCount++;
      if (req.url?.startsWith("/redirect/")) {
        res.writeHead(302, {
          Location: `${baseUrl}/${req.url.slice("/redirect/".length)}`,
        });
        res.end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(servedPayload.length),
      });
      res.end(servedPayload);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("downloads, verifies SHA256, caches, and respects force: true", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: baseUrl,
      manifest,
    });

    const first = await manager.ensureBinary();
    expect(first.source).toBe("downloaded");
    expect(first.sha256).toBe(sha256(servedPayload));
    expect(requestCount).toBe(1);
    expect(await readFile(first.path)).toEqual(servedPayload);

    const second = await manager.ensureBinary();
    expect(second.source).toBe("cache");
    expect(requestCount).toBe(1);

    const forced = await manager.ensureBinary({ force: true });
    expect(forced.source).toBe("downloaded");
    expect(requestCount).toBe(2);
  });

  it("follows safe loopback redirects during download", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: `${baseUrl}/redirect`,
      manifest,
    });

    const info = await manager.ensureBinary();
    expect(info.source).toBe("downloaded");
    expect(requestCount).toBe(2);
  });

  it("rejects checksum mismatch, cleans temp files, and preserves healthy cache", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: baseUrl,
      manifest,
    });

    const healthy = await manager.ensureBinary();
    expect(healthy.source).toBe("downloaded");

    // Corrupt upstream response
    servedPayload = Buffer.from("corrupted-payload");
    await expect(manager.ensureBinary({ force: true })).rejects.toThrow(
      ChecksumMismatchError,
    );

    const cachedAfterFail = await readFile(healthy.path);
    expect(cachedAfterFail.toString("utf8")).toContain("fake-rustxng");
  });

  it("serializes concurrent ensureBinary calls via advisory lock", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: baseUrl,
      manifest,
    });

    const results = await Promise.all([
      manager.ensureBinary(),
      manager.ensureBinary(),
      manager.ensureBinary(),
    ]);

    expect(requestCount).toBe(1);
    expect(results.filter((r) => r.source === "downloaded")).toHaveLength(1);
    expect(results.filter((r) => r.source === "cache")).toHaveLength(2);
  });

  it("fails cleanly when autoDownload is false and binary is absent", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: baseUrl,
      autoDownload: false,
      manifest,
    });

    await expect(manager.ensureBinary()).rejects.toThrow(BinaryDownloadError);
    expect(requestCount).toBe(0);
  });

  it("uses explicit binaryPath override and validates existence/executability", async () => {
    const overridePath = path.join(tmpDir, "custom-rustxng");
    await writeFile(overridePath, "#!/bin/sh\necho ok\n", "utf8");
    await chmod(overridePath, 0o755);

    const manager = new BinaryManager({ binaryPath: overridePath, manifest });
    const info = await manager.ensureBinary();
    expect(info.source).toBe("override");
    expect(info.path).toBe(overridePath);
    expect(requestCount).toBe(0);

    const missing = new BinaryManager({
      binaryPath: path.join(tmpDir, "does-not-exist"),
      manifest,
    });
    await expect(missing.ensureBinary()).rejects.toThrow(InvalidConfigError);
  });

  it("rejects non-loopback plain http download URLs", async () => {
    const manager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: "http://example.com/releases",
      manifest,
    });
    await expect(manager.ensureBinary()).rejects.toThrow(BinaryDownloadError);
  });

  it("aborts stalled download stream on timeout and cleans temp file and lock", async () => {
    const stallServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.write(Buffer.from("partial-bytes"));
      // Intentionally hang without ending the response.
    });
    await new Promise<void>((resolve) =>
      stallServer.listen(0, "127.0.0.1", resolve),
    );
    const addr = stallServer.address() as AddressInfo;
    try {
      const manager = new BinaryManager({
        cacheDir: tmpDir,
        downloadBaseUrl: `http://127.0.0.1:${addr.port}`,
        requestTimeoutMs: 250,
        manifest,
      });
      await expect(manager.ensureBinary()).rejects.toThrow(TimeoutError);
      const dir = path.dirname(manager.getCachePath());
      const files = await readdir(dir);
      expect(files).toEqual([]);
    } finally {
      stallServer.closeAllConnections?.();
      await new Promise<void>((resolve) => stallServer.close(() => resolve()));
    }
  });
});
