import { describe, expect, it, vi } from "vitest";
import { WebAgentClient } from "../../src/client/web-agent-client.js";
import type { SearchClient } from "../../src/api/search-client.js";
import type { RuntimeManager } from "../../src/runtime/manager.js";
import {
  ClientClosedError,
  SearchRequestError,
} from "../../src/utils/errors.js";

function createFakeRuntime() {
  let running = false;
  const start = vi.fn(async () => {
    running = true;
    return {
      mode: "local" as const,
      baseUrl: "http://127.0.0.1:41234",
      host: "127.0.0.1",
      port: 41234,
      pid: 99999,
    };
  });
  const stop = vi.fn(async () => {
    running = false;
  });
  const isRunning = vi.fn(() => running);
  return {
    runtime: { start, stop, isRunning } as unknown as RuntimeManager,
    start,
    stop,
    isRunning,
    setRunning: (val: boolean) => {
      running = val;
    },
  };
}

describe("WebAgentClient", () => {
  it("does not download or start on construction; starts once for concurrent searches", async () => {
    const { runtime, start, stop } = createFakeRuntime();
    const search = vi.fn(async () => ({
      query: "q",
      results: [],
      suggestions: [],
      unresponsiveEngines: [],
      elapsedMs: 1,
    }));
    const searchClient = {
      search,
      health: vi.fn(async () => ({ ok: true, state: "ready", mode: "local" })),
    } as unknown as SearchClient;

    const client = new WebAgentClient({}, { runtimeManager: runtime, searchClient });
    expect(start).not.toHaveBeenCalled();
    expect(client.getStatus().state).toBe("idle");

    const idleHealth = await client.health();
    expect(idleHealth).toEqual({ ok: false, state: "idle", mode: "local" });
    expect(start).not.toHaveBeenCalled();

    await Promise.all([
      client.search({ query: "one" }),
      client.search({ query: "two" }),
    ]);
    expect(start).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(2);

    await client.close();
    await client.close();
    expect(stop).toHaveBeenCalledTimes(1);
    await expect(client.search({ query: "after-close" })).rejects.toThrow(
      ClientClosedError,
    );
    await expect(client.ensureReady()).rejects.toThrow(ClientClosedError);
  });

  it("restarts local runtime once if process died between ensureReady and search", async () => {
    const { runtime, start, setRunning } = createFakeRuntime();
    let calls = 0;
    const search = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        setRunning(false);
        throw new SearchRequestError("ECONNREFUSED", { retryable: true });
      }
      return {
        query: "recover",
        results: [],
        suggestions: [],
        unresponsiveEngines: [],
        elapsedMs: 1,
      };
    });
    const searchClient = { search } as unknown as SearchClient;

    const client = new WebAgentClient({}, { runtimeManager: runtime, searchClient });
    const res = await client.search({ query: "recover" });
    expect(res.query).toBe("recover");
    expect(start).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenCalledTimes(2);
    await client.close();
  });

  it("aborts in-flight searches immediately on close()", async () => {
    const { runtime } = createFakeRuntime();
    let aborted = false;
    const searchClient = {
      search: vi.fn(
        (_url: string, _input: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            opts?.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new SearchRequestError("aborted", { retryable: false }));
            });
          }),
      ),
    } as unknown as SearchClient;

    const client = new WebAgentClient({}, { runtimeManager: runtime, searchClient });
    const p = client.search({ query: "hang" });
    await new Promise((r) => setTimeout(r, 15));
    await client.close();
    await expect(p).rejects.toThrow(ClientClosedError);
    expect(aborted).toBe(true);
  });

  it("never invokes RuntimeManager or BinaryManager in remote mode", async () => {
    const search = vi.fn(async () => ({
      query: "remote",
      results: [],
      suggestions: [],
      unresponsiveEngines: [],
      elapsedMs: 2,
    }));
    const searchClient = {
      search,
      health: vi.fn(async () => ({
        ok: true,
        mode: "remote",
        state: "ready",
        baseUrl: "https://search.example.com",
      })),
    } as unknown as SearchClient;

    const client = new WebAgentClient(
      { mode: "remote", baseUrl: "https://search.example.com" },
      { searchClient },
    );

    const res = await client.search({ query: "remote" });
    expect(res.query).toBe("remote");
    expect(search).toHaveBeenCalledWith(
      "https://search.example.com",
      { query: "remote" },
      expect.any(Object),
    );
    await client.close();
    expect(client.getStatus().state).toBe("closed");
  });
});
