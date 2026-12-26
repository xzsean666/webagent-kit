import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  startMockRustXngServer,
  type MockRustXngServer,
} from "../fixtures/mock-rustxng-server.js";

const cliPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../dist/cli.js",
);

function execCli(
  args: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c.toString("utf8")));
    child.stderr.on("data", (c) => (stderr += c.toString("utf8")));
    child.once("exit", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

describe("CLI E2E", () => {
  let mock: MockRustXngServer;
  let tmpDir: string;

  beforeEach(async () => {
    mock = await startMockRustXngServer();
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "webagent-cli-e2e-"));
  });

  afterEach(async () => {
    await mock.close();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("executes status --json, search --json, and rejects bad args with exit 2", async () => {
    const status = await execCli(["status", "--json", "--remote", mock.baseUrl], {
      WEBAGENT_CACHE_DIR: tmpDir,
    });
    expect(status.code).toBe(0);
    const parsedStatus = JSON.parse(status.stdout);
    expect(parsedStatus.installed).toBe(false);
    expect(parsedStatus.remoteHealth.ok).toBe(true);

    const search = await execCli(
      ["search", "hello world", "--max", "2", "--remote", mock.baseUrl, "--json"],
      { WEBAGENT_CACHE_DIR: tmpDir },
    );
    expect(search.code).toBe(0);
    const parsedSearch = JSON.parse(search.stdout);
    expect(parsedSearch.results[0].title).toBe("Mock Result for hello world");

    const bad = await execCli(["search"]);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain("query");
  });

  it("handles install failures cleanly with exit code 1", async () => {
    const badServer = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end(Buffer.from("wrong-hash-bytes"));
    });
    await new Promise<void>((resolve) => badServer.listen(0, "127.0.0.1", resolve));
    const addr = badServer.address() as AddressInfo;
    try {
      const res = await execCli(["install", "--json"], {
        WEBAGENT_CACHE_DIR: tmpDir,
        WEBAGENT_DOWNLOAD_BASE_URL: `http://127.0.0.1:${addr.port}`,
      });
      expect(res.code).toBe(1);
      expect(res.stderr).toContain("SHA256 mismatch");
      expect(createHash("sha256").update("wrong-hash-bytes").digest("hex")).toBeTruthy();
    } finally {
      await new Promise<void>((resolve) => badServer.close(() => resolve()));
    }
  });
});
