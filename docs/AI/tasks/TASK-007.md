# TASK-007

## Objective
实现对外核心门面 `WebAgentClient`，统一编排 `BinaryManager`、`RuntimeManager` 与 `SearchClient`，支持 Local Mode（默认，首次按需启动）与 Remote Mode（直连外部实例），并提供幂等并发安全的状态机与生命周期管理。

## Scope
- 范围内：
  - `src/client/web-agent-client.ts`：
    - 构造时通过 `resolveConfig()` 校验配置，不执行网络 IO、不下载 Binary、不启动子进程。
    - `ensureReady(options?)`：单飞防抖；Local Mode 启动 `RuntimeManager`，Remote Mode 校验 `baseUrl` 并就绪。
    - `search(input)`：自动调用 `ensureReady()` 后委托 `SearchClient.search()`（传入 client 级取消信号与调用方信号组合）；若本地子进程在请求过程中意外退出（连接被拒且确认子进程已死），最多自动重启 1 次并重试该查询。
    - `health(options?)`：检查当前目标 `/healthz` 与 `/readyz`（Local Mode `"idle"` 时返回 `{ ok: false, state: "idle", mode: "local" }`，绝不强行下载/拉起）。
    - `getStatus()`：同步返回 `ClientStatus` 快照。
    - `close()`：幂等关闭；立即触发内部 `AbortController` 中止在途 `search()` 请求，再等待进行中的启动完成并停止子进程；关闭后调用 `search()` / `ensureReady()` 抛出 `ClientClosedError`。
    - 支持内部依赖注入（仅供单元测试注入 mock `binaryManager` / `runtimeManager` / `searchClient`）。
  - 在 `src/index.ts` 完整导出 `WebAgentClient`、`SearchClient`、`BinaryManager`、`RuntimeManager`、`resolveConfig`、`PINNED_RUSTXNG_VERSION`、全部错误类与类型。
- 范围外：
  - 不包含 Agent Tool 适配器、MCP Server 或 CLI。

## Allowed Files
- 可修改：
  - `src/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-007.md`
- 可新建：
  - `src/client/web-agent-client.ts`
  - `src/client/index.ts`
  - `tests/unit/web-agent-client.test.ts`

## Dependencies
- `TASK-005`（`DONE`）：`RuntimeManager` 就绪。
- `TASK-006`（`DONE`）：`SearchClient` 就绪。

## Inputs and Outputs
- 输入：`WebAgentClientOptions`（全部可选，默认 Local Mode）。
- 输出：满足 `API_CONTRACT.md` 第 2 节全部签名的 `WebAgentClient` 实例。
- 边界情况：
  - Remote Mode 绝不触碰 `BinaryManager` 或 `RuntimeManager`。
  - 并发调用多个 `search()` 时仅执行 1 次 `ensureReady()`。
  - `close()` 与 `ensureReady()` 并发时最终状态必须为 `"closed"` 且无遗留子进程。
  - 自动重启仅针对 Local Mode 确认已退出的进程且最多 1 次，避免死循环风暴。
  - 构造阶段零副作用（符合“模块导入 / 实例化不启动后台服务”原则）。

## Acceptance Criteria
- [ ] `new WebAgentClient()` 不触发下载或进程启动；首次 `search()` 才自动初始化。
- [ ] Remote Mode 不依赖本地 Binary 且 `close()` 仅更新状态为 `"closed"`。
- [ ] 并发 `search()`、并发 `close()`、`close()` 立即中止在途 `search()`、`close()` 后再调用、闲置退出后无缝重启、以及本地子进程崩溃一次自愈均有单元测试覆盖。
- [ ] `src/index.ts` 导出清单与 `API_CONTRACT.md` 第 1 节完全一致。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- `health()` 在 Local Mode 未启动时应返回 `{ ok: false, state: "idle", ... }` 而非意外触发 34MB 下载与进程拉起，确保监控探针无副作用。
- `search()` 崩溃自动重启最多 1 次，避免在 Binary 损坏或环境受限场景造成无限重启。
- 下游应复用单例 `WebAgentClient` 并在停机时显式调用 `await web.close()`，避免每请求创建新实例导致多进程内存开销。

## Status
DONE
