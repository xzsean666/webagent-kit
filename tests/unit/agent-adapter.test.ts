import { describe, expect, it, vi } from "vitest";
import {
  createWebSearchTool,
  toAnthropicTool,
  toOpenAIFunctionTool,
  truncateSnippet,
  type SearchCapableClient,
} from "../../src/adapters/agent/index.js";
import { InvalidSearchInputError, TimeoutError } from "../../src/utils/errors.js";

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
});
