import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SearchRedirectError,
  SearchRequestError,
  WebAgentClient,
} from "../../src/index.js";
import {
  startMockRustXngServer,
  type MockRustXngServer,
} from "../fixtures/mock-rustxng-server.js";

describe("remote mode E2E", () => {
  let mock: MockRustXngServer;

  beforeEach(async () => {
    mock = await startMockRustXngServer();
  });

  afterEach(async () => {
    await mock.close();
  });

  it("queries remote RustXNG with format=json and returns health status", async () => {
    const client = new WebAgentClient({
      mode: "remote",
      baseUrl: mock.baseUrl,
      cacheDir: "/tmp/should-never-be-touched-remote-e2e",
      autoDownload: false,
    });

    try {
      const health = await client.health();
      expect(health.ok).toBe(true);
      expect(health.live).toBe(true);
      expect(health.ready).toBe(true);

      const res = await client.search({ query: "webagent", maxResults: 3 });
      expect(res.results[0]?.title).toBe("Mock Result for webagent");
      const searchReq = mock.requests.find((r) => r.url.startsWith("/search?"));
      expect(searchReq?.url).toContain("format=json");
    } finally {
      await client.close();
    }
  });

  it("handles 302 redirect blocking, 429 Retry-After, 500, and HTML body errors", async () => {
    const client = new WebAgentClient({ mode: "remote", baseUrl: mock.baseUrl });
    try {
      mock.setHandler((_req, res) => {
        res.writeHead(302, { Location: "https://external.example/leak" });
        res.end();
      });
      await expect(client.search({ query: "redir" })).rejects.toThrow(
        SearchRedirectError,
      );

      mock.setHandler((_req, res) => {
        res.writeHead(429, { "Retry-After": "4" });
        res.end("rate limited");
      });
      await expect(client.search({ query: "limit" })).rejects.toMatchObject({
        code: "SEARCH_REQUEST_FAILED",
        status: 429,
        retryable: true,
        retryAfterMs: 4000,
      });

      mock.setHandler((_req, res) => {
        res.writeHead(500);
        res.end("server error");
      });
      await expect(client.search({ query: "err" })).rejects.toMatchObject({
        status: 500,
        retryable: true,
      });

      mock.setHandler((_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html>proxy error</html>");
      });
      await expect(client.search({ query: "html" })).rejects.toThrow(
        SearchRequestError,
      );
    } finally {
      await client.close();
    }
  });
});
