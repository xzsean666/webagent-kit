# TASK-006

## Objective
实现无进程管理职责的 `SearchClient`（RustXNG HTTP 客户端），负责 Zod 输入校验、构造 `GET /search?format=json&...` 请求、禁止外部重定向、标准化响应结构、探活 `/healthz` 与 `/readyz`，以及将 HTTP/超时/取消映射为 typed `WebAgentError`。

## Scope
- 范围内：
  - `src/api/schemas.ts`：定义 `SearchOptions` Zod 校验 schema 与上游 JSON 响应宽松解析 schema（容忍上游未来新增字段）。
  - `src/api/search-client.ts`：
    - `search(baseUrl, input, options?)`：强制附带 `format=json`；安全拼接 URL 保留 `baseUrl` 子路径前缀（避免 `new URL("/search", baseUrl)` 丢失前缀）；映射 `query -> q`、`maxResults -> max_results`、`page -> pageno`、`language`、`locale`、`categories`、`engines`、`safesearch`、`timeRange -> time_range`、`includeDomains -> include_domains`、`excludeDomains -> exclude_domains`、`mode`、`explain`、`timeoutMs -> timeout_limit`（秒）。
    - 请求设置 `redirect: "manual"`，遇到 `3xx` 抛出 `SearchRedirectError`。
    - 响应体读取限制最大字节数（默认 `maxResponseBytes = 10 MiB`），超限及时取消流并抛出 `SearchRequestError`，防止异常远端服务导致 OOM。
    - 使用手写轻量信号组合 helper（附带监听器清理），避免依赖 Node `20.3+` 才引入的 `AbortSignal.any()`，保持真实兼容 `engines.node >= 20.0.0`。
    - 映射 `400`（不可重试）、`429`（解析 `Retry-After`，可重试）、`5xx`（可重试）为 `SearchRequestError`。
    - `health(baseUrl, options?)`：并发或顺序检查 `/healthz` 与 `/readyz`，返回 `HealthStatus`。
    - 支持自定义 `headers` 与注入 `fetch`（用于测试或代理）。
  - 单元测试：覆盖参数映射、缺省值、非法输入、`format=json` 强制校验、`302` 阻断、`400`/`429`/`500`、超时、取消、字段缺失容错与 `elapsedMs`。
- 范围外：
  - 不下载 Binary 或启停子进程（编排在 `TASK-007`）。
  - 不实现 `/scrape`、`/extract`、`/crawl`、`/research`。

## Allowed Files
- 可修改：
  - `src/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-006.md`
- 可新建：
  - `src/api/schemas.ts`
  - `src/api/search-client.ts`
  - `src/api/index.ts`
  - `tests/unit/search-client.test.ts`

## Dependencies
- `TASK-003`（`DONE`）：共享类型、错误类与配置工具已就绪。

## Inputs and Outputs
- 输入：`baseUrl`、`SearchOptions`、可选 `{ defaultTimeoutMs, headers, fetch }`。
- 输出：`SearchResponse`（含标准化 `results[]`、`suggestions[]`、`unresponsiveEngines[]`、`elapsedMs`、`raw`）与 `HealthStatus`。
- 边界情况：
  - 空白 `query`、`maxResults` 超出 `1..200`、`page` 超出 `1..1000`、`safesearch` 非 `0|1|2` 抛出 `InvalidSearchInputError`。
  - 响应中 `content`、`engines`、`suggestions`、`unresponsive_engines` 缺失时安全归一为空字符串 / 空数组。
  - 上游返回非 JSON body 或 HTML（例如代理误拦截）时抛出清晰的 `SearchRequestError`（非裸 `SyntaxError`）。
  - `Retry-After` 兼容整数秒与 HTTP-date 格式。

## Acceptance Criteria
- [ ] 所有搜索请求均显式包含 `format=json`、保留 `baseUrl` 子路径前缀、限制响应体字节上限，且使用 `redirect: "manual"`。
- [ ] 未使用 `AbortSignal.any()`（真实兼容 Node `20.0.0+`）。
- [ ] 完整覆盖 `API_CONTRACT.md` 第 3–4 节定义的请求参数与返回字段映射。
- [ ] `302`、`400`、`429`、`500`、非 JSON 响应、超时与主动取消均映射为正确错误类型与 `retryable` 标记。
- [ ] 单元测试通过注入 `fetch` 或本地 mock HTTP server 运行，零公网依赖。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- 上游 RustXNG `docs/openapi.yaml` 中 `SearchResult` 仅强制要求 `url` 与 `title`；解析时不可强要求 `content`、`score` 或 `engines` 必存。
- 若宿主环境变量设置了 `HTTP_PROXY`/`HTTPS_PROXY` 而未排除回环地址（`NO_PROXY=127.0.0.1,localhost`），代理层可能劫持 `127.0.0.1` 请求；文档须提示排查。

## Status
DONE
