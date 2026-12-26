import http from "node:http";
import type { AddressInfo } from "node:net";

export interface MockRustXngServer {
  baseUrl: string;
  port: number;
  requests: Array<{ url: string; method: string; headers: http.IncomingHttpHeaders }>;
  setHandler: (
    fn: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => void,
  ) => void;
  close: () => Promise<void>;
}

export async function startMockRustXngServer(): Promise<MockRustXngServer> {
  const requests: MockRustXngServer["requests"] = [];
  let customHandler:
    | ((req: http.IncomingMessage, res: http.ServerResponse, url: URL) => void)
    | undefined;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    requests.push({
      url: req.url ?? "/",
      method: req.method ?? "GET",
      headers: req.headers,
    });

    if (customHandler) {
      customHandler(req, res, url);
      return;
    }

    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("OK");
      return;
    }
    if (url.pathname === "/readyz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ ready: true, engines: 2, local_index: false, reasons: [] }),
      );
      return;
    }
    if (url.pathname === "/search") {
      if (url.searchParams.get("format") !== "json") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html>not json</html>");
        return;
      }
      const q = url.searchParams.get("q") ?? "";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          query: q,
          results: [
            {
              title: `Mock Result for ${q}`,
              url: "https://example.org/doc",
              content: `Mock content for ${q}`,
              engine: "mock",
              engines: ["mock"],
              score: 0.95,
            },
          ],
          number_of_results: 1,
          suggestions: [`${q} tutorial`],
          unresponsive_engines: [],
          search_mode: "external_only",
          fallback_used: false,
        }),
      );
      return;
    }
    if (url.pathname === "/scrape") {
      const targetUrl = url.searchParams.get("url") ?? "";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          url: targetUrl,
          status: "ok",
          title: "Mock Page Title",
          description: "Mock extracted markdown page",
          language: "en",
          markdown: `# Mock Page\n\nFull markdown content for ${targetUrl}`,
          digest: "sha256:mock",
          truncated: false,
          elapsed_ms: 42,
        }),
      );
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    requests,
    setHandler(fn) {
      customHandler = fn;
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
