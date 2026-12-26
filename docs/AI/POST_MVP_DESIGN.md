# Post-MVP Design: Extended Web Capabilities (`TASK-015`)

> Status: Planning / Design draft (non-blocking for MVP delivery). Re-verify against the latest upstream RustXNG OpenAPI spec before starting any `TASK-016`+ implementation.

## 1. Scope & Motivation

MVP (`TASK-001` ~ `TASK-014`) delivers deterministic `web_search` across SDK, Agent Tool, MCP stdio, and CLI. Downstream AI Agents frequently need follow-up capabilities:
1. **`web_fetch`** — fetch and extract clean Markdown/text from a specific URL (RustXNG `/scrape` / `/extract`).
2. **`web_scrape`** — targeted selector/structured page extraction.
3. **`web_research`** — multi-step deep research streaming results via SSE/NDJSON (RustXNG `/research`).
4. **`web_engine_status`** — inspect per-engine health, circuit-breaker status, and recent errors (RustXNG `/readyz` & `/stats/errors`).
5. **Optional search cache** — TTL + LRU in-memory or pluggable store cache for repeated identical queries.

## 2. Feasibility & Risk Assessment

| Capability | Upstream Endpoint | Value | Primary Risks | Priority |
|---|---|---|---|---|
| `web_engine_status` | `/readyz`, `/stats/errors` | High (observability & debugging) | Low risk; read-only | P1 |
| `web_fetch` | `/scrape` / `/extract` | High (RAG / reading search hits) | SSRF, oversized pages, prompt injection, robots.txt | P1 |
| Optional Search Cache | Client-side middleware | Medium (latency & rate limits) | Stale answers, unbounded memory, caching errors | P2 |
| `web_scrape` | `/scrape` | Medium | Fragile selectors, heavy dynamic pages | P3 |
| `web_research` | `/research` (SSE/NDJSON) | Medium | High latency/token cost, cancellation complexity | P3 |

## 3. Proposed Safety Boundaries

1. **Session URL Allowlist for `web_fetch`**:
   - Mirror upstream RustXNG MCP `read_page` hardening: optionally restrict `web_fetch(url)` to URLs returned by `web_search` in the same session (or explicitly opted-in domains) to prevent arbitrary SSRF driven by prompt injection.
2. **Strict SSRF & Protocol Guard**:
   - Allow `http:` / `https:` only; block private/link-local/metadata IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, `::1`, `fc00::/7`) unless explicitly allowed by host policy.
   - Respect `redirect: "manual"` and re-validate every redirect hop.
3. **Byte & Token Budget Controls**:
   - Enforce strict response byte cap (e.g. `2 MiB` raw HTML) and extracted text cap (`maxContentChars`, default `8_000` chars) with Unicode code-point-safe truncation.
   - Return `truncated: true` and `untrustedExternalData: true` on all fetched content.
4. **`robots.txt` & Clean Profile Behavior**:
   - Document clearly whether upstream RustXNG `/scrape` obeys `robots.txt` and rate limits.
   - Under `clean` profile (no external engines), `web_fetch` behavior must fail explicitly with a typed error unless local fetch is enabled.
5. **Error Caching Rule**:
   - Search cache must only cache `ok` responses (never `{ ok: false, error }`, `429`, `5xx`, or timeouts).

## 4. Proposed API Shapes (Draft)

```ts
// webagent-kit (post-MVP)
client.getEngineStatus(options?: { signal?: AbortSignal }): Promise<EngineStatusResponse>;
client.fetch(input: FetchOptions): Promise<FetchResponse>;
// client.research(input: ResearchOptions): AsyncIterable<ResearchEvent>;
```

## 5. Proposed Task Breakdown (`TASK-016`+)

- **`TASK-016`**: Re-audit latest RustXNG OpenAPI (`/stats/errors`, `/scrape`, `/extract`, `/research`) and lock post-MVP contract in `API_CONTRACT.md`.
- **`TASK-017`**: Implement `client.getEngineStatus()` + `web_engine_status` Agent Tool & MCP tool.
- **`TASK-018`**: Implement `client.fetch()` with SSRF/redirect guards, byte/char budgets, optional session URL allowlist, and `web_fetch` Agent Tool & MCP tool.
- **`TASK-019`**: Implement opt-in bounded TTL/LRU search cache adapter (`withSearchCache`).
- **`TASK-020`**: Evaluate and (if validated) implement streaming `web_research` with `AbortSignal` and step/budget limits.

## 6. Cross-References
- [API_CONTRACT.md](API_CONTRACT.md)
- [DECISIONS.md](DECISIONS.md) (`ADR-009`, `ADR-013`)
- [TASK-015.md](tasks/TASK-015.md)
