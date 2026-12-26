# Session State

## Current Goal
已完成 `webagent-kit` MVP 全部任务（`TASK-001` ~ `TASK-015`）、真实 GitHub `git+https://` 消费工程 E2E 验证、真实 `RustXNG v1.5.0` 本地搜索与 MCP stdio 冒烟测试，以及实测发现的流式下载超时取消挂起 Bug 修复。

## Current Task
无（MVP 全部 `DONE`；后续如推进 `TASK-016`+ 可参考 `docs/AI/POST_MVP_DESIGN.md`）。

## Current Status
`DONE`

## Completed Content
- `TASK-001` ~ `TASK-015` 全部状态为 `DONE`。
- 首次提交并推送 `main` 至 `origin`（账号 `xzsean666`）：`7f6d8ad39bd723763f938d6fd7f1817a04d7fab1`。
- **实测捕获并修复真实 Bug**（`src/binary/downloader.ts`）：
  - 原 `for await (const chunk of Readable.fromWeb(response.body))` 在 Node.js 24 下遭遇慢速流触发 120s 超时时发生挂起并以 exit code `13`（`Detected unsettled top-level await`）退出，遗留 `.tmp-*` 与 `.download.lock`。
  - 改为 `response.body.getReader()` + `Promise.race([reader.read(), abortPromise])` + 非阻塞 `reader.cancel()` + `fileStream` `close` 监听，并补充 `tests/unit/binary-manager.test.ts` 卡死流超时回归单测。
  - 实测修复后超时准确退出 `1`（`RustXNG binary download timed out after 120000ms.`）且缓存目录完全清空（零残留 `.tmp-*` / `.download.lock`）。
- **真实 `git+https://` 消费工程 E2E（`TASK-012` 路径 A）**：
  - 验证 `pnpm v12.29.0` 对 GitHub HTTPS 依赖的 `allowBuilds` 必须使用精确 codeload tarball URL key：`"webagent-kit@https://codeload.github.com/xzsean666/webagent-kit/tar.gz/<commit-hash>": true`。
  - 初始安装仅 `+2` 包（`webagent-kit` + `zod`），未装 `@modelcontextprotocol/sdk`；`dist/` 自动构建、CLI、ESM/CJS、`createWebSearchTool`、跨子路径 `isWebAgentError` 及缺失 peer `INVALID_CONFIG` 提示全部通过。
  - 执行 `pnpm add @modelcontextprotocol/sdk`（`+92` 传递依赖）后，真实 `pnpm exec webagent-kit mcp --remote ...` 通过官方 `StdioClientTransport` 完成 `tools/list` 与 `tools/call`。
- **真实 `RustXNG v1.5.0` 实机冒烟测试**：
  - `curl` 下载 `rustxng-v1.5.0-x86_64-unknown-linux-gnu`（33 MB / ~3s），SHA256 与 `src/binary/manifest.ts` 逐字符一致（`1a4a97fe7474c39a3ec64855e2892ff933e73a1eb324e7e77d71bfd1e1300036`）。
  - `node dist/cli.js status --json` 准确识别 `installed: true` / `binarySource: "cache"`。
  - `node dist/cli.js search "TypeScript programming language" --max 3 --json` 启动真实 `127.0.0.1` 动态端口返回 3 条结果（`3426ms`，`unresponsiveEngines: []`）。
  - `WebAgentClient` + `createWebSearchTool` 查询 `"Rust programming language"` 返回 `ok: true`、`untrustedExternalData: true`、3 条结果（`2793ms`）。
  - `webagent-kit mcp` 本地模式（直连真实 `RustXNG v1.5.0`）通过官方 `StdioClientTransport` 完成 `tools/list` 与 `tools/call("web_search")`。
  - 全部运行结束后 `ps` 检查零残留 `rustxng-v1.5.0` 孤儿进程。
- 注：本机环境下 Node.js 24 `fetch` 下载 GitHub Release 34MB 二进制明显慢于 `curl`（无论是否经过代理），已在 `docs/CONSUMER_INTEGRATION.md` 提示可按需使用 `curl -fL` 预下载或 `WEBAGENT_BINARY_PATH` 覆写。

## Next Task
- 按需启动 `TASK-016`（参考 `docs/AI/POST_MVP_DESIGN.md`）或供下游业务工程使用最新 commit hash 接入。

## Verification Commands and Results
- `pnpm run typecheck && pnpm run build && pnpm test`: exit code `0`，**16 个测试文件 / 65 个测试用例全部通过**。
- `TASK-012` 隔离消费工程 `pnpm add git+https://github.com/xzsean666/webagent-kit.git#7f6d8ad39bd723763f938d6fd7f1817a04d7fab1`: exit code `0`。
- 真实 `RustXNG v1.5.0` CLI search、Agent Tool 与本地 MCP stdio 冒烟: 全部 exit code `0`，零孤儿进程残留。

## Files To Read First Next Session
1. `AGENTS.md`
2. `docs/AI/SKILL.md`
3. `docs/CONSUMER_INTEGRATION.md`
4. `docs/AI/POST_MVP_DESIGN.md`
