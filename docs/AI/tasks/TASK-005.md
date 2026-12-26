# TASK-005

## Objective
实现 `RuntimeManager`，在 Local Mode 下以 `127.0.0.1` 回环地址和动态可用端口安全启动 `rustxng` 子进程，轮询 `/healthz` 与 `/readyz` 等待就绪，并提供单飞并发控制、优雅关闭与孤儿进程防护。

## Scope
- 范围内：
  - `src/runtime/port.ts`：通过 `node:net` 在 `127.0.0.1:0` 探测空闲端口。
  - `src/runtime/manager.ts`：
    - 校验 Local Mode 默认仅绑定回环地址（`127.0.0.1`、`localhost`、`::1`）；若传入非回环地址抛出 `InvalidConfigError`（除非后续显式扩展）。
    - 调用 `BinaryManager.ensureBinary()` 获取路径。
    - 使用 `child_process.spawn`（严禁 `shell: true`）传参 `--bind`、`--port`、`--profile` 以及可选 `--config`，透传 `RUSTXNG_IDLE_TIMEOUT`。
    - 子进程 `stdio` 设为 `["ignore", "ignore", "pipe"]` 并持续消费 `stderr` 写入有界尾部缓冲区（最后 `8 KiB`），杜绝 OS 64 KiB pipe 写满死锁及 `stdout` 污染。
    - 监听 `child.once("exit", ...)`，子进程退出（含 `RUSTXNG_IDLE_TIMEOUT` 正常退出 `0`）时立即清理运行态回到未启动状态，使下次 `ensureReady()` 无缝重启而无需先碰一次 `ECONNREFUSED`。
    - 轮询 `GET /healthz`（`200`）与 `GET /readyz`（`200` 且 `ready === true`）；IPv6 回环地址格式化为 `http://[::1]:<port>`；子进程提前退出时立即中止等待并抛出包含退出码/信号/stderr 的 `RuntimeStartError`。
    - 端口冲突（未显式指定端口时）最多自动换端口重试 3 次。
    - `start()` 与 `stop()` 单飞幂等；`stop()` 执行 `SIGTERM` -> 等待 `shutdownTimeoutMs` -> 必要时 `SIGKILL`。
    - 库层**仅**在子进程存活期间注册 `process.on("exit")` 同步尽力 `child.kill()` 并在 `stop()` 时注销（防止 `EventEmitter` 监听器泄漏）；**严禁**在库层挂载 `SIGINT`/`SIGTERM` 监听，避免吞掉宿主进程默认退出行为（`SIGINT`/`SIGTERM` 仅由 `src/cli/index.ts` 安装）。
  - 使用本地假可执行 Node 脚本覆盖启动成功、并发 `start()`、子进程早退、超时清理、端口冲突重试、优雅关闭与强杀兜底测试。
- 范围外：
  - 不实现 `/search` 调用（在 `TASK-006`）。
  - 不管理 Remote Mode 进程。

## Allowed Files
- 可修改：
  - `src/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-005.md`
- 可新建：
  - `src/runtime/port.ts`
  - `src/runtime/manager.ts`
  - `src/runtime/index.ts`
  - `tests/unit/runtime-manager.test.ts`
  - `tests/fixtures/fake-rustxng.mjs`

## Dependencies
- `TASK-004`（`DONE`）：`BinaryManager.ensureBinary()` 与 `BinaryInfo` 已就绪。

## Inputs and Outputs
- 输入：`ResolvedConfig`（`host`、`port`、`profile`、`configPath`、`idleTimeoutSeconds`、`startupTimeoutMs`、`shutdownTimeoutMs`）、`BinaryManager`、`fetch`、`logger`。
- 输出：`RuntimeInfo`（`mode: "local"`、`baseUrl`、`host`、`port`、`pid`、`binaryPath`、`profile`、`rustxngVersion`、`startedAt`）。
- 边界情况：
  - `startupTimeoutMs` 内 `/readyz` 持续返回 `503`（例如 `clean` profile 且无本地索引）时，必须先终止已拉起的子进程再抛出包含 `reasons` 的 `RuntimeStartError`。
  - `start()` 进行中调用 `stop()` 时，须等待启动分支退出并确保子进程被清理，不得泄漏孤儿进程。
  - 连续多次创建并关闭 `RuntimeManager` 后，不得触发 Node `MaxListenersExceededWarning`。
  - Windows 上不支持 POSIX `SIGTERM` 语义细节，需验证 `child.kill()` 兜底关闭逻辑。
  - IPv6 回环 `::1` 必须以 `http://[::1]:<port>` 形式发起探活与返回 `baseUrl`。
  - 确保不挂载任何 `SIGINT`/`SIGTERM` 处理器，不干扰宿主应用优雅停机。

## Acceptance Criteria
- [ ] 默认仅监听 `127.0.0.1` 随机可用端口，未硬编码 `29483`。
- [ ] 并发多次调用 `start()` 仅拉起 1 个子进程并返回同一 `RuntimeInfo`。
- [ ] 子进程早退、启动超时、`/readyz` 持续 `503` 均能正确回收子进程并抛出带 stderr 摘要的 `RuntimeStartError`。
- [ ] `stop()` 幂等执行，支持优雅退出与超时强杀兜底，且移除全部 `exit` 监听器；库层未挂载 `SIGINT`/`SIGTERM`。
- [ ] 子进程退出（含空闲超时退出）后立即重置运行态，`stdio` 不存在管道写满死锁风险。
- [ ] 严禁 `shell: true` 且不污染 `stdout`。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- 端口探测与子进程实际 `bind` 之间存在极短 TOCTOU 竞态窗口，已通过自动重试（最多 3 次）缓解。
- 上游 `RustXNG v1.5.0` 已确认原生支持 `RUSTXNG_IDLE_TIMEOUT`（`src/main.rs`）、`--port 0` 与 `stderr` 日志输出；后续真实联调时可核实实际二进制行为。

## Status
DONE
