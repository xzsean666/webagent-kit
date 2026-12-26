import { chmod, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BinaryManager } from "../../src/binary/manager.js";
import { RuntimeManager } from "../../src/runtime/manager.js";
import { InvalidConfigError, RuntimeStartError } from "../../src/utils/errors.js";

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/fake-rustxng.mjs",
);

describe("RuntimeManager", () => {
  const prevBehavior = process.env.FAKE_RUSTXNG_BEHAVIOR;
  const prevMarker = process.env.FAKE_RUSTXNG_MARKER;
  let tmpDir: string;
  let activeManagers: RuntimeManager[] = [];

  beforeEach(async () => {
    await chmod(fixturePath, 0o755);
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "webagent-rt-test-"));
    delete process.env.FAKE_RUSTXNG_BEHAVIOR;
    delete process.env.FAKE_RUSTXNG_MARKER;
    activeManagers = [];
  });

  afterEach(async () => {
    for (const mgr of activeManagers) {
      await mgr.stop();
    }
    if (prevBehavior === undefined) delete process.env.FAKE_RUSTXNG_BEHAVIOR;
    else process.env.FAKE_RUSTXNG_BEHAVIOR = prevBehavior;
    if (prevMarker === undefined) delete process.env.FAKE_RUSTXNG_MARKER;
    else process.env.FAKE_RUSTXNG_MARKER = prevMarker;
    await rm(tmpDir, { recursive: true, force: true });
  });

  function createManager(overrides: Partial<ConstructorParameters<typeof RuntimeManager>[0]> = {}) {
    const binaryManager = new BinaryManager({ binaryPath: fixturePath });
    const mgr = new RuntimeManager({
      binaryManager,
      startupTimeoutMs: 4_000,
      shutdownTimeoutMs: 500,
      ...overrides,
    });
    activeManagers.push(mgr);
    return mgr;
  }

  it("refuses non-loopback hosts", () => {
    const binaryManager = new BinaryManager({ binaryPath: fixturePath });
    expect(
      () => new RuntimeManager({ host: "0.0.0.0", binaryManager }),
    ).toThrow(InvalidConfigError);
  });

  it("starts once for concurrent start() calls and stops idempotently without SIGINT/SIGTERM hooks", async () => {
    const sigintBefore = process.listenerCount("SIGINT");
    const sigtermBefore = process.listenerCount("SIGTERM");
    const exitBefore = process.listenerCount("exit");

    const mgr = createManager();
    const [a, b, c] = await Promise.all([mgr.start(), mgr.start(), mgr.start()]);
    expect(a.pid).toBeDefined();
    expect(a.pid).toBe(b.pid);
    expect(b.pid).toBe(c.pid);
    expect(a.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    expect(process.listenerCount("SIGINT")).toBe(sigintBefore);
    expect(process.listenerCount("SIGTERM")).toBe(sigtermBefore);

    await mgr.stop();
    await mgr.stop();
    expect(mgr.isRunning()).toBe(false);
    expect(process.listenerCount("exit")).toBe(exitBefore);
  });

  it("drains >100 KiB stderr without deadlocking", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "spam-stderr";
    const mgr = createManager();
    const info = await mgr.start();
    expect(info.pid).toBeDefined();
    await mgr.stop();
  });

  it("throws RuntimeStartError with stderr tail on early exit", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "exit-early";
    const mgr = createManager({ port: 45678 });
    await expect(mgr.start()).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof RuntimeStartError &&
        (err.stderrTail ?? "").includes("simulated early crash")
      );
    });
    expect(mgr.isRunning()).toBe(false);
  });

  it("retries ephemeral port conflicts", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "bind-conflict-once";
    process.env.FAKE_RUSTXNG_MARKER = path.join(tmpDir, "conflict.marker");
    const mgr = createManager();
    const info = await mgr.start();
    expect(info.port).toBeGreaterThan(0);
    await mgr.stop();
  });

  it("cleans up child when /readyz stays 503", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "not-ready";
    const mgr = createManager({ startupTimeoutMs: 600 });
    await expect(mgr.start()).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof RuntimeStartError &&
        err.message.includes("no local index")
      );
    });
    expect(mgr.isRunning()).toBe(false);
  });

  it("force-kills child ignoring SIGTERM after shutdownTimeoutMs", async () => {
    process.env.FAKE_RUSTXNG_BEHAVIOR = "ignore-sigterm";
    const mgr = createManager({ shutdownTimeoutMs: 250 });
    await mgr.start();
    await mgr.stop();
    expect(mgr.isRunning()).toBe(false);
  });

  it("handles stop() called concurrently with start()", async () => {
    const mgr = createManager();
    const startP = mgr.start().catch(() => {});
    const stopP = mgr.stop();
    await Promise.all([startP, stopP]);
    expect(mgr.isRunning()).toBe(false);
  });
});
