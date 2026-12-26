# Project Goal

## Vision
Build **`webagent-kit`**, a lightweight, framework-agnostic Node.js / TypeScript Web Search SDK powered by upstream **RustXNG**, installable directly via `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`.

Any downstream AI Agent project can add this package and gain deterministic, self-hosted `web_search` capability (via SDK API, generic Agent Tool, or MCP stdio server) **without relying on the LLM provider's built-in web search** and without manually deploying search infrastructure.

## MVP Scope & Objectives
1. **Git+Hash Installability**: Clean TypeScript package built by `tsup` during `prepare` (ESM + CJS + `.d.ts` + CLI `bin`), consumable by `pnpm` and `npm` directly from Git commit hash without committing `dist/` or publishing to npm first.
2. **Binary Manager**: Detect OS/arch (including Linux glibc vs musl), download official `RustXNG` prebuilt binaries from GitHub Releases against a pinned version manifest, verify SHA256 strictly, write atomically into a shared user cache, and allow explicit `WEBAGENT_BINARY_PATH` overrides.
3. **Runtime Manager**: In Local Mode, spawn `rustxng` bound strictly to `127.0.0.1` on a free loopback port (or configured port), wait for `/healthz` and `/readyz`, capture diagnostics to bounded stderr/ring buffers, support `RUSTXNG_IDLE_TIMEOUT` orphan protection, and close gracefully and idempotently.
4. **Core Client & Search API**: Provide `WebAgentClient` supporting both `local` (default) and `remote` modes, Zod-validated search inputs, `format=json` RustXNG querying with `redirect: "manual"`, normalized TypeScript response types, `AbortSignal` propagation, and typed errors.
5. **Agent Tool Adapter**: Export `createWebSearchTool` (framework-agnostic `AgentToolDefinition` structurally compatible with `ai-session` `ToolSpec` plus lightweight OpenAI/Anthropic format helpers) with safe defaults, snippet truncation, and untrusted-content framing.
6. **MCP Server & CLI**: Provide an MCP stdio server exposing `web_search` (stdout strictly reserved for MCP JSON-RPC) and a minimal CLI (`install`, `status`, `search`, `mcp`, `--version`).
7. **Verification & Consumer Readiness**: Pass offline unit/integration tests using a fake local RustXNG server, validate a real `pnpm add git+...#<commit-hash>` install in an isolated consumer project, and produce verified `docs/AI/SKILL.md`.

## Non-Goals (Out of Scope for MVP)
- Forking `RustXNG` or maintaining a custom search engine.
- Committing RustXNG binaries or `dist/` build artifacts into Git.
- Bundling third-party paid search API keys or forcing paid SaaS search backends.
- Adding hard dependencies on `ai-session`, NestJS, LangChain, or any LLM provider SDK.
- Exposing RustXNG to `0.0.0.0` or public networks by default.
- Implementing `web_fetch`, `web_scrape`, `web_research`, `web_engine_status`, result caching, or `rustxng-index` local Tantivy crawl management (deferred to post-MVP; tracked in `TASK-015`).
- Publishing to the public npm registry (optional later; Git+hash pinning is the primary MVP distribution path).
