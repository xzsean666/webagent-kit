import type { RustXngProfile } from "../types/index.js";

export type ParsedCliCommand =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "install"; force: boolean; json: boolean }
  | { kind: "status"; json: boolean; remote?: string }
  | {
      kind: "search";
      query: string;
      maxResults?: number;
      language?: string;
      remote?: string;
      profile?: RustXngProfile;
      json: boolean;
    }
  | {
      kind: "fetch";
      url: string;
      maxChars?: number;
      remote?: string;
      profile?: RustXngProfile;
      json: boolean;
    }
  | {
      kind: "mcp";
      profile?: RustXngProfile;
      remote?: string;
    };

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

export const CLI_USAGE_TEXT = `Usage: webagent-kit <command> [options]

Commands:
  install [--force] [--json]
      Download and SHA256-verify the pinned RustXNG binary into cache.

  status [--json] [--remote URL]
      Report platform target, cache path, binary status, and optional remote health.

  search <query> [--max N] [--lang CODE] [--remote URL] [--profile NAME] [--json]
      Execute a web search via RustXNG and exit cleanly.

  fetch <url> [--max-chars N] [--remote URL] [--profile NAME] [--json]
      Fetch a page (or PDF) via RustXNG /scrape and print clean Markdown.

  mcp [--profile NAME] [--remote URL]
      Start the MCP stdio server exposing web_search and web_fetch.

Options:
  -h, --help      Show this help message.
  -v, --version   Print version.
`;

const VALID_PROFILES = new Set<string>(["standard", "full", "clean"]);

function takeValue(argv: string[], index: number, flag: string): string {
  const val = argv[index + 1];
  if (val === undefined || val.startsWith("-")) {
    throw new CliUsageError(`Option "${flag}" requires a value.`);
  }
  return val;
}

function parseProfile(raw: string): RustXngProfile {
  if (!VALID_PROFILES.has(raw)) {
    throw new CliUsageError(
      `Invalid profile "${raw}". Expected "standard", "full", or "clean".`,
    );
  }
  return raw as RustXngProfile;
}

export function parseCliArgs(argv: string[]): ParsedCliCommand {
  if (argv.length === 0) {
    return { kind: "help" };
  }

  const first = argv[0]!;
  if (first === "--help" || first === "-h" || first === "help") {
    return { kind: "help" };
  }
  if (first === "--version" || first === "-v" || first === "version") {
    return { kind: "version" };
  }

  const rest = argv.slice(1);

  if (first === "install") {
    let force = false;
    let json = false;
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === "--force") force = true;
      else if (arg === "--json") json = true;
      else if (arg === "--help" || arg === "-h") return { kind: "help" };
      else throw new CliUsageError(`Unknown option for install: "${arg}".`);
    }
    return { kind: "install", force, json };
  }

  if (first === "status") {
    let json = false;
    let remote: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--remote") {
        remote = takeValue(rest, i, arg);
        i++;
      } else if (arg === "--help" || arg === "-h") return { kind: "help" };
      else throw new CliUsageError(`Unknown option for status: "${arg}".`);
    }
    return { kind: "status", json, ...(remote !== undefined ? { remote } : {}) };
  }

  if (first === "search") {
    const queryParts: string[] = [];
    let maxResults: number | undefined;
    let language: string | undefined;
    let remote: string | undefined;
    let profile: RustXngProfile | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === "--json") {
        json = true;
      } else if (arg === "--max") {
        const raw = takeValue(rest, i, arg);
        i++;
        if (!/^\d+$/.test(raw)) {
          throw new CliUsageError(`Invalid --max value "${raw}". Expected integer 1-200.`);
        }
        const n = Number(raw);
        if (n < 1 || n > 200) {
          throw new CliUsageError(`Invalid --max value "${raw}". Expected integer 1-200.`);
        }
        maxResults = n;
      } else if (arg === "--lang") {
        language = takeValue(rest, i, arg);
        i++;
      } else if (arg === "--remote") {
        remote = takeValue(rest, i, arg);
        i++;
      } else if (arg === "--profile") {
        profile = parseProfile(takeValue(rest, i, arg));
        i++;
      } else if (arg === "--help" || arg === "-h") {
        return { kind: "help" };
      } else if (arg.startsWith("-")) {
        throw new CliUsageError(`Unknown option for search: "${arg}".`);
      } else {
        queryParts.push(arg);
      }
    }

    const query = queryParts.join(" ").trim();
    if (!query) {
      throw new CliUsageError("search requires a non-empty <query> argument.");
    }

    return {
      kind: "search",
      query,
      ...(maxResults !== undefined ? { maxResults } : {}),
      ...(language !== undefined ? { language } : {}),
      ...(remote !== undefined ? { remote } : {}),
      ...(profile !== undefined ? { profile } : {}),
      json,
    };
  }

  if (first === "fetch") {
    let url: string | undefined;
    let maxChars: number | undefined;
    let remote: string | undefined;
    let profile: RustXngProfile | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === "--json") {
        json = true;
      } else if (arg === "--max-chars") {
        const raw = takeValue(rest, i, arg);
        i++;
        if (!/^\d+$/.test(raw)) {
          throw new CliUsageError(`Invalid --max-chars value "${raw}". Expected integer >= 0.`);
        }
        maxChars = Number(raw);
      } else if (arg === "--remote") {
        remote = takeValue(rest, i, arg);
        i++;
      } else if (arg === "--profile") {
        profile = parseProfile(takeValue(rest, i, arg));
        i++;
      } else if (arg === "--help" || arg === "-h") {
        return { kind: "help" };
      } else if (arg.startsWith("-")) {
        throw new CliUsageError(`Unknown option for fetch: "${arg}".`);
      } else if (!url) {
        url = arg;
      } else {
        throw new CliUsageError(`Unexpected extra argument for fetch: "${arg}".`);
      }
    }

    if (!url) {
      throw new CliUsageError("fetch requires a <url> argument.");
    }

    return {
      kind: "fetch",
      url,
      ...(maxChars !== undefined ? { maxChars } : {}),
      ...(remote !== undefined ? { remote } : {}),
      ...(profile !== undefined ? { profile } : {}),
      json,
    };
  }

  if (first === "mcp") {
    let profile: RustXngProfile | undefined;
    let remote: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === "--profile") {
        profile = parseProfile(takeValue(rest, i, arg));
        i++;
      } else if (arg === "--remote") {
        remote = takeValue(rest, i, arg);
        i++;
      } else if (arg === "--help" || arg === "-h") {
        return { kind: "help" };
      } else {
        throw new CliUsageError(`Unknown option for mcp: "${arg}".`);
      }
    }
    return {
      kind: "mcp",
      ...(profile !== undefined ? { profile } : {}),
      ...(remote !== undefined ? { remote } : {}),
    };
  }

  throw new CliUsageError(`Unknown command: "${first}".`);
}
