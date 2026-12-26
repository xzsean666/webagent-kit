import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  startMockRustXngServer,
  type MockRustXngServer,
} from "../fixtures/mock-rustxng-server.js";

const cliPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../dist/cli.js",
);

describe("MCP stdio E2E (real child process)", () => {
  let mock: MockRustXngServer;

  beforeEach(async () => {
    mock = await startMockRustXngServer();
  });

  afterEach(async () => {
    await mock.close();
  });

  it("interoperates via official MCP StdioClientTransport", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliPath, "mcp", "--remote", mock.baseUrl],
      stderr: "pipe",
    });
    const client = new Client({ name: "e2e-mcp-client", version: "0.0.1" });

    try {
      await client.connect(transport);
      const list = await client.listTools();
      expect(list.tools.map((t) => t.name)).toEqual(["web_search", "web_fetch"]);

      const res = await client.callTool({
        name: "web_search",
        arguments: { query: "stdio-test", maxResults: 2 },
      });
      expect(res.isError).toBe(false);
      const payload = JSON.parse(
        (res.content as Array<{ text: string }>)[0]!.text,
      );
      expect(payload.ok).toBe(true);
      expect(payload.untrustedExternalData).toBe(true);
      expect(payload.results[0].title).toBe("Mock Result for stdio-test");

      const fetchRes = await client.callTool({
        name: "web_fetch",
        arguments: { url: "https://example.org/doc", maxChars: 500 },
      });
      expect(fetchRes.isError).toBe(false);
      const fetchPayload = JSON.parse(
        (fetchRes.content as Array<{ text: string }>)[0]!.text,
      );
      expect(fetchPayload.ok).toBe(true);
      expect(fetchPayload.untrustedExternalData).toBe(true);
      expect(fetchPayload.markdown).toContain("Full markdown content");

      const bad = await client.callTool({
        name: "web_search",
        arguments: { query: "" },
      });
      expect(bad.isError).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("keeps stdout strictly pure JSON-RPC during raw line-by-line handshake", async () => {
    const child = spawn(process.execPath, [cliPath, "mcp", "--remote", mock.baseUrl], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdoutLines: string[] = [];
    let buffer = "";
    const pendingWaiters: Array<(line: string) => void> = [];

    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      while (true) {
        const idx = buffer.indexOf("\n");
        if (idx === -1) break;
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        stdoutLines.push(line);
        const waiter = pendingWaiters.shift();
        if (waiter) waiter(line);
      }
    });

    const readNextJsonLine = (): Promise<Record<string, unknown>> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Timed out waiting for MCP JSON-RPC line")),
          5_000,
        );
        pendingWaiters.push((line) => {
          clearTimeout(timer);
          resolve(JSON.parse(line) as Record<string, unknown>);
        });
      });

    try {
      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "raw-client", version: "0.0.1" },
          },
        }) + "\n",
      );
      const initRes = await readNextJsonLine();
      expect(initRes.id).toBe(1);
      expect(initRes.result).toBeDefined();

      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n",
      );

      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n",
      );
      const listRes = await readNextJsonLine();
      expect(listRes.id).toBe(2);
      expect((listRes.result as { tools: Array<{ name: string }> }).tools[0]?.name).toBe(
        "web_search",
      );

      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "web_search", arguments: { query: "raw-rpc" } },
        }) + "\n",
      );
      const callRes = await readNextJsonLine();
      expect(callRes.id).toBe(3);
      expect((callRes.result as { isError: boolean }).isError).toBe(false);

      // Every single line emitted to stdout must be valid JSON-RPC.
      for (const line of stdoutLines) {
        const parsed = JSON.parse(line) as { jsonrpc?: string };
        expect(parsed.jsonrpc).toBe("2.0");
      }
    } finally {
      child.stdin.end();
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 2_000);
        child.once("exit", () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  });
});
