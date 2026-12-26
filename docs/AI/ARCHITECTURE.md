# Architecture

## 1. High-Level Architecture

`webagent-kit` wraps the official upstream **RustXNG** binary (`v1.5.0` pinned initially) as a managed loopback HTTP service (Local Mode) or connects to an existing RustXNG server (Remote Mode), exposing a unified TypeScript client, generic Agent Tool adapter, MCP stdio server, and CLI.

```mermaid
flowchart LR
    Consumer["Consumer Agent Repo\n(pnpm add git+...#hash)"] --> Client["WebAgentClient\n(src/client)"]
    Consumer --> AgentAdapter["Agent Tool Adapter\n(src/adapters/agent)"]
    MCPHost["MCP Host / IDE"] --> CLI["CLI: webagent-kit mcp\n(src/cli)"]
    CLI --> MCPAdapter["MCP Server (stdio)\n(src/adapters/mcp)"]
    AgentAdapter --> Client
    MCPAdapter --> Client
    CLI --> Client
    CLI --> BinMgr["BinaryManager\n(src/binary)"]

    Client --> SearchAPI["RustXNG HTTP Search API\n(src/api)"]
    Client --> RuntimeMgr["RuntimeManager\n(src/runtime)"]
    RuntimeMgr --> BinMgr
    RuntimeMgr -.spawn / healthz / readyz / stop.-> Proc["rustxng process\n(127.0.0.1:<port>)"]
    SearchAPI -- "GET /search?format=json" --> Proc
    SearchAPI -- "Remote Mode HTTP" --> Remote["External RustXNG"]
```

## 2. Repository Layout (Target)

```text
webagent-kit/
├── src/
│   ├── index.ts                 # Main entry: WebAgentClient, Search API types, errors, config helpers
│   ├── types/                   # Shared interfaces & Zod schemas
│   ├── utils/                   # Platform detection, cache paths, logger (stderr-safe), errors, env config
│   ├── binary/                  # Pinned manifest, SHA256 verifier, atomic downloader, BinaryManager
│   ├── runtime/                 # Port allocator, RuntimeManager (spawn, healthz/readyz, graceful stop)
│   ├── api/                     # RustXNG HTTP Search API client & response normalizer
│   ├── client/                  # WebAgentClient facade (Local/Remote orchestration, concurrency guard)
│   ├── adapters/
│   │   ├── agent/               # Framework-agnostic createWebSearchTool & schema format helpers
│   │   └── mcp/                 # Official MCP SDK stdio server exposing web_search
│   └── cli/                     # CLI entrypoint (#!/usr/bin/env node): install, status, search, mcp
├── scripts/                     # Optional non-blocking postinstall hook (TASK-014)
├── tests/
│   ├── unit/                    # Platform, manifest, validation, error, adapter tests
│   ├── integration/             # Local fake RustXNG HTTP/process tests & MCP stdio tests
│   └── fixtures/                # Mock search payloads and fake executable scripts
├── docs/
│   ├── webagent-kit.md          # Original project overview
│   ├── CONSUMER_INTEGRATION.md  # pnpm add git+...#<hash> integration guide
│   └── AI/                      # GOAL, ARCHITECTURE, API_CONTRACT, DECISIONS, TASK_INDEX, SESSION_STATE, tasks/
├── package.json
├── tsconfig.json
├── tsup.config.ts
├── vitest.config.ts
├── README.md
└── LICENSE
```

## 3. Package Exports & Git+Hash Distribution

```text
webagent-kit
├── "."                 -> dist/index.js (ESM), dist/index.cjs (CJS), dist/index.d.ts / .d.cts
├── "./adapters/agent"  -> dist/adapters/agent.js / .cjs / .d.ts / .d.cts
├── "./adapters/mcp"    -> dist/adapters/mcp.js / .cjs / .d.ts / .d.cts
├── "./package.json"    -> package.json
└── bin: "webagent-kit" -> dist/cli.js (ESM with #!/usr/bin/env node banner)
```

- `dist/` is gitignored and generated during `pnpm add git+...#<hash>` via `"prepare": "tsup"`.
- `prepare` performs compilation only (offline, deterministic, no background process, no binary download).
- `devDependencies` (`tsup`, `typescript`, `@modelcontextprotocol/sdk`, etc.) are available when package managers run `prepare` on Git dependencies and during local repo builds/tests. Runtime `dependencies` stay ultra-minimal (`zod` only), while `@modelcontextprotocol/sdk` is declared as an **optional `peerDependency`** (`peerDependenciesMeta.optional: true`) so consumers using only `WebAgentClient` / `web_search` Agent Tool avoid unnecessary transitive dependencies (`express`, `hono`, `jose`, `ajv`, etc.).
- `@modelcontextprotocol/sdk` subpaths are kept `external` in `tsup` and lazily loaded only when using `webagent-kit/adapters/mcp` or `webagent-kit mcp`.
- Build-time version string is injected via `tsup` `define` (`__WEBAGENT_VERSION__`) to avoid fragile relative-path `package.json` reads across output depths.
- Node.js requirement: `>=20.0.0` (native `fetch`, `node:crypto`, `node:fs/promises`, `node:net`, `node:child_process`; avoid Node `20.3+`-only `AbortSignal.any` via a small manual abort combiner).

## 4. Platform & Binary Mapping (Verified Against RustXNG `v1.5.0`)

GitHub Releases (`https://github.com/RustXNG/RustXNG/releases/download/<tag>/<asset>`) ship single-file `rustxng` server binaries (note: `rustxng-index` and `rustxng-wikidump` are not included in release assets).

| `process.platform` | `process.arch` | Libc | RustXNG Release Target | Executable Name |
|---|---|---|---|---|
| `linux` | `x64` | `glibc` | `x86_64-unknown-linux-gnu` | `rustxng-v1.5.0-x86_64-unknown-linux-gnu` |
| `linux` | `x64` | `musl` | `x86_64-unknown-linux-musl` | `rustxng-v1.5.0-x86_64-unknown-linux-musl` |
| `linux` | `arm64` | `glibc` | `aarch64-unknown-linux-gnu` | `rustxng-v1.5.0-aarch64-unknown-linux-gnu` |
| `darwin` | `arm64` | — | `aarch64-apple-darwin` | `rustxng-v1.5.0-aarch64-apple-darwin` |
| `darwin` | `x64` | — | `x86_64-apple-darwin` | `rustxng-v1.5.0-x86_64-apple-darwin` |
| `win32` | `x64` | — | `x86_64-pc-windows-msvc` | `rustxng-v1.5.0-x86_64-pc-windows-msvc.exe` |

Unsupported combos (e.g., `win32/arm64`, `linux/arm64` musl) throw `UnsupportedPlatformError` with a clear message recommending `mode: "remote"` or `binaryPath` override.

> **Linux glibc floor note** (verified from RustXNG `docs/SUPPORT.md` and `docs/RELEASING.md`): `x86_64-unknown-linux-gnu` targets Ubuntu 22.04-level glibc, while `aarch64-unknown-linux-gnu` is built on `ubuntu-24.04-arm` (higher glibc than Debian 12 / Ubuntu 22.04 ARM64). On older ARM64 glibc hosts, recommend `mode: "remote"` (Docker/remote binary) or a locally built `binaryPath`.

### Binary Cache Layout & Atomic Install
- Default cache directory:
  - Linux / POSIX: `$XDG_CACHE_HOME/webagent-kit/rustxng/<version>/<target>/` (fallback `~/.cache/webagent-kit/...`)
  - macOS: `~/Library/Caches/webagent-kit/rustxng/<version>/<target>/`
  - Windows: `%LOCALAPPDATA%/webagent-kit/rustxng/<version>/<target>/`
  - Override: `WEBAGENT_CACHE_DIR` or `options.cacheDir`
- Atomic download flow:
  1. Check `options.binaryPath` / `WEBAGENT_BINARY_PATH` first (bypass download; still validate file exists & executable).
  2. Check cached binary + `.verified` metadata matching pinned SHA256.
  3. Acquire an advisory lock file (prevent concurrent downloads across workers/tests from corrupting the cache).
  4. Stream HTTPS download to `<target>.tmp-<pid>-<rand>` while computing SHA256 incrementally.
  5. Verify digest matches pinned SHA256 from `src/binary/manifest.ts` (never trust an unpinned sidecar alone); on mismatch, delete temp file and throw `ChecksumMismatchError`.
  6. `chmod 0o755` on POSIX, rename atomically to final filename, write metadata JSON.

## 5. Runtime Lifecycle & Startup Sequence (Local Mode)

```mermaid
sequenceDiagram
    participant App as Caller / Agent
    participant Client as WebAgentClient
    participant RT as RuntimeManager
    participant BM as BinaryManager
    participant Proc as rustxng Process

    App->>Client: search({ query })
    Client->>Client: ensureReady() (deduped single-flight promise)
    Client->>RT: start()
    RT->>BM: ensureBinary()
    BM-->>RT: binaryPath (cached or freshly downloaded + SHA256 verified)
    RT->>RT: resolve host=127.0.0.1 & port (configured or free ephemeral port)
    RT->>Proc: spawn(binaryPath, ["--bind", "127.0.0.1", "--port", port, "--profile", profile])
    loop Poll until startupTimeoutMs
        RT->>Proc: GET /healthz
        RT->>Proc: GET /readyz
    end
    Proc-->>RT: 200 OK { ready: true, ... }
    RT-->>Client: baseUrl = http://127.0.0.1:<port>
    Client->>Proc: GET /search?format=json&q=...
    Proc-->>Client: SearchResponse JSON
    Client-->>App: Normalized SearchResponse
    App->>Client: close()
    Client->>RT: stop() (SIGTERM -> grace wait -> SIGKILL if needed)
```

### Key Safeguards
- **Single-flight `start()` / `stop()`**: Concurrent `search()` calls share one startup promise; `close()` waits cleanly if startup is in progress before terminating the child process.
- **Process isolation & orphan protection**:
  - Pass `RUSTXNG_IDLE_TIMEOUT` (default configurable, e.g., `300` seconds in Local Mode) so a crashed parent does not leave RustXNG lingering indefinitely.
  - Set child `stdio` to `["ignore", "ignore", "pipe"]` (draining `stderr` into a bounded 8 KiB ring buffer) so neither `stdout` nor `stderr` can deadlock on a full 64 KiB OS pipe.
  - Register `child.once("exit", ...)` to immediately clear active runtime state so the next `search()` / `ensureReady()` cleanly restarts after an idle timeout exit without incurring a wasted `ECONNREFUSED`.
  - Library layer registers **only** `process.on("exit")` (synchronous best-effort `child.kill()`, removed on `stop()` to avoid `EventEmitter` listener leaks). `SIGINT`/`SIGTERM` handlers belong strictly to the standalone CLI entrypoint (`src/cli/index.ts`) so library code never suppresses host application shutdown behavior.
  - Upstream RustXNG `v1.5.0` natively writes tracing logs to `stderr` (`src/main.rs`) and supports `--port 0`; probing `127.0.0.1:0` with up to 3 bind-conflict retries remains the default to avoid coupling to log-line parsing.
- **IPv6 & proxy safety**:
  - Format IPv6 loopback URLs with brackets (`http://[::1]:<port>`).
  - Note that Node.js `fetch` does not universally honor `HTTP_PROXY`/`HTTPS_PROXY` without explicit runtime flags (e.g. `NODE_USE_ENV_PROXY=1`); local loopback calls should never route through HTTP proxies (`NO_PROXY=127.0.0.1,localhost`).
- **Profile default**: Use `full` by default (includes all keyless `standard` providers with zero API keys required; optional BYOK API providers are automatically skipped at startup unless their env key is set). Document that `clean` requires local Tantivy indexes and causes `/readyz` to return `503` without one.
- **Remote Mode bypass**: In `mode: "remote"`, `BinaryManager` and `RuntimeManager` are never invoked; `close()` only marks the client closed.

## 6. Security & Isolation Boundaries
- **License isolation**: `RustXNG` is `AGPL-3.0-or-later`; `webagent-kit` does not fork, link, or redistribute it in Git — only runs the official binary as an external child process over loopback HTTP.
- **Network binding**: Local Mode refuses non-loopback `host` values unless explicitly opted in via config, defaulting strictly to `127.0.0.1`.
- **HTTP redirect safety**: Calls to RustXNG use `redirect: "manual"` because RustXNG `/search` may return `302` with an upstream `Location` header; SDK must not blindly follow external redirects (SSRF/open-redirect protection).
- **Supply-chain safety**: Pinned release tag + per-target SHA256 copied from upstream `release-manifest.json`; HTTPS only; zero `shell: true` in `child_process.spawn`.
- **Prompt-injection boundary**: Agent Tool and MCP outputs preserve snippet truncation caps and mark returned web content as untrusted external data.
- **Log hygiene & MCP purity**: Never print to `stdout` from library code or MCP server; all diagnostics go to `stderr` (or optional user-provided logger).
