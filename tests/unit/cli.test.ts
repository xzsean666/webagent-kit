import { describe, expect, it } from "vitest";
import { CliUsageError, parseCliArgs } from "../../src/cli/args.js";
import { runCli } from "../../src/cli/commands.js";

describe("CLI args parser", () => {
  it("parses valid commands and options", () => {
    expect(parseCliArgs([])).toEqual({ kind: "help" });
    expect(parseCliArgs(["--version"])).toEqual({ kind: "version" });
    expect(parseCliArgs(["install", "--force", "--json"])).toEqual({
      kind: "install",
      force: true,
      json: true,
    });
    expect(parseCliArgs(["status", "--json", "--remote", "http://127.0.0.1:9000"])).toEqual({
      kind: "status",
      json: true,
      remote: "http://127.0.0.1:9000",
    });
    expect(
      parseCliArgs(["search", "rust", "lang", "--max", "5", "--lang", "en", "--json"]),
    ).toEqual({
      kind: "search",
      query: "rust lang",
      maxResults: 5,
      language: "en",
      json: true,
    });
    expect(parseCliArgs(["mcp", "--profile", "full"])).toEqual({
      kind: "mcp",
      profile: "full",
    });
    expect(
      parseCliArgs(["fetch", "https://example.com", "--max-chars", "4000", "--json"]),
    ).toEqual({
      kind: "fetch",
      url: "https://example.com",
      maxChars: 4000,
      json: true,
    });
  });

  it("throws CliUsageError for invalid commands or flags", () => {
    expect(() => parseCliArgs(["unknown"])).toThrow(CliUsageError);
    expect(() => parseCliArgs(["search"])).toThrow(CliUsageError);
    expect(() => parseCliArgs(["fetch"])).toThrow(CliUsageError);
    expect(() => parseCliArgs(["fetch", "https://a.com", "--max-chars", "abc"])).toThrow(
      CliUsageError,
    );
    expect(() => parseCliArgs(["search", "ok", "--max", "0"])).toThrow(CliUsageError);
    expect(() => parseCliArgs(["search", "ok", "--max", "abc"])).toThrow(CliUsageError);
    expect(() => parseCliArgs(["mcp", "--profile", "bad"])).toThrow(CliUsageError);
  });
});

describe("runCli", () => {
  it("handles --help, --version, status --json, and invalid args cleanly", async () => {
    let out = "";
    let err = "";
    const reset = () => {
      out = "";
      err = "";
    };

    expect(
      await runCli({ argv: ["--help"], stdout: (s) => (out += s), stderr: (s) => (err += s) }),
    ).toBe(0);
    expect(out).toContain("Usage: webagent-kit");

    reset();
    expect(
      await runCli({ argv: ["--version"], stdout: (s) => (out += s), stderr: (s) => (err += s) }),
    ).toBe(0);
    expect(out).toContain("webagent-kit");

    reset();
    expect(
      await runCli({
        argv: ["status", "--json"],
        stdout: (s) => (out += s),
        stderr: (s) => (err += s),
        env: { WEBAGENT_CACHE_DIR: "/tmp/webagent-nonexistent-cache" },
      }),
    ).toBe(0);
    const parsed = JSON.parse(out);
    expect(parsed.installed).toBe(false);
    expect(parsed.mode).toBe("local");

    reset();
    expect(
      await runCli({ argv: ["bogus"], stdout: (s) => (out += s), stderr: (s) => (err += s) }),
    ).toBe(2);
    expect(err).toContain("Unknown command");
  });
});
