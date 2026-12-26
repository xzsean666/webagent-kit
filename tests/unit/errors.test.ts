import { describe, expect, it, vi } from "vitest";
import {
  BinaryDownloadError,
  ChecksumMismatchError,
  ClientClosedError,
  InvalidConfigError,
  InvalidSearchInputError,
  RuntimeExitedError,
  RuntimeStartError,
  SearchRedirectError,
  SearchRequestError,
  TimeoutError,
  UnsupportedPlatformError,
  WebAgentError,
  isWebAgentError,
} from "../../src/utils/errors.js";
import { createStderrLogger } from "../../src/utils/logger.js";
import { combineAbortSignals } from "../../src/utils/abort.js";

describe("errors", () => {
  it("constructs all 11 error subclasses with expected code, retryable, and brand", () => {
    const cause = new Error("root");
    const cases: Array<[WebAgentError, string, boolean]> = [
      [new InvalidConfigError("bad cfg"), "INVALID_CONFIG", false],
      [new InvalidSearchInputError("bad input"), "INVALID_SEARCH_INPUT", false],
      [new UnsupportedPlatformError("no bin"), "UNSUPPORTED_PLATFORM", false],
      [new BinaryDownloadError("net err", { cause }), "BINARY_DOWNLOAD_FAILED", true],
      [new ChecksumMismatchError("bad hash"), "CHECKSUM_MISMATCH", false],
      [new RuntimeStartError("fail", { stderrTail: "boom" }), "RUNTIME_START_FAILED", true],
      [new RuntimeExitedError("died", { exitCode: 1, signal: null }), "RUNTIME_EXITED", true],
      [new SearchRequestError("rate", { status: 429, retryAfterMs: 2000, retryable: true }), "SEARCH_REQUEST_FAILED", true],
      [new SearchRedirectError("redir", { status: 302, location: "https://evil.example" }), "SEARCH_REDIRECT_BLOCKED", false],
      [new ClientClosedError(), "CLIENT_CLOSED", false],
      [new TimeoutError("slow"), "TIMEOUT", true],
    ];

    for (const [err, code, retryable] of cases) {
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(WebAgentError);
      expect(isWebAgentError(err)).toBe(true);
      expect(err.code).toBe(code);
      expect(err.retryable).toBe(retryable);
    }

    expect(cases[3]![0].cause).toBe(cause);
    expect((cases[5]![0] as RuntimeStartError).stderrTail).toBe("boom");
    expect((cases[7]![0] as SearchRequestError).status).toBe(429);
    expect((cases[7]![0] as SearchRequestError).retryAfterMs).toBe(2000);
    expect((cases[8]![0] as SearchRedirectError).location).toBe("https://evil.example");
  });

  it("identifies branded foreign objects across module realms via Symbol.for", () => {
    const brand = Symbol.for("webagent-kit.WebAgentError");
    const foreign = { [brand]: true, code: "TIMEOUT", message: "foreign" };
    expect(isWebAgentError(foreign)).toBe(true);
    expect(isWebAgentError(new Error("plain"))).toBe(false);
    expect(isWebAgentError(null)).toBe(false);
    expect(isWebAgentError("str")).toBe(false);
  });
});

describe("logger", () => {
  it("writes exclusively to stderr and never stdout", () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const logger = createStderrLogger("[test]");
      logger.info?.("hello", { port: 1234 });
      logger.error?.("oops");
      expect(stdoutSpy).not.toHaveBeenCalled();
      expect(stderrSpy).toHaveBeenCalledTimes(2);
      expect(String(stderrSpy.mock.calls[0]?.[0])).toContain("[test] [info] hello");
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });
});

describe("combineAbortSignals", () => {
  it("propagates abort from any input signal and cleans up listeners", () => {
    const a = new AbortController();
    const b = new AbortController();
    const { signal, cleanup } = combineAbortSignals([a.signal, undefined, b.signal]);
    expect(signal.aborted).toBe(false);
    b.abort(new Error("cancelled"));
    expect(signal.aborted).toBe(true);
    cleanup();
  });

  it("returns already-aborted signal immediately", () => {
    const a = new AbortController();
    a.abort("early");
    const { signal, cleanup } = combineAbortSignals([a.signal]);
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe("early");
    cleanup();
  });
});
