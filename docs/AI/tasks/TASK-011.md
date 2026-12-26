# TASK-011

## Objective
建立端到端离线集成测试套件，通过本地 Fake RustXNG HTTP/CLI 服务完整验证 Binary 下载、Runtime 启停、Search API、Agent Tool、MCP stdio 与 CLI 子进程联动链路，确保零公网依赖即可高质量回归。

## Scope
- 范围内：
  - `tests/integration/local-mode-e2e.test.ts`：
    - 通过代码级注入的测试 `manifest`（`TASK-004`、`API_CONTRACT.md` 第 10 节）驱动 `BinaryManager` + `WebAgentClient` 连接本地 HTTP 服务模拟 RustXNG Release 下载（含正确/错误 SHA256）-> 缓存命中 -> 启动假 `rustxng` 进程（监听真实动态回环端口，提供 `/healthz`、`/readyz`、`/search`）-> 执行搜索 -> 优雅关闭并验证子进程已退出（PID 不存活）。
    - 验证并发 `search()` 仅拉起 1 次进程、进程崩溃后自动重启 1 次自愈。
    - 验证跨子路径入口（`dist/index.js` vs `dist/adapters/agent.js`）错误识别 `isWebAgentError(err) === true`。
  - `tests/integration/remote-mode-e2e.test.ts`：
    - 模拟外部 RustXNG 服务（含 `format=json` 断言、`302` 阻断、`429 Retry-After`、`500`、HTML 错误响应），验证 Remote Mode 下绝不触发本地 Binary 下载。
  - `tests/integration/mcp-stdio-e2e.test.ts`：
    - 通过真实子进程执行 `node dist/cli.js mcp --remote <mock-url>`，使用官方 MCP Client `StdioClientTransport` 连接，断言 `tools/list`、`tools/call("web_search")` 成功与报错、以及 `stdout` 纯净无杂音；另补一条原始逐行 JSON-RPC 握手验证（`initialize` -> `notifications/initialized` -> `tools/list` -> `tools/call`），确保通用 stdio MCP 客户端均可直接互通。
  - `tests/integration/cli-e2e.test.ts`：
    - 验证 `webagent-kit install`、`status --json`、`search --json`（指向 mock remote）与非法参数 exit code `2`。
- 范围外：
  - 不在默认 `pnpm test` 中访问公网或下载真实 34MB RustXNG Binary（避免 CI 抖动）。

## Allowed Files
- 可修改：
  - `package.json`（仅在需要追加 `test:integration` 脚本时）
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-011.md`
- 可新建：
  - `tests/integration/local-mode-e2e.test.ts`
  - `tests/integration/remote-mode-e2e.test.ts`
  - `tests/integration/mcp-stdio-e2e.test.ts`
  - `tests/integration/cli-e2e.test.ts`
  - `tests/fixtures/mock-rustxng-server.ts`

## Dependencies
- `TASK-007`（`DONE`）
- `TASK-008`（`DONE`）
- `TASK-009`（`DONE`）
- `TASK-010`（`DONE`）

## Inputs and Outputs
- 输入：已构建的 `dist/` 产物与本地临时端口/临时缓存目录（`os.tmpdir()`，测试后清理）。
- 输出：全离线可重复运行的集成测试结果报告，覆盖全部 MVP 模块联动路径。
- 边界情况：
  - 测试必须在 `afterEach`/`afterAll` 强制清理子进程与临时目录，防止端口/目录残留。
  - 模拟 `rustxng` 可执行文件须在 POSIX 上设置 `chmod 0o755`（Windows 测试需适当跳过或使用 Node wrapper）。
  - 通过 `BinaryManager` 代码级可选 `manifest` 参数完成假下载闭环测试，**严禁**修改 `src/binary/manifest.ts` 的真实 `v1.5.0` SHA256 或增加任何 env/CLI 跳过校验后门。

## Acceptance Criteria
- [ ] Local Mode、Remote Mode、Agent Tool、MCP stdio（真实子进程）、CLI 四条主链路均已通过集成测试。
- [ ] 验证 Local Mode `close()` 后目标 PID 已退出，无孤儿进程残留。
- [ ] 验证 MCP stdio `stdout` 仅含合法 JSON-RPC 消息（同时通过官方 SDK client 与逐行 JSON-RPC 握手验证）。
- [ ] 验证跨子路径入口 `isWebAgentError()` 判定一致。
- [ ] 全程离线执行稳定，无临时目录或后台进程泄漏。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`，所有单测与集成测试通过）

## Risks and Assumptions
- `tests/integration/local-mode-e2e.test.ts` 验证“真下载 + 假 RustXNG 二进制校验”时，需确保生产代码中 `manifest` 仍严格锁定真实 `v1.5.0` 哈希（仅通过可测试参数或 `binaryPath` + 独立下载器单测解耦，不得留生产后门跳过校验！）。

## Status
DONE
