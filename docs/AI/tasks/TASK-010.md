# TASK-010

## Objective
实现轻量的 `webagent-kit` CLI（`dist/cli.js`），提供 `install`、`status`、`search`、`mcp`、`--version` 与 `--help` 命令，遵循明确的退出码与 stdio 隔离规范。

## Scope
- 范围内：
  - `src/cli/args.ts`：零重型依赖的参数解析器（支持子命令与 `--force`、`--json`、`--max`、`--lang`、`--profile`、`--remote`、`--version`、`--help`）。
  - `src/cli/commands.ts`：
    - `install [--force] [--json]`：调用 `BinaryManager.ensureBinary({ force })`。
    - `status [--json] [--remote URL]`：打印平台 target、缓存路径、Binary 存在/校验状态、模式及可选远端健康状态（不触发下载或拉起本地进程）。
    - `search <query> [--max N] [--lang CODE] [--remote URL] [--profile NAME] [--json]`：调用 `WebAgentClient.search()` 并在 `finally` 中 `close()`。
    - `mcp [--profile NAME] [--remote URL]`：调用 `runMcpStdioServer()`（所有 CLI 错误/日志严格写 `stderr`）。
  - `src/cli/index.ts`：统一入口、退出码映射（`0` 成功、`1` 运行/网络/校验错误、`2` 用法错误）。
  - 单元测试：参数解析、非法参数 exit `2`、`--help`、`--version`、`status --json` 与 `search` 输出格式。
- 范围外：
  - 不引入 `commander`/`yargs` 等额外重型依赖。
  - 不实现后台守护进程管理命令（如 `daemon start/stop`）。

## Allowed Files
- 可修改：
  - `src/cli/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-010.md`
- 可新建：
  - `src/cli/args.ts`
  - `src/cli/commands.ts`
  - `tests/unit/cli.test.ts`

## Dependencies
- `TASK-004`（`DONE`）：`BinaryManager` 就绪。
- `TASK-007`（`DONE`）：`WebAgentClient` 就绪。
- `TASK-009`（`DONE`）：`runMcpStdioServer` 就绪。

## Inputs and Outputs
- 输入：`process.argv` 与 `WEBAGENT_*` 环境变量。
- 输出：标准输出（仅命令结果 / JSON / MCP 协议）、标准错误（错误与诊断日志）与退出码（`0`/`1`/`2`）。
- 边界情况：
  - 未知子命令或缺少 `<query>` / `--max` 非法数值时打印简明用法到 `stderr` 并退出码 `2`。
  - `status` 在未安装 Binary 时仍以 `0`（含 `installed: false`）报告状态，便于脚本检查。
  - `search` 中途遇到错误仍必须在 `finally` 释放本地 Runtime 子进程。
  - `mcp` 启动失败时输出错误到 `stderr` 并退出码 `1`，不向 `stdout` 吐出非 JSON 文本。

## Acceptance Criteria
- [ ] `node dist/cli.js --help` 与 `--version` 退出码 `0` 且信息准确。
- [ ] `node dist/cli.js status --json` 输出合法 JSON 且不触发下载或启动子进程。
- [ ] 非法命令 / 参数返回退出码 `2`。
- [ ] `search` 执行完或失败均干净调用 `close()`；`mcp` 保持 `stdout` 纯净。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）
  - `node dist/cli.js --help && node dist/cli.js --version && node dist/cli.js status --json`（预期 exit code `0`，`status --json` 可被 `JSON.parse`）

## Risks and Assumptions
- CLI 在 `npx webagent-kit mcp` 与 `pnpm exec webagent-kit mcp` 下均依赖 `dist/cli.js` 首行 `#!/usr/bin/env node` 与可执行权限；将在 `TASK-012` 消费工程中实测。

## Status
DONE
