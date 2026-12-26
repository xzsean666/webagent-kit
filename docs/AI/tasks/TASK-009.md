# TASK-009

## Objective
实现基于可选 peer 依赖 `@modelcontextprotocol/sdk` 的本地 MCP stdio Server（`webagent-kit/adapters/mcp`），暴露 MVP `web_search` 工具并严格保障 `stdout` 纯净性与优雅退出。

## Scope
- 范围内：
  - `src/adapters/mcp/server.ts`：
    - 懒加载 `@modelcontextprotocol/sdk`（未安装时抛出带明确安装指令的 `InvalidConfigError`，确保不影响主 SDK 极简依赖）。
    - `createMcpServer(client, options?)`：构建 MCP server 实例，注册 `web_search` 工具（复用 `TASK-008` 的参数 schema 与输出裁剪逻辑，不重复实现两套校验）；版本号使用构建期注入的 `__WEBAGENT_VERSION__`，严禁脆弱的相对路径读取 `package.json`。
    - 工具返回包含规范化 JSON 文本（必要时附带 `structuredContent`，核对所装 SDK 版本对 `outputSchema` 的约束）；出错时返回 `isError: true` 与脱敏错误对象。
    - `runMcpStdioServer(client, options?)`：连接 `StdioServerTransport`，监听 stdin EOF、`SIGINT`、`SIGTERM` 并确保执行 `await client.close()` 后干净退出（明确文档提示：该函数专用于独立 stdio 进程，库嵌入方应使用 `createMcpServer()` 自行管理 `close()`）。
    - 全程所有诊断日志仅写 `stderr`，严禁向 `stdout` 写入任何非 MCP 协议内容。
  - 单元测试：通过 MCP SDK client 或内存传输验证 `tools/list` 包含 `web_search`、`tools/call` 正常与报错路径。
- 范围外：
  - 不实现 Streamable HTTP / SSE MCP Server（仅 MVP stdio）。
  - 不暴露 `web_fetch`、`web_scrape`、`web_research`、`web_engine_status`（留待 `TASK-015`）。

## Allowed Files
- 可修改：
  - `src/adapters/mcp/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-009.md`
- 可新建：
  - `src/adapters/mcp/server.ts`
  - `tests/unit/mcp-server.test.ts`

## Dependencies
- `TASK-007`（`DONE`）：`WebAgentClient` 就绪。
- `TASK-008`（`DONE`）：`web_search` schema、裁剪与错误格式化逻辑可复用。

## Inputs and Outputs
- 输入：`WebAgentClient` 与 `McpServerOptions`（`name?`、`version?`、`toolOptions?`、`logger?`）。
- 输出：可连接任意 MCP transport 的 server 实例，以及 `runMcpStdioServer()` 启动函数。
- 边界情况：
  - 构造/启动 `createMcpServer` 时不主动拉起 RustXNG（保持懒启动，或在首次 `web_search` 调用时启动，避免 MCP Host 探测超时）。
  - 宿主在搜索执行途中关闭 stdin 或发送 `SIGTERM` 时，及时中止请求并关闭托管子进程。
  - 确认版本号通过 `tsup` `define` 注入（`__WEBAGENT_VERSION__`），兼容 ESM 与 CJS bundle 路径。
  - 若运行环境未安装 `@modelcontextprotocol/sdk`，抛出带 `pnpm add @modelcontextprotocol/sdk` 提示的 `InvalidConfigError`。

## Acceptance Criteria
- [ ] `tools/list` 准确返回 `web_search` 工具及合法 JSON Schema。
- [ ] `tools/call("web_search", ...)` 正常返回裁剪后结果并包含 `untrustedExternalData: true`；错误返回 `isError: true`。
- [ ] MCP stdio 模式下 `stdout` 不含任何日志、banner 或调试输出。
- [ ] stdin 关闭 / `SIGTERM` 时能够执行 `client.close()` 回收本地 RustXNG 进程。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- `@modelcontextprotocol/sdk` 在不同小版本中 `McpServer` 高层 API 与底层 `Server` API 签名略有差异；实现时须核对实际安装的 `node_modules/@modelcontextprotocol/sdk` 类型定义。
- 需确保 MCP 工具调用的 `zod` 版本与 `@modelcontextprotocol/sdk` 的 peer/internal 校验兼容（避免 `zod` v3/v4 混用冲突）。

## Status
DONE
