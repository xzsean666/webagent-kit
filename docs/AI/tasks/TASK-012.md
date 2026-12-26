# TASK-012

## Objective
在完全独立的临时消费工程中实测 **`pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`**（及必要时的 `allowBuilds` 配置），端到端验证构建产物、`webagent-kit` / `webagent-kit/adapters/agent` / `webagent-kit/adapters/mcp` 导入、CLI bin 执行，以及通过 `createWebSearchTool` 为 Agent 提供独立 `web_search`（不依赖模型内置搜索）。

## Scope
- 范围内：
  - 确认前置条件：在用户明确批准后将 MVP 代码推送至 `origin`（使用账号 `xzsean666`），取得真实 `<commit-hash>`。
  - 在仓库外的临时目录新建最小消费工程（验证完清理临时目录），执行：
    - `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`
    - 验证 `pnpm` v10+/v12 的 `allowBuilds` 准确配置格式并记录实测步骤。
  - 在消费工程中验证：
    - `node_modules/webagent-kit/dist/` 已通过 `prepare` 自动生成（无需在 Git 提交 `dist/`）。
    - ESM `import` 与 CJS `require` 均可加载主入口与 adapter 子路径。
    - `pnpm exec webagent-kit --help`、`status --json` 与 `mcp` 可执行。
    - 注册 `createWebSearchTool(web)` 到 mock/通用 Agent Tool Loop（并验证类型兼容 `ai-session` `ToolSpec` 形状）完成一次 `web_search`（至少验证 mock remote，且条件允许时可选手动跑 1 次真实 RustXNG `v1.5.0` 本地搜索冒烟）。
  - 将实测得到的 `allowBuilds` 精确配置细节与坑点回填至 `docs/CONSUMER_INTEGRATION.md`。
- 范围外：
  - 未经用户明确许可不修改任何其他已有业务仓库（如 `Ai-Agent-Backend`）。
  - 未经用户明确指令不执行 `git push`。

## Allowed Files
- 可修改：
  - `docs/CONSUMER_INTEGRATION.md`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-012.md`
- 可新建：
  - 无（临时消费工程仅放在系统临时目录，验证后删除；不污染本仓库）。

## Dependencies
- `TASK-011`（`DONE`）：全部单元与集成测试已通过。
- 前置手动/授权条件：
  - （路径 A — 正式验收）`webagent-kit` 当前 MVP commit 已推送至 `https://github.com/xzsean666/webagent-kit.git`（账号 `xzsean666`），通过 `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>` 验证。
  - （路径 B — push 前预演）若尚未推送，可先用本地 `git+file://` 在临时消费目录预演安装与构建，正式 `git+https://` 验收仍标记待完成，切勿擅自 push。

## Inputs and Outputs
- 输入：真实的 `git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`。
- 输出：消费工程安装/构建/调用/CLI/MCP 实测记录，以及修正后的 `docs/CONSUMER_INTEGRATION.md` `allowBuilds` 说明。
- 边界情况：
  - 验证当前环境 `pnpm`（v10+ / v12）对 `allowBuilds` 的真实键名要求（包名 vs `"webagent-kit@https://codeload.github.com/xzsean666/webagent-kit/tar.gz/<commit-hash>": true`）。
  - 验证消费工程**未**额外安装 `@modelcontextprotocol/sdk` 时，主入口与 `./adapters/agent` 依然极简安装并正常工作；安装后 `pnpm exec webagent-kit mcp` 正常启动。
  - 验证消费工程未启用 `allowBuilds` 时 `pnpm` 给出的真实提示信息，以便文档排障章节准确无误。
  - 若环境可访问 GitHub Releases，额外执行 1 次真实 `webagent-kit install` + `webagent-kit search "rust programming language" --max 3 --json` 验证上游 `v1.5.0` binary 的真实参数兼容性（`--bind`、`--port`、`--profile`、`RUSTXNG_IDLE_TIMEOUT`、`/readyz`、`GET /search?format=json`）。

## Acceptance Criteria
- [ ] 独立消费工程通过 `pnpm add git+...#<commit-hash>` 成功安装并在 `node_modules/webagent-kit/dist/` 生成完整构建产物。
- [ ] ESM、CJS、TypeScript 类型检查与 `pnpm exec webagent-kit --help` 全部通过。
- [ ] 消费工程通过 `createWebSearchTool` 成功完成 `web_search` 调用且未启用任何模型内置搜索。
- [ ] 实测的 `pnpm` `allowBuilds` 配置与排障细节已回填到 `docs/CONSUMER_INTEGRATION.md`。
- [ ] 临时测试目录已清理，本仓库工作区干净。

## Verification Commands
- 在临时消费目录执行（具体步骤按实测补充记录到 `SESSION_STATE.md`）：
  - `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`
  - `ls node_modules/webagent-kit/dist`
  - `pnpm exec webagent-kit --help && pnpm exec webagent-kit status --json`
  - 运行消费端 smoke script（调用 `WebAgentClient` 与 `createWebSearchTool`）
  - （可选，公网可用时）`pnpm exec webagent-kit install && pnpm exec webagent-kit search "TypeScript" --max 3 --json`

## Risks and Assumptions
- 如果 `webagent-kit` 尚未推送到 GitHub，`git+https://` 会失败；在获得用户批准前切勿擅自 push。
- 真实上游搜索引擎（外网访问）在 CI 或受限网络环境可能波动或限流，真机冒烟应作为人工核验项单独记录。

## Status
DONE（已完成路径 A 真实 `pnpm add git+https://github.com/xzsean666/webagent-kit.git#7f6d8ad39bd723763f938d6fd7f1817a04d7fab1` 消费工程 E2E、MCP 可选 peer 按需安装、CLI 与真实 `RustXNG v1.5.0` 本地搜索/MCP 冒烟验证。）
