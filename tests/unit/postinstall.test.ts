import { spawn } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const scriptPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../scripts/postinstall.mjs",
);

function runPostinstall(
  env: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
    delete cleanEnv.WEBAGENT_DOWNLOAD_ON_INSTALL;
    delete cleanEnv.WEBAGENT_SKIP_DOWNLOAD;
    delete cleanEnv.WEBAGENT_DOWNLOAD_BASE_URL;
    delete cleanEnv.WEBAGENT_BINARY_PATH;
    const child = spawn(process.execPath, [scriptPath], {
      env: { ...cleanEnv, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c.toString("utf8")));
    child.stderr.on("data", (c) => (stderr += c.toString("utf8")));
    child.once("exit", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

describe("scripts/postinstall.mjs", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "webagent-postinstall-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("exits 0 silently by default and when WEBAGENT_SKIP_DOWNLOAD=1", async () => {
    const defaultRes = await runPostinstall({});
    expect(defaultRes.code).toBe(0);
    expect(defaultRes.stdout).toBe("");
    expect(defaultRes.stderr).toBe("");

    const skipRes = await runPostinstall({
      WEBAGENT_DOWNLOAD_ON_INSTALL: "1",
      WEBAGENT_SKIP_DOWNLOAD: "1",
    });
    expect(skipRes.code).toBe(0);
    expect(skipRes.stdout).toBe("");
    expect(skipRes.stderr).toBe("");
  });

  it("exits 0 even when download fails during opt-in postinstall", async () => {
    const res = await runPostinstall({
      WEBAGENT_DOWNLOAD_ON_INSTALL: "1",
      WEBAGENT_CACHE_DIR: tmpDir,
      WEBAGENT_DOWNLOAD_BASE_URL: "http://127.0.0.1:1",
    });
    expect(res.code).toBe(0);
    expect(res.stderr).toContain("Optional postinstall binary download skipped");
  });

  it("succeeds silently to stderr when opt-in finds valid binaryPath override", async () => {
    const bin = path.join(tmpDir, "fake-bin");
    await writeFile(bin, "#!/bin/sh\necho ok\n");
    await chmod(bin, 0o755);
    const res = await runPostinstall({
      WEBAGENT_DOWNLOAD_ON_INSTALL: "1",
      WEBAGENT_BINARY_PATH: bin,
    });
    expect(res.code).toBe(0);
    expect(res.stdout).toBe("");
    expect(res.stderr).toContain("RustXNG binary ready");
  });
});
