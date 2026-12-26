import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../../src/adapters/mcp/index.js";
import { TimeoutError } from "../../src/utils/errors.js";

describe("MCP server adapter", () => {
  it("lists web_search and handles both successful and error tool calls", async () => {
    let shouldFail = false;
    const mockClient = {
      search: vi.fn(async () => {
        if (shouldFail) throw new TimeoutError("upstream timeout");
        return {
          query: "mcp",
          results: [
            {
              title: "MCP Spec",
              url: "https://modelcontextprotocol.io",
              content: "Model Context Protocol",
              engines: ["brave"],
              score: 1.0,
            },
          ],
          suggestions: [],
          unresponsiveEngines: [],
          elapsedMs: 9,
        };
      }),
    };

    const server = await createMcpServer(mockClient);
    const client = new Client({ name: "test-client", version: "0.0.1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const list = await client.listTools();
      expect(list.tools).toHaveLength(1);
      expect(list.tools[0]?.name).toBe("web_search");
      expect(list.tools[0]?.inputSchema.type).toBe("object");

      const okRes = await client.callTool({
        name: "web_search",
        arguments: { query: "mcp", maxResults: 3 },
      });
      expect(okRes.isError).toBe(false);
      const okPayload = JSON.parse(
        (okRes.content as Array<{ text: string }>)[0]!.text,
      );
      expect(okPayload.ok).toBe(true);
      expect(okPayload.untrustedExternalData).toBe(true);
      expect(okPayload.results[0].url).toBe("https://modelcontextprotocol.io");

      shouldFail = true;
      const errRes = await client.callTool({
        name: "web_search",
        arguments: { query: "mcp" },
      });
      expect(errRes.isError).toBe(true);
      const errPayload = JSON.parse(
        (errRes.content as Array<{ text: string }>)[0]!.text,
      );
      expect(errPayload.ok).toBe(false);
      expect(errPayload.error.code).toBe("TIMEOUT");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("exposes web_fetch and enforces restrictFetchToSearchResults when enabled", async () => {
    const mockClient = {
      search: vi.fn(async () => ({
        query: "docs",
        results: [
          {
            title: "Docs",
            url: "https://docs.example/page",
            content: "short",
            engines: ["mdn"],
          },
        ],
        suggestions: [],
        unresponsiveEngines: [],
        elapsedMs: 5,
      })),
      fetch: vi.fn(async ({ url }) => ({
        url,
        status: "ok",
        title: "Docs Full",
        markdown: "# Full Docs",
        truncated: false,
        elapsedMs: 12,
      })),
    };

    const server = await createMcpServer(mockClient, {
      restrictFetchToSearchResults: true,
    });
    const client = new Client({ name: "test-mcp-fetch", version: "0.0.1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const list = await client.listTools();
      expect(list.tools.map((t) => t.name)).toEqual(["web_search", "web_fetch"]);

      const denied = await client.callTool({
        name: "web_fetch",
        arguments: { url: "https://unseen.example" },
      });
      expect(denied.isError).toBe(true);

      await client.callTool({
        name: "web_search",
        arguments: { query: "docs" },
      });

      const ok = await client.callTool({
        name: "web_fetch",
        arguments: { url: "https://docs.example/page" },
      });
      expect(ok.isError).toBe(false);
      const payload = JSON.parse(
        (ok.content as Array<{ text: string }>)[0]!.text,
      );
      expect(payload.markdown).toBe("# Full Docs");
    } finally {
      await client.close();
      await server.close();
    }
  });
});
