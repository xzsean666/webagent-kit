import { describe, expect, it, vi } from "vitest";
import {
  SearchClient,
  joinEndpointUrl,
  parseRetryAfterMs,
} from "../../src/api/search-client.js";
import {
  InvalidSearchInputError,
  SearchRedirectError,
  SearchRequestError,
  TimeoutError,
} from "../../src/utils/errors.js";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("SearchClient helpers", () => {
  it("joins base URL subpaths without dropping prefixes", () => {
    expect(joinEndpointUrl("https://proxy.example.com/rustxng", "/search")).toBe(
      "https://proxy.example.com/rustxng/search",
    );
    expect(joinEndpointUrl("https://proxy.example.com/rustxng/", "search")).toBe(
      "https://proxy.example.com/rustxng/search",
    );
  });

  it("parses Retry-After integer seconds and HTTP dates", () => {
    expect(parseRetryAfterMs("5")).toBe(5000);
    const future = new Date(Date.now() + 10_000).toUTCString();
    const parsed = parseRetryAfterMs(future)!;
    expect(parsed).toBeGreaterThan(5000);
    expect(parsed).toBeLessThanOrEqual(11_000);
    expect(parseRetryAfterMs(null)).toBeUndefined();
  });
});

describe("SearchClient.search", () => {
  it("forces format=json, maps all params, preserves subpath, and uses redirect: manual", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      return jsonResponse({
        query: "rustxng",
        results: [
          {
            title: "RustXNG",
            url: "https://example.com/rustxng",
            engine: "brave",
            score: 1.5,
            source_family: "external",
          },
        ],
        number_of_results: 42,
        suggestions: ["rust search"],
        unresponsive_engines: [["ddg", "timeout"]],
        search_mode: "hybrid",
        fallback_used: false,
      });
    }) as unknown as typeof globalThis.fetch;

    const client = new SearchClient({
      fetch: mockFetch,
      headers: { Authorization: "Bearer tok" },
    });

    const res = await client.search("https://proxy.example.com/api", {
      query: "  rustxng  ",
      maxResults: 5,
      page: 2,
      language: "en",
      locale: "en-US",
      categories: ["general", "it"],
      engines: ["brave", "wikipedia"],
      safesearch: 1,
      timeRange: "month",
      includeDomains: ["example.com"],
      excludeDomains: ["spam.example"],
      mode: "external_only",
      explain: true,
      timeoutMs: 8500,
    });

    expect(capturedInit?.redirect).toBe("manual");
    expect((capturedInit?.headers as Record<string, string>)?.Authorization).toBe("Bearer tok");

    const parsed = new URL(capturedUrl);
    expect(parsed.origin + parsed.pathname).toBe("https://proxy.example.com/api/search");
    expect(parsed.searchParams.get("format")).toBe("json");
    expect(parsed.searchParams.get("q")).toBe("rustxng");
    expect(parsed.searchParams.get("max_results")).toBe("5");
    expect(parsed.searchParams.get("pageno")).toBe("2");
    expect(parsed.searchParams.get("language")).toBe("en");
    expect(parsed.searchParams.get("locale")).toBe("en-US");
    expect(parsed.searchParams.get("categories")).toBe("general,it");
    expect(parsed.searchParams.get("engines")).toBe("brave,wikipedia");
    expect(parsed.searchParams.get("safesearch")).toBe("1");
    expect(parsed.searchParams.get("time_range")).toBe("month");
    expect(parsed.searchParams.get("include_domains")).toBe("example.com");
    expect(parsed.searchParams.get("exclude_domains")).toBe("spam.example");
    expect(parsed.searchParams.get("mode")).toBe("external_only");
    expect(parsed.searchParams.get("explain")).toBe("1");
    expect(parsed.searchParams.get("timeout_limit")).toBe("9");

    expect(res.query).toBe("rustxng");
    expect(res.results).toHaveLength(1);
    expect(res.results[0]).toEqual({
      title: "RustXNG",
      url: "https://example.com/rustxng",
      content: "",
      engine: "brave",
      engines: ["brave"],
      score: 1.5,
      sourceFamily: "external",
    });
    expect(res.numberOfResults).toBe(42);
    expect(res.suggestions).toEqual(["rust search"]);
    expect(res.unresponsiveEngines).toEqual([["ddg", "timeout"]]);
    expect(res.searchMode).toBe("hybrid");
    expect(res.fallbackUsed).toBe(false);
    expect(res.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(res.raw).toBeDefined();
  });

  it("rejects invalid search inputs with InvalidSearchInputError", async () => {
    const client = new SearchClient({ fetch: vi.fn() as unknown as typeof fetch });
    await expect(client.search("http://127.0.0.1:9999", { query: "   " })).rejects.toThrow(
      InvalidSearchInputError,
    );
    await expect(
      client.search("http://127.0.0.1:9999", { query: "ok", maxResults: 201 }),
    ).rejects.toThrow(InvalidSearchInputError);
    await expect(
      client.search("http://127.0.0.1:9999", { query: "ok", page: 0 }),
    ).rejects.toThrow(InvalidSearchInputError);
  });

  it("blocks 3xx redirects with SearchRedirectError", async () => {
    const client = new SearchClient({
      fetch: vi.fn(async () =>
        new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
      ) as unknown as typeof fetch,
    });
    await expect(client.search("http://127.0.0.1:9999", { query: "hi" })).rejects.toThrow(
      SearchRedirectError,
    );
  });

  it("maps 400, 429, 500, and non-JSON HTML responses properly", async () => {
    const make = (res: Response) =>
      new SearchClient({ fetch: vi.fn(async () => res) as unknown as typeof fetch });

    await expect(
      make(new Response("bad request", { status: 400 })).search("http://127.0.0.1:9", {
        query: "x",
      }),
    ).rejects.toMatchObject({ name: "SearchRequestError", status: 400, retryable: false });

    await expect(
      make(new Response("slow down", { status: 429, headers: { "retry-after": "3" } })).search(
        "http://127.0.0.1:9",
        { query: "x" },
      ),
    ).rejects.toMatchObject({
      name: "SearchRequestError",
      status: 429,
      retryable: true,
      retryAfterMs: 3000,
    });

    await expect(
      make(new Response("boom", { status: 502 })).search("http://127.0.0.1:9", { query: "x" }),
    ).rejects.toMatchObject({ name: "SearchRequestError", status: 502, retryable: true });

    await expect(
      make(new Response("<html>error</html>", { status: 200, headers: { "content-type": "text/html" } })).search(
        "http://127.0.0.1:9",
        { query: "x" },
      ),
    ).rejects.toThrow(SearchRequestError);
  });

  it("enforces maxResponseBytes limit", async () => {
    const bigPayload = JSON.stringify({ query: "x", results: [], pad: "a".repeat(5000) });
    const client = new SearchClient({
      maxResponseBytes: 1024,
      fetch: vi.fn(async () =>
        new Response(bigPayload, { status: 200, headers: { "content-type": "application/json" } }),
      ) as unknown as typeof fetch,
    });

    await expect(client.search("http://127.0.0.1:9", { query: "x" })).rejects.toThrow(
      SearchRequestError,
    );
  });

  it("maps timeouts to TimeoutError", async () => {
    const client = new SearchClient({
      defaultTimeoutMs: 30,
      fetch: vi.fn(
        async (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      ) as unknown as typeof fetch,
    });

    await expect(client.search("http://127.0.0.1:9", { query: "x" })).rejects.toThrow(
      TimeoutError,
    );
  });

  it("probes /healthz and /readyz via health()", async () => {
    const client = new SearchClient({
      fetch: vi.fn(async (url: string | URL | Request) => {
        if (String(url).endsWith("/healthz")) return new Response("OK", { status: 200 });
        return jsonResponse({ ready: true, engines: 4, local_index: false, reasons: [] });
      }) as unknown as typeof fetch,
    });

    const status = await client.health("http://127.0.0.1:9000", {
      mode: "local",
      state: "ready",
    });
    expect(status).toEqual({
      ok: true,
      mode: "local",
      state: "ready",
      baseUrl: "http://127.0.0.1:9000",
      live: true,
      ready: true,
      engines: 4,
      localIndex: false,
      reasons: [],
    });
  });
});

describe("SearchClient.fetch", () => {
  it("requests /scrape with formats and max_chars and normalizes markdown payload", async () => {
    let capturedUrl = "";
    const client = new SearchClient({
      fetch: vi.fn(async (url: string | URL | Request) => {
        capturedUrl = String(url);
        return jsonResponse({
          url: "https://example.com/guide",
          status: "ok",
          title: "Guide",
          description: "A guide",
          language: "en",
          markdown: "# Guide\n\nHello world",
          digest: "sha256:abc",
          truncated: true,
          elapsed_ms: 120,
        });
      }) as unknown as typeof fetch,
    });

    const res = await client.fetch("https://proxy.example.com/api", {
      url: "https://example.com/guide",
      formats: ["markdown", "links"],
      maxChars: 4000,
    });

    const parsed = new URL(capturedUrl);
    expect(parsed.origin + parsed.pathname).toBe("https://proxy.example.com/api/scrape");
    expect(parsed.searchParams.get("url")).toBe("https://example.com/guide");
    expect(parsed.searchParams.get("formats")).toBe("markdown,links");
    expect(parsed.searchParams.get("max_chars")).toBe("4000");

    expect(res.title).toBe("Guide");
    expect(res.markdown).toBe("# Guide\n\nHello world");
    expect(res.truncated).toBe(true);
    expect(res.elapsedMs).toBe(120);
  });

  it("rejects non-http(s) and credentialed URLs", async () => {
    const client = new SearchClient({ fetch: vi.fn() as unknown as typeof fetch });
    await expect(
      client.fetch("http://127.0.0.1:9", { url: "file:///etc/passwd" }),
    ).rejects.toThrow(InvalidSearchInputError);
    await expect(
      client.fetch("http://127.0.0.1:9", { url: "https://user:pass@example.com" }),
    ).rejects.toThrow(InvalidSearchInputError);
  });

  it("surfaces actionable proxy and timeout errors from /scrape", async () => {
    const proxyClient = new SearchClient({
      fetch: vi.fn(async () =>
        jsonResponse(
          {
            error: "page reads are unavailable with configured proxies: destination validation requires direct connections",
            error_kind: "fetch",
          },
          502,
        ),
      ) as unknown as typeof fetch,
    });
    await expect(
      proxyClient.fetch("http://127.0.0.1:9", { url: "https://example.com" }),
    ).rejects.toMatchObject({
      code: "SEARCH_REQUEST_FAILED",
      status: 502,
      retryable: false,
    });

    const timeoutClient = new SearchClient({
      fetch: vi.fn(async () =>
        jsonResponse({ error: "the page took too long to load", error_kind: "timeout" }, 502),
      ) as unknown as typeof fetch,
    });
    await expect(
      timeoutClient.fetch("http://127.0.0.1:9", { url: "https://example.com" }),
    ).rejects.toThrow(TimeoutError);
  });
});
