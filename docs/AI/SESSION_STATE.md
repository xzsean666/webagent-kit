# Session State

## Current Goal
完成 `webagent-kit` MVP 全部代码实现、测试、可选非阻塞 `postinstall`、GitHub Actions CI、隔离消费工程预演、`docs/AI/SKILL.md` 与 Post-MVP 设计文档。

## Current Task
`TASK-002` ~ `TASK-015` 全部完成（仅 `TASK-012` 路径 A 等待用户授权 `git commit` / `git push` 后做最终 `git+https://` 验证）。

## Current Status
`REVIEW`（所有代码、离线测试 16 文件 64 用例、构建、CLI、MCP stdio、`git+file://` 消费工程预演、CI YAML 与文档同步全部通过；**未执行** `git commit` / `git push`）。

## Completed Content
- **TASK-002（DONE）**：初始化 `package.json`、`pnpm-workspace.yaml`（`allowBuilds: esbuild: true`）、`pnpm-lock.yaml`、`tsconfig.json`、`tsup.config.ts`（双格式 ESM/CJS + `.d.ts`/`.d.cts` + CLI `dist/cli.js` shebang + `__WEBAGENT_VERSION__` 注入 + `@modelcontextprotocol/sdk` external）、`vitest.config.ts`、`LICENSE`（MIT）与 `src/globals.d.ts`。
- **TASK-003（DONE）**：实现 `src/types/index.ts`、`src/utils/errors.ts`（11 个错误子类 + `Symbol.for` 品牌守卫 `isWebAgentError()`）、`src/utils/config.ts`、`src/utils/platform.ts`（6 个 RustXNG 目标 + Linux glibc/musl + 跨平台缓存目录）、`src/utils/logger.ts`（仅写 `stderr`）、`src/utils/abort.ts`（无 `AbortSignal.any()` 依赖）及单元测试。
- **TASK-004（DONE）**：从上游 `RustXNG/RustXNG` `v1.5.0` `release-manifest.json` 实时核实并固定全部 6 个目标 SHA256 至 `src/binary/manifest.ts`；实现 `downloader.ts`（HTTPS/回环限制、流式增量 SHA256、安全重定向、原子重命名、临时文件清理）与 `manager.ts`（缓存校验、跨进程文件锁与陈旧锁回收、`binaryPath` 覆写、代码级 `manifest` 测试注入点）。
- **TASK-005（DONE）**：实现 `src/runtime/port.ts` 与 `src/runtime/manager.ts`（仅回环绑定、动态端口冲突重试、`shell: false`、8 KiB stderr 尾缓冲区、`RUSTXNG_IDLE_TIMEOUT` 透传、子进程退出即时重置、单飞幂等 `start()`/`stop()`、库层仅注册 `process.on("exit")` 且不挂 `SIGINT`/`SIGTERM`）。
- **TASK-006（DONE）**：实现 `src/api/schemas.ts` 与 `src/api/search-client.ts`（强制 `format=json`、子路径安全拼接、`redirect: "manual"`、响应体积字节上限、手写信号组合、`400`/`429 Retry-After`/`5xx`/HTML 报错映射、`/healthz`+`/readyz` 探针）。
- **TASK-007（DONE）**：实现 `src/client/web-agent-client.ts` 与完整 `src/index.ts` 导出（构造零副作用、单飞 `ensureReady()`、崩溃一次自愈重启、`close()` 立即中止在途请求、Remote Mode 零本地依赖）。
- **TASK-008（DONE）**：实现 `src/adapters/agent/`（`createWebSearchTool`、Zod `.strict()` 校验、码点安全截断、`untrustedExternalData: true`、错误隔离、`toOpenAIFunctionTool`、`toAnthropicTool`）。
- **TASK-009（DONE）**：实现 `src/adapters/mcp/server.ts`（按需动态加载可选 peer `@modelcontextprotocol/sdk`、复用 `createWebSearchTool` 契约、`createMcpServer` 异步返回、`runMcpStdioServer` stdout 纯净性保护与优雅关闭）。
- **TASK-010（DONE）**：实现 `src/cli/args.ts`、`src/cli/commands.ts`、`src/cli/index.ts`（`install`、`status`、`search`、`mcp`、`--version`、`--help`、退出码 `0`/`1`/`2`）。
- **TASK-011（DONE）**：新增 `tests/fixtures/mock-rustxng-server.ts` 与 4 个离线集成测试（Local Mode 全链路、Remote Mode、官方 SDK 与原始逐行 JSON-RPC 的 MCP stdio、CLI），以及跨子路径 `isWebAgentError()` 校验。
- **TASK-012（REVIEW）**：完成路径 B 临时隔离消费工程 `pnpm add git+file://...#<hash>` 预演并清理临时目录。实测捕获 `pnpm v12.29.0` 报错 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`（必须填写精确解析 key，裸包名无效），确认 `Packages: +2`（仅 `webagent-kit` 与 `zod`，无 `@modelcontextprotocol/sdk` 膨胀）、`dist/` 自动构建、ESM/CJS/CLI/Agent Tool 均正常、缺失可选 peer 报清晰 `INVALID_CONFIG` 提示。待用户授权提交推送后补做路径 A（`git+https://...#<commit-hash>`）。
- **TASK-013（DONE）**：新增基于真实 `dist/*.d.ts` 与实测结果的 `docs/AI/SKILL.md`，并同步更新 `README.md`、`docs/CONSUMER_INTEGRATION.md` 与 `docs/AI/API_CONTRACT.md`（修正 `createWebSearchTool` 示例选项名、标注 `createMcpServer` 异步签名、补齐 `pnpm v12` `allowBuilds` 精确 key 说明）。
- **TASK-014（DONE）**：新增默认静默、始终 exit `0` 的 `scripts/postinstall.mjs`（挂载至 `package.json` `postinstall`）、`.github/workflows/ci.yml`（Node `20`/`22` 矩阵、`contents: read`）与 `tests/unit/postinstall.test.ts`。
- **TASK-015（DONE）**：新增 `docs/AI/POST_MVP_DESIGN.md` 与 `ADR-013`（`docs/AI/DECISIONS.md`），规划 `TASK-016` ~ `TASK-020`。

## Next Task
- 待用户确认是否执行 `git commit` + `git push`（账号 `xzsean666`）至 `origin`，随后使用真实 `<commit-hash>` 完成 `TASK-012` 路径 A（`git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`）及可选真实 `RustXNG v1.5.0` 搜索冒烟。

## Verification Commands and Results
- `pnpm run typecheck && pnpm run build && pnpm test`: exit code `0`，16 个测试文件 / 64 个测试用例全部通过（含 12 个单测文件 + 4 个集成测试文件）。
- ESM `import` / CJS `require` 加载 `dist/index.*`、`dist/adapters/agent.*`、`dist/adapters/mcp.*`: 输出 `esm ok`、`cjs ok`。
- `node dist/cli.js --help && node dist/cli.js --version && node dist/cli.js status --json`: exit code `0`。
- `python3` YAML 校验 `.github/workflows/ci.yml`: 输出 `ci yaml ok`。
- `WEBAGENT_SKIP_DOWNLOAD=1 node scripts/postinstall.mjs`: exit code `0`，无输出。
- 隔离消费工程 `pnpm add git+file://...#<hash>` 预演（`pnpm v12.29.0`）: exit code `0`，`Packages: +2`，临时目录已清理。

## Files To Read First Next Session
1. `AGENTS.md`
2. `docs/AI/SESSION_STATE.md`
3. `docs/AI/TASK_INDEX.md`
4. `docs/AI/tasks/TASK-012.md`
5. `docs/AI/SKILL.md`
