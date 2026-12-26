import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BinaryManager,
  ChecksumMismatchError,
  RuntimeManager,
  WebAgentClient,
  detectPlatformTarget,
  type RustXngReleaseManifest,
} from "../../src/index.js";

const fixtureBinPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/fake-rustxng.mjs",
);

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

describe("local mode E2E (offline fake release + fake rustxng)", () => {
  let tmpDir: string;
  let releaseServer: http.Server;
  let releaseBaseUrl: string;
  let servedPayload: Buffer;
  let manifest: RustXngReleaseManifest;
  let downloadCount: number;
  const target = detectPlatformTarget();
  const prevBehavior = process.env.FAKE_RUSTXNG_BEHAVIOR;

  beforeEach(async () => {
    delete process.env.FAKE_RUSTXNG_BEHAVIOR;
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "webagent-local-e2e-"));
    servedPayload = await readFile(fixtureBinPath);
    downloadCount = 0;

    manifest = {
      version: "v1.5.0-e2e",
      assets: {
        [target.target]: {
          target: target.target,
          filename: `fake-rustxng-${target.target}${target.executableExtension}`,
          sha256: createHash("sha256").update(servedPayload).digest("hex"),
        },
      },
    };

    releaseServer = http.createServer((_req, res) => {
      downloadCount++;
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(servedPayload.length),
      });
      res.end(servedPayload);
    });
    await new Promise<void>((resolve) =>
      releaseServer.listen(0, "127.0.0.1", resolve),
    );
    const addr = releaseServer.address() as AddressInfo;
    releaseBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    if (prevBehavior === undefined) delete process.env.FAKE_RUSTXNG_BEHAVIOR;
    else process.env.FAKE_RUSTXNG_BEHAVIOR = prevBehavior;
    await new Promise<void>((resolve) => releaseServer.close(() => resolve()));
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("downloads -> verifies -> caches -> spawns -> searches concurrently -> shuts down cleanly", async () => {
    const binaryManager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: releaseBaseUrl,
      manifest,
    });
    const runtimeManager = new RuntimeManager({
      binaryManager,
      startupTimeoutMs: 5_000,
      shutdownTimeoutMs: 1_000,
    });
    const client = new WebAgentClient(
      { mode: "local", cacheDir: tmpDir },
      { binaryManager, runtimeManager },
    );

    const [r1, r2] = await Promise.all([
      client.search({ query: "alpha", maxResults: 3 }),
      client.search({ query: "beta", maxResults: 2 }),
    ]);

    expect(downloadCount).toBe(1);
    expect(r1.results[0]?.title).toContain("alpha");
    expect(r2.results[0]?.title).toContain("beta");

    const pid = client.getStatus().pid!;
    expect(pid).toBeGreaterThan(0);
    expect(isPidAlive(pid)).toBe(true);

    await client.close();
    expect(isPidAlive(pid)).toBe(false);

    // Second client reuses verified cache without re-downloading.
    const binaryManager2 = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: releaseBaseUrl,
      manifest,
    });
    const cached = await binaryManager2.ensureBinary();
    expect(cached.source).toBe("cache");
    expect(downloadCount).toBe(1);
  });

  it("rejects tampered release payload before spawning", async () => {
    servedPayload = Buffer.from("tampered-binary");
    const binaryManager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: releaseBaseUrl,
      manifest,
    });
    const client = new WebAgentClient({ mode: "local" }, { binaryManager });
    await expect(client.ensureReady()).rejects.toThrow(ChecksumMismatchError);
    await client.close();
  });

  it("auto-restarts once when local child crashes mid-search", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "crash-on-search";
    const binaryManager = new BinaryManager({
      cacheDir: tmpDir,
      downloadBaseUrl: releaseBaseUrl,
      manifest,
    });
    const runtimeManager = new RuntimeManager({
      binaryManager,
      startupTimeoutMs: 5_000,
      shutdownTimeoutMs: 500,
    });
    const client = new WebAgentClient(
      { mode: "local", cacheDir: tmpDir },
      { binaryManager, runtimeManager },
    );

    // First start & crash happens twice (initial + 1 restart), then surfaces error cleanly.
    await expect(client.search({ query: "boom" })).rejects.toThrow();
    await client.close();
  });

  it("shares WebAgentError brand across compiled dist subpaths", async () => {
    const mainMod = await import("../../dist/index.js");
    const agentMod = await import("../../dist/adapters/agent.js");

    const err = new mainMod.TimeoutError("cross-bundle timeout");
    expect(mainMod.isWebAgentError(err)).toBe(true);

    const tool = agentMod.createWebSearchTool({
      search: async () => {
        throw err;
      },
    });
    const out = await tool.execute({ query: "brand-check" });
    expect(out.ok).toBe(false);
    expect(out.error?.code).toBe("TIMEOUT");
    expect(out.error?.retryable).toBe(true);
  });
});
