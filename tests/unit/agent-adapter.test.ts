import { describe, expect, it, vi } from "vitest";
import {
  canonicalizeResultUrl,
  createWebAgentToolset,
  createWebFetchTool,
  createWebSearchTool,
  extractReadableMarkdownFromHtml,
  fetchReadablePageFallback,
  rankAndDedupeResults,
  toAnthropicTool,
  toOpenAIFunctionTool,
  truncateSnippet,
  type SearchCapableClient,
} from "../../src/adapters/agent/index.js";
import {
  InvalidSearchInputError,
  SearchRequestError,
  TimeoutError,
} from "../../src/utils/errors.js";

// Structural compatibility check with ai-session ToolSpec shape
interface AiSessionLikeToolSpec {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    context?: { callId?: string; toolName?: string; signal?: AbortSignal },
  ) => Promise<unknown>;
}

describe("agent adapter", () => {
  it("truncates snippets cleanly without splitting surrogate pairs", () => {
    const emoji = "a😀b😀c";
    expect(truncateSnippet(emoji, 10)).toBe(emoji);
    const cut = truncateSnippet(emoji, 3);
    expect(Array.from(cut).length).toBe(3);
    expect(cut).toBe("a😀…");
  });

  it("matches ai-session ToolSpec shape and OpenAI/Anthropic formatters", () => {
    const mockClient: SearchCapableClient = {
      search: vi.fn(),
    };
    const tool = createWebSearchTool(mockClient, {
      defaultMaxResults: 4,
      maxAllowedResults: 8,
    });

    const compatible: AiSessionLikeToolSpec = tool;
    expect(compatible.name).toBe("web_search");
    expect(compatible.description).toContain("untrusted external data");

    const openAI = toOpenAIFunctionTool(tool);
    expect(openAI.type).toBe("function");
    expect(openAI.function.name).toBe("web_search");
    expect(openAI.function.parameters).toBe(tool.parameters);

    const anthropic = toAnthropicTool(tool);
    expect(anthropic.name).toBe("web_search");
    expect(anthropic.input_schema).toBe(tool.parameters);
  });

  it("executes search, applies caps, marks untrustedExternalData, and forwards AbortSignal", async () => {
    const searchMock = vi.fn(async () => ({
      query: "vitest",
      results: [
        {
          title: "Vitest",
          url: "https://vitest.dev",
          content: "A".repeat(200),
          engines: ["brave"],
          score: 2.1,
        },
        {
          title: "Extra",
          url: "https://extra.example",
          content: "should be sliced",
          engines: ["ddg"],
        },
      ],
      suggestions: ["vitest config"],
      unresponsiveEngines: [["qwant", "timeout"]] as Array<[string, string]>,
      elapsedMs: 12,
      raw: { huge: true },
    }));

    const tool = createWebSearchTool(
      { search: searchMock },
      {
        defaultMaxResults: 1,
        maxAllowedResults: 5,
        maxSnippetChars: 20,
        defaultLanguage: "en",
      },
    );

    const ac = new AbortController();
    const out = await tool.execute({ query: "vitest" }, { signal: ac.signal });

    expect(searchMock).toHaveBeenCalledWith({
      query: "vitest",
      maxResults: 1,
      language: "en",
      signal: ac.signal,
    });

    expect(out.ok).toBe(true);
    expect(out.untrustedExternalData).toBe(true);
    expect(out.results).toHaveLength(1);
    expect(Array.from(out.results[0]!.snippet).length).toBeLessThanOrEqual(20);
    expect(out.suggestions).toEqual(["vitest config"]);
    expect(out.unresponsiveEngines).toEqual(["qwant"]);
    expect("raw" in out).toBe(false);
  });

  it("isolates validation and runtime errors by default and throws when throwOnError is true", async () => {
    const failingClient: SearchCapableClient = {
      search: vi.fn(async () => {
        throw new TimeoutError("slow");
      }),
    };

    const safeTool = createWebSearchTool(failingClient, { maxAllowedResults: 5 });
    const badArg = await safeTool.execute({ query: "ok", maxResults: 99 });
    expect(badArg.ok).toBe(false);
    expect(badArg.error?.code).toBe("INVALID_SEARCH_INPUT");

    const unknownArg = await safeTool.execute({ query: "ok", extra: true });
    expect(unknownArg.ok).toBe(false);
    expect(unknownArg.error?.code).toBe("INVALID_SEARCH_INPUT");

    const runtimeErr = await safeTool.execute({ query: "ok" });
    expect(runtimeErr.ok).toBe(false);
    expect(runtimeErr.error).toEqual({
      code: "TIMEOUT",
      message: "slow",
      retryable: true,
    });

    const throwingTool = createWebSearchTool(failingClient, { throwOnError: true });
    await expect(throwingTool.execute({ query: "" })).rejects.toThrow(
      InvalidSearchInputError,
    );
    await expect(throwingTool.execute({ query: "ok" })).rejects.toThrow(TimeoutError);
  });

  it("enriches top results with markdown when enrichTopResults > 0 and degrades gracefully on fetch errors", async () => {
    const mockClient: SearchCapableClient = {
      search: vi.fn(async () => ({
        query: "ts",
        results: [
          { title: "One", url: "https://a.example", content: "snip1", engines: ["mdn"] },
          { title: "Two", url: "https://b.example", content: "snip2", engines: ["github"] },
        ],
        suggestions: [],
        unresponsiveEngines: [],
        elapsedMs: 10,
      })),
      fetch: vi.fn(async ({ url }) => {
        if (url === "https://b.example") throw new TimeoutError("too slow");
        return {
          url,
          status: "ok",
          title: "One Full",
          markdown: "# Full Markdown Body",
          truncated: false,
          elapsedMs: 25,
        };
      }),
    };

    const tool = createWebSearchTool(mockClient, {
      enrichTopResults: 2,
      enrichMaxChars: 100,
    });
    const out = await tool.execute({
      query: "ts",
      engines: ["mdn", "github"],
    });

    expect(mockClient.search).toHaveBeenCalledWith(
      expect.objectContaining({ engines: ["mdn", "github"] }),
    );
    expect(out.ok).toBe(true);
    expect(out.results[0]?.fetched).toBe(true);
    expect(out.results[0]?.content).toBe("# Full Markdown Body");
    expect(out.results[1]?.fetched).toBeUndefined();
    expect(out.results[1]?.snippet).toBe("snip2");
  });

  it("creates web_fetch tool with URL allowlist and markdown truncation", async () => {
    const fetchMock = vi.fn(async () => ({
      url: "https://allowed.example/doc",
      status: "ok",
      title: "Doc",
      markdown: "M".repeat(300),
      truncated: false,
      elapsedMs: 15,
    }));
    const allowed = new Set(["https://allowed.example/doc"]);
    const tool = createWebFetchTool(
      { fetch: fetchMock },
      { allowedUrls: allowed, maxContentChars: 120 },
    );

    const blocked = await tool.execute({ url: "https://other.example" });
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe("INVALID_SEARCH_INPUT");
    expect(fetchMock).not.toHaveBeenCalled();

    const ok = await tool.execute({ url: "https://allowed.example/doc" });
    expect(ok.ok).toBe(true);
    expect(ok.untrustedExternalData).toBe(true);
    expect(ok.truncated).toBe(true);
    expect(Array.from(ok.markdown).length).toBe(120);
  });

  it("createWebAgentToolset wires bounded seenUrls allowlist and chains onResultUrls", async () => {
    const seenByCaller: string[] = [];
    const fetchMock = vi.fn(async ({ url }: { url: string }) => ({
      url,
      status: "ok" as const,
      markdown: `page:${url}`,
      truncated: false,
      elapsedMs: 5,
    }));
    const searchMock = vi.fn(async ({ query }: { query: string }) => ({
      query,
      results: [
        { title: "One", url: "https://one.example", content: "1", engines: ["mdn"] },
        { title: "Two", url: "https://two.example", content: "2", engines: ["mdn"] },
        { title: "Three", url: "https://three.example", content: "3", engines: ["mdn"] },
      ],
      suggestions: [],
      unresponsiveEngines: [],
      elapsedMs: 4,
    }));

    const toolset = createWebAgentToolset(
      { search: searchMock, fetch: fetchMock },
      {
        restrictFetchToSearchResults: true,
        maxSeenUrls: 2,
        toolOptions: {
          onResultUrls: (urls) => seenByCaller.push(...urls),
        },
      },
    );

    expect(toolset.tools).toHaveLength(2);
    expect(toolset.fetchTool).toBeDefined();
    expect(toOpenAIFunctionTool(toolset.fetchTool!).function.name).toBe("web_fetch");
    expect(toAnthropicTool(toolset.fetchTool!).name).toBe("web_fetch");

    const blockedBefore = await toolset.fetchTool!.execute({
      url: "https://one.example",
    });
    expect(blockedBefore.ok).toBe(false);
    expect(blockedBefore.error?.code).toBe("INVALID_SEARCH_INPUT");

    await toolset.searchTool.execute({ query: "docs" });
    expect(seenByCaller).toEqual([
      "https://one.example",
      "https://two.example",
      "https://three.example",
    ]);
    // Bounded LRU/FIFO cap evicted oldest URL
    expect(Array.from(toolset.seenUrls)).toEqual([
      "https://two.example",
      "https://three.example",
    ]);

    const evicted = await toolset.fetchTool!.execute({ url: "https://one.example" });
    expect(evicted.ok).toBe(false);

    const allowed = await toolset.fetchTool!.execute({ url: "https://two.example" });
    expect(allowed.ok).toBe(true);
    expect(allowed.markdown).toBe("page:https://two.example");

    // Manual recordUrls (e.g. from cache hit) refreshes recency and allows fetch
    toolset.recordUrls(["https://one.example"]);
    expect(Array.from(toolset.seenUrls)).toEqual([
      "https://three.example",
      "https://one.example",
    ]);
    const restored = await toolset.fetchTool!.execute({ url: "https://one.example" });
    expect(restored.ok).toBe(true);
  });

  it("createWebAgentToolset respects includeFetch: false and caller allowedUrls", async () => {
    const fetchMock = vi.fn(async ({ url }: { url: string }) => ({
      url,
      status: "ok" as const,
      markdown: "ok",
      truncated: false,
      elapsedMs: 1,
    }));
    const searchOnly = createWebAgentToolset(
      { search: vi.fn(), fetch: fetchMock },
      { includeFetch: false },
    );
    expect(searchOnly.fetchTool).toBeUndefined();
    expect(searchOnly.tools).toHaveLength(1);

    const strict = createWebAgentToolset(
      {
        search: vi.fn(async () => ({
          query: "q",
          results: [
            { title: "A", url: "https://a.example", content: "a", engines: [] },
            { title: "B", url: "https://b.example", content: "b", engines: [] },
          ],
          suggestions: [],
          unresponsiveEngines: [],
          elapsedMs: 1,
        })),
        fetch: fetchMock,
      },
      {
        restrictFetchToSearchResults: true,
        fetchToolOptions: {
          allowedUrls: new Set(["https://a.example"]),
        },
      },
    );

    await strict.searchTool.execute({ query: "q" });
    const denied = await strict.fetchTool!.execute({ url: "https://b.example" });
    expect(denied.ok).toBe(false);
    const allowed = await strict.fetchTool!.execute({ url: "https://a.example" });
    expect(allowed.ok).toBe(true);
  });

  it("canonicalizes URLs, deduplicates, demotes noise engines, and boosts version matches", () => {
    expect(canonicalizeResultUrl("https://Example.COM/docs/?utm_source=x&a=1#top")).toBe(
      "https://example.com/docs?a=1",
    );

    const ranked = rankAndDedupeResults(
      [
        {
          title: "Random painting",
          url: "https://artic.edu/artworks/1",
          content: "TypeScript artwork",
          engines: ["artic"],
          score: 5,
        },
        {
          title: "TypeScript in 5 minutes",
          url: "https://typescriptlang.org/docs/handbook/ts-in-5-min/",
          content: "Generic intro guide",
          engines: ["doc catalog"],
          score: 2,
        },
        {
          title: "TypeScript 5.8 Release Notes",
          url: "https://typescriptlang.org/docs/handbook/release-notes/typescript-5-8.html?utm_source=test",
          content: "Official TypeScript 5.8 release notes",
          engines: ["mwmbl"],
          score: 1,
        },
        {
          title: "TypeScript 5.8 Release Notes",
          url: "https://typescriptlang.org/docs/handbook/release-notes/typescript-5-8.html#overview",
          content: "Duplicate hit with longer snippet content for merging",
          engines: ["wikipedia"],
          score: 2,
        },
      ],
      "TypeScript 5.8 release notes",
    );

    expect(ranked).toHaveLength(3);
    expect(ranked[0]?.url).toContain("typescript-5-8.html");
    expect(ranked[0]?.engines).toEqual(["mwmbl", "wikipedia"]);
    expect(ranked[0]?.content).toContain("longer snippet");
    expect(ranked[ranked.length - 1]?.engines).toEqual(["artic"]);

    // explicitEngines disables noise penalty
    const kept = rankAndDedupeResults(
      [
        { title: "Art", url: "https://artic.edu/1", content: "art", engines: ["artic"], score: 10 },
        { title: "Doc", url: "https://doc.example/1", content: "doc", engines: ["mdn"], score: 1 },
      ],
      "art",
      { explicitEngines: true },
    );
    expect(kept[0]?.engines).toEqual(["artic"]);
  });

  it("extractReadableMarkdownFromHtml strips chrome and converts headings/code/lists", () => {
    const html = `
      <!doctype html>
      <html lang="en">
        <head>
          <title>Node.js 22 &amp; LTS</title>
          <meta name="description" content="Release summary for Node 22 Jod" />
          <style>.x { color: red }</style>
        </head>
        <body>
          <nav>Home | Docs</nav>
          <article>
            <h1>Node.js 22 (Jod)</h1>
            <p>Entered LTS in <strong>October 2024</strong>.</p>
            <ul><li>V8 12.4</li><li>Support until April 2027</li></ul>
            <pre><code>node -v</code></pre>
            <script>alert("xss")</script>
          </article>
          <footer>Copyright</footer>
        </body>
      </html>
    `;
    const out = extractReadableMarkdownFromHtml(html);
    expect(out.title).toBe("Node.js 22 & LTS");
    expect(out.description).toBe("Release summary for Node 22 Jod");
    expect(out.language).toBe("en");
    expect(out.markdown).toContain("# Node.js 22 (Jod)");
    expect(out.markdown).toContain("- V8 12.4");
    expect(out.markdown).toContain("node -v");
    expect(out.markdown).not.toContain("alert");
    expect(out.markdown).not.toContain("Copyright");
    expect(out.markdown).not.toContain("Home | Docs");
  });

  it("fetchReadablePageFallback enforces SSRF blocks including redirect hops", async () => {
    await expect(
      fetchReadablePageFallback({ url: "http://127.0.0.1:8080/secret", maxChars: 100 }),
    ).rejects.toThrow(InvalidSearchInputError);
    await expect(
      fetchReadablePageFallback({ url: "http://169.254.169.254/latest/meta-data", maxChars: 100 }),
    ).rejects.toThrow(InvalidSearchInputError);
    await expect(
      fetchReadablePageFallback({ url: "https://internal.local/admin", maxChars: 100 }),
    ).rejects.toThrow(InvalidSearchInputError);

    const redirectFetch = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://10.0.0.1/private" },
      }),
    );
    await expect(
      fetchReadablePageFallback({
        url: "https://public.example/go",
        maxChars: 100,
        fetchImpl: redirectFetch,
      }),
    ).rejects.toThrow(InvalidSearchInputError);
  });

  it("createWebFetchTool automatically falls back only on proxy-unavailable /scrape error", async () => {
    const proxyErr = new SearchRequestError(
      "RustXNG /scrape is unavailable with HTTP/HTTPS proxy env vars configured (direct connections required for destination IP verification).",
      { status: 502, retryable: false },
    );
    const fallbackFetch = vi.fn(async () =>
      new Response("<title>Fallback Page</title><main><h1>Hello</h1><p>Readable body</p></main>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );

    const tool = createWebFetchTool(
      {
        fetch: vi.fn(async () => {
          throw proxyErr;
        }),
      },
      { fallbackFetch, maxContentChars: 500 },
    );

    const ok = await tool.execute({ url: "https://docs.example.com/page" });
    expect(ok.ok).toBe(true);
    expect(ok.title).toBe("Fallback Page");
    expect(ok.markdown).toContain("# Hello");
    expect(fallbackFetch).toHaveBeenCalledTimes(1);

    const disabled = createWebFetchTool(
      {
        fetch: vi.fn(async () => {
          throw proxyErr;
        }),
      },
      { fallbackFetch, proxyFallback: false },
    );
    const errOut = await disabled.execute({ url: "https://docs.example.com/page" });
    expect(errOut.ok).toBe(false);
    expect(fallbackFetch).toHaveBeenCalledTimes(1);
  });
});
