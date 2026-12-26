# Architecture Decision Records (ADRs)

## ADR-001: Wrap Upstream RustXNG as External Process (No Fork, No Committed Binaries)
- **Status**: Accepted
- **Context**: `RustXNG/RustXNG` (`v1.5.0`) is licensed under `AGPL-3.0-or-later` and ships prebuilt single-file binaries for Linux, macOS, and Windows.
- **Decision**: Do not fork RustXNG source and do not commit platform binaries into this repository. Download official binaries dynamically on user machines and communicate solely via loopback HTTP (`127.0.0.1`).
- **Consequences**: Clean license boundary (`webagent-kit` stays MIT), small Git repo fast for `pnpm add git+...#<hash>`, straightforward upstream version bumps. Requires network access on first local use (mitigated by `WEBAGENT_BINARY_PATH` and Remote Mode).

## ADR-002: Git+Hash Distribution Uses `prepare: "tsup"` and Lazy Binary Download
- **Status**: Accepted
- **Context**: Downstream repos install `webagent-kit` via `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`. `dist/` is not tracked in Git, and `pnpm` v10+/v12 restricts dependency build scripts by default. Meanwhile, `docs/webagent-kit.md` asks both to prepare the binary on install and auto-install on first initialization.
- **Decision**:
  1. `"prepare": "tsup"` builds `dist/` only (fast, offline-safe, never starts background services).
  2. `BinaryManager.ensureBinary()` performs lazy, SHA256-verified download on first use (and via `webagent-kit install`).
  3. Optional `postinstall` hook (`TASK-014`) is strictly **best-effort and non-fatal** (skips when `WEBAGENT_SKIP_DOWNLOAD=1` or network is blocked) so `pnpm add` never breaks in CI/offline environments.
- **Consequences**: Reliable `pnpm add git+...#<hash>` installs across dev/CI/Docker; consumers still need to approve build scripts in `pnpm-workspace.yaml` `allowBuilds` so `prepare` runs `tsup`.

## ADR-003: Pin RustXNG Release Tag & Exact Per-Target SHA256 Manifest
- **Status**: Accepted
- **Context**: Fetching `releases/latest` dynamically introduces unexpected breaking changes and weaker integrity if checksums are fetched from the same unpinned release at download time.
- **Decision**: Commit a pinned `src/binary/manifest.ts` referencing a verified tag (`v1.5.0`) and exact per-target SHA256 digests sourced from upstream `release-manifest.json`.
- **Consequences**: Reproducible behavior and strong supply-chain verification. Updating RustXNG is an explicit PR/task updating the manifest and running integration tests.

## ADR-004: Repo Tooling Uses `pnpm`; Node.js `>=20.0.0`
- **Status**: Accepted
- **Context**: Original vision doc listed `npm`, while the repository ecosystem and downstream repos standardize on `pnpm` (`>=10` / `12`) and Node.js `>=20` (with consumer apps on Node `>=22`).
- **Decision**: Use `pnpm` (`pnpm-lock.yaml`) for repository development, CI, and primary install examples, while keeping standard `package.json` metadata (`prepare`, `exports`, `bin`) compatible with `npm` consumers. Set `engines.node` to `>=20.0.0`.
- **Consequences**: Zero friction with sibling internal SDKs and native `fetch` / `AbortSignal.timeout` availability.

## ADR-005: Ephemeral Loopback Port by Default & Idle Timeout Orphan Protection
- **Status**: Accepted
- **Context**: Upstream RustXNG defaults to `127.0.0.1:29483`. Hardcoding `29483` causes port collisions when multiple Agent apps, MCP sessions, or tests run simultaneously on the same host.
- **Decision**: Local Mode allocates a free ephemeral loopback port (`127.0.0.1:0` probe) unless the caller specifies `port` / `WEBAGENT_PORT`. Pass `RUSTXNG_IDLE_TIMEOUT=300` by default so orphaned RustXNG processes self-exit if the Node parent crashes ungracefully.
- **Consequences**: Parallel multi-agent & test safety without manual port orchestration. Note a tiny TOCTOU window between port probe and RustXNG bind, mitigated by retry-on-bind-conflict (max 3 attempts).

## ADR-006: Framework-Agnostic `AgentToolDefinition` (Compatible With `ai-session`)
- **Status**: Accepted
- **Context**: Consumers include `ai-session`-based backends as well as standalone OpenAI/Anthropic/Gemini tool loops and MCP hosts.
- **Decision**: Export plain `AgentToolDefinition` objects (`{ name, description, parameters, execute }`) with zero imports from `ai-session` or any LLM SDK. Include tiny pure formatters (`toOpenAIFunctionTool`, `toAnthropicTool`).
- **Consequences**: Zero bloat, zero peer-dependency conflicts, seamless plug-in into `aiClient.tools.add(...)` and custom runners.

## ADR-007: Dual ESM/CJS Exports with Single CLI Bin
- **Status**: Accepted
- **Context**: Consumers may run native ESM (`"type": "module"`) or CommonJS.
- **Decision**: Configure `tsup` to emit ESM (`.js`), CJS (`.cjs`), and TypeScript declarations (`.d.ts`, `.d.cts`) for `.`, `./adapters/agent`, and `./adapters/mcp`, plus an executable ESM `dist/cli.js` (`#!/usr/bin/env node`) registered under `bin.webagent-kit`.
- **Consequences**: Broad compatibility across Node.js/TS stacks. Verify `bin` execution permissions and shebang in `TASK-002` and `TASK-012`.

## ADR-008: Strict Loopback Default, `redirect: "manual"`, and Untrusted Content Framing
- **Status**: Accepted
- **Context**: Upstream `/search` can return `302` with an external `Location` header, and web snippets are attacker-controlled text.
- **Decision**: Default Local Mode bind to `127.0.0.1` only; issue HTTP requests with `redirect: "manual"` and throw `SearchRedirectError` on unexpected `3xx`; mark Agent Tool / MCP outputs with `untrustedExternalData: true` and cap snippet lengths.
- **Consequences**: Reduces SSRF, accidental LAN exposure, and prompt-injection blast radius.

## ADR-009: MVP Scope Boundary (`web_search` Only)
- **Status**: Accepted
- **Context**: RustXNG also exposes `/scrape`, `/extract`, `/crawl`, and `/research`, which introduce extra safety/budget complexity.
- **Decision**: MVP delivers rock-solid `web_search` only across SDK, Agent Tool, MCP, and CLI. Defer `web_fetch`/`web_scrape`/`web_research`/`web_engine_status` and caching to post-MVP (`TASK-015`).
- **Consequences**: Faster delivery, minimal attack surface, cleaner contracts.

## ADR-010: Default RustXNG Profile Is `full` (Zero Keys Required)
- **Status**: Accepted (updated from `standard` per user preference)
- **Context**: Verified in RustXNG `v1.5.0`: `clean` disables all external search engines and returns `503` without a local Tantivy index; `full` includes all keyless `standard` engines and automatically skips optional BYOK API providers when no API key is configured.
- **Decision**: Default to `--profile full` so out-of-the-box usage stays completely free (zero keys required) while automatically unlocking any BYOK provider if the operator later supplies an environment key. Allow callers to override to `standard` or `clean` via `options.profile` / `WEBAGENT_PROFILE`.
- **Consequences**: Zero extra configuration or required keys; consistent free default with smooth opt-in upgrade path.

## ADR-011: Declare `@modelcontextprotocol/sdk` as Optional Peer Dependency
- **Status**: Accepted
- **Context**: `@modelcontextprotocol/sdk` (`1.32.x`) pulls in ~17 transitive packages (`express`, `hono`, `jose`, `ajv`, etc.). Downstream zero-dependency SDKs and agent apps that only want `WebAgentClient` / `web_search` Agent Tool should not inherit web-server/JWT transitive dependencies just to install `webagent-kit`.
- **Decision**: Keep `zod` (`^3.25.0`, compatible with `@modelcontextprotocol/sdk`'s peer range and `zod-to-json-schema`) as the sole regular runtime dependency. Declare `@modelcontextprotocol/sdk` in `peerDependencies` with `peerDependenciesMeta: { "@modelcontextprotocol/sdk": { optional: true } }` (and install it in `devDependencies` for local build/tests). Keep it `external` in `tsup` and lazily import it inside `webagent-kit/adapters/mcp`, throwing a clear install hint if absent.
- **Consequences**: Ultra-lean install for SDK/Agent-Tool consumers (including zero-dependency host SDKs). Users running `webagent-kit mcp` / `webagent-kit/adapters/mcp` simply install `@modelcontextprotocol/sdk` in their environment (documented in `docs/CONSUMER_INTEGRATION.md` and `README.md`).

## ADR-012: Complement (Not Duplicate) Upstream RustXNG `sdk/typescript`
- **Status**: Accepted
- **Context**: Upstream `RustXNG/RustXNG` already ships a lightweight `sdk/typescript` HTTP client for talking to an already-running server.
- **Decision**: Still build `webagent-kit` as an integrated SDK layer over RustXNG's stable HTTP API rather than stopping at upstream's thin HTTP client.
- **Consequences**: Upstream's client does not manage binary download/SHA256 verification/caching, Local Mode ephemeral runtime lifecycle & orphan protection, framework-agnostic `web_search` Agent Tool formatting/truncation/error isolation, `webagent-kit` CLI, or `pnpm add git+...#<hash>` packaging. Keeping our HTTP layer minimal avoids duplicating unrelated endpoints (`/crawl`, `/extract`, etc.) during MVP.

## ADR-013: Defer `web_fetch` / `web_engine_status` / Caching Behind Hardened Post-MVP Design
- **Status**: Proposed (Post-MVP, `TASK-015`)
- **Context**: Extending `webagent-kit` with URL fetching (`/scrape` / `/extract`), engine diagnostics (`/stats/errors`), caching, and streaming research (`/research`) introduces SSRF, prompt-injection, byte/token budget, and error-caching risks.
- **Decision**: Document interfaces and security guardrails in `docs/AI/POST_MVP_DESIGN.md` and keep implementation scoped to dedicated future tasks (`TASK-016`+). Require session URL allowlists or private-IP SSRF blocking, strict byte/char caps, and never caching failed tool outputs.
- **Consequences**: Keeps MVP minimal and auditable while providing a clear, security-first roadmap for follow-on features.
